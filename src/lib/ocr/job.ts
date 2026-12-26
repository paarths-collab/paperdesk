// Reading the pages that are pictures. One job at a time, which goes on while the person is elsewhere in the app.
// Every finished page is saved at once, so closing the tab loses nothing: it goes on where it stopped.
import { useSyncExternalStore } from "react";
import { loadPdfJs, PDF_OPTIONS, type PdfTextItem } from "../extract/pdf";
import { getDoc, updateDoc } from "../repo";
import { getFile } from "../study";
import { textFrom } from "./build";
import { openEngine, type Engine, type OcrLang } from "./engine";
import { isBlank, release, renderPage, renderPhoto } from "./render";
import { classifyPage, needsReading } from "./scan";
import { getMeta, getPage, getPhoto, putMeta, putPage, type ReadMeta, type StoredPage } from "./store";

export interface Job {
  docId: string;
  /** "looking": which pages are pictures. */
  stage: "looking" | "reading" | "done" | "stopped" | "failed";
  done: number;
  total: number;
  /** Seconds a page takes, once one has been timed. */
  each: number;
  error: string;
}

let job: Job | null = null, stopping = false, running: Promise<void> = Promise.resolve();
const watchers = new Set<() => void>();
const set = (change: Partial<Job>) => { job = { ...job!, ...change }; watchers.forEach((f) => f()); };
export const useJob = () => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, () => job, () => job);
export const isReading = () => job?.stage === "looking" || job?.stage === "reading";

const onPhone = () => matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;
const workers = () => (!onPhone() && navigator.hardwareConcurrency >= 4 ? 2 : 1);
/** A guess for before the first page has been timed. */
export const guessSeconds = (pages: number) => (pages * (onPhone() ? 6 : 3)) / workers();

async function openPdf(docId: string) {
  const file = await getFile(docId);
  if (!file) throw new Error("The PDF is not on this device. Add it again to read its pages.");
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: new Uint8Array(await file.blob.arrayBuffer()) });
  return { pdf: await task.promise, OPS: pdfjs.OPS as unknown as Record<string, number>, close: () => void task.destroy() };
}

/** Looks at every page of a PDF once: those with letters are kept as they are, the pictures are noted. */
export async function lookAtPages(docId: string, lang: OcrLang, onPage?: (n: number, of: number) => void): Promise<ReadMeta> {
  const had = await getMeta(docId);
  if (had) return had;
  const { pdf, OPS, close } = await openPdf(docId);
  try {
    const scans: number[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n), tc = await page.getTextContent({ includeMarkedContent: true });
      const items = tc.items as PdfTextItem[], words = items.map((i) => i.str ?? "").join(" ");
      // Pictures are only looked for where the letters are missing or look wrong: it costs much more than the letters.
      const doubtful = words.replace(/\s/g, "").length < 25 || /(^|\s)\p{M}/u.test(words);
      if (doubtful && needsReading((await classifyPage(page, OPS)).kind)) scans.push(n);
      else await putPage(docId, n, { kind: "text", items, styles: tc.styles as Record<string, { fontFamily?: string }>, box: page.view });
      page.cleanup();
      onPage?.(n, pdf.numPages);
    }
    const meta: ReadMeta = { pages: pdf.numPages, lang, scans, wanted: [], read: [] };
    await putMeta(docId, meta);
    return meta;
  } finally {
    close();
  }
}

/** Puts the pages that are there together into the item's text. */
export async function rebuild(docId: string): Promise<void> {
  const meta = await getMeta(docId), doc = await getDoc(docId);
  if (!meta || !doc) return;
  const pages: StoredPage[] = [];
  for (let n = 1; n <= meta.pages; n++) { const p = await getPage(docId, n); if (p) pages.push(p); }
  const made = textFrom(pages, doc.title);
  if (made.text !== doc.text) await updateDoc(docId, made);
}

const waiting = (m: ReadMeta) => m.wanted.filter((n) => !m.read.includes(n));
/** After so many pages the text is put together again, so reading can begin before the last page. */
const EVERY = 20;

/** The decoders for the kinds of picture inside PDFs. Fetched with the first reading, so they are kept for later when
 *  there's no connection. */
const fetchDecoders = () => ["jbig2", "openjpeg", "qcms_bg"].forEach((name) => void fetch(`/pdfjs/wasm/${name}.wasm`).catch(() => {}));

async function work(docId: string) {
  let meta = await getMeta(docId);
  if (!meta) throw new Error("There are no pages to read.");
  const todo = waiting(meta), total = meta.wanted.length;
  set({ stage: "reading", total, done: total - todo.length });
  if (!todo.length) return;
  const doc = await getDoc(docId), photos = doc?.extractor === "photos";
  if (!photos) fetchDecoders();
  const source = photos ? null : await openPdf(docId);
  const engines: Engine[] = [];
  let lock: { release(): Promise<void> } | undefined;
  try {
    for (let i = 0; i < Math.min(workers(), todo.length); i++) engines.push(await openEngine(meta.lang));
    lock = await (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen").catch(() => undefined);
    const began = Date.now(), before = total - todo.length;
    let next = 0, unshown = 0, saving: Promise<void> = Promise.resolve();
    await Promise.all(engines.map(async (engine) => {
      while (!stopping && next < todo.length) {
        const n = todo[next++];
        let canvas: HTMLCanvasElement;
        if (source) {
          const page = await source.pdf.getPage(n), { dpi } = await classifyPage(page, source.OPS);
          canvas = await renderPage(page, dpi);
          page.cleanup();
        } else {
          const photo = await getPhoto(docId, n);
          if (!photo) continue;
          canvas = await renderPhoto(photo);
        }
        const size = { width: canvas.width, height: canvas.height };
        const blocks = await engine.read(canvas);
        const lost = !!source && !blocks.length && isBlank(canvas);
        release(canvas);
        // A picture that couldn't be opened comes out white: that page isn't taken as read.
        if (lost) { unshown++; continue; }
        // One page is written down at a time.
        saving = saving.then(async () => {
          await putPage(docId, n, { kind: "ocr", ...size, blocks });
          meta = (await getMeta(docId))!;
          meta.read = [...new Set([...meta.read, n])];
          await putMeta(docId, meta);
          const read = meta.wanted.filter((p) => meta!.read.includes(p)).length;
          set({ done: read, each: (Date.now() - began) / 1000 / Math.max(1, read - before) });
          if (read - before === 1 || (read - before) % EVERY === 0) await rebuild(docId);
        });
        await saving;
      }
    }));
    await rebuild(docId);
    if (unshown) throw new Error(`${unshown === 1 ? "One page’s picture" : `The pictures of ${unshown} pages`} couldn’t be opened. With a connection it may work.`);
  } finally {
    void lock?.release().catch(() => {});
    source?.close();
    await Promise.all(engines.map((e) => e.stop().catch(() => {})));
  }
}

/** Reads these pages (and any that were asked for before and are still waiting). */
export async function startReading(docId: string, pages: number[], lang: OcrLang): Promise<void> {
  if (isReading()) await stopReading();
  const meta = await getMeta(docId);
  if (meta) await putMeta(docId, { ...meta, lang, wanted: [...new Set([...meta.wanted, ...pages])].sort((a, b) => a - b) });
  stopping = false;
  job = { docId, stage: "reading", done: 0, total: pages.length, each: 0, error: "" };
  set({});
  running = work(docId).then(
    () => set({ stage: stopping ? "stopped" : "done" }),
    (e) => set({ stage: "failed", error: e instanceof Error && e.message ? e.message : "The pages couldn’t be read." }),
  );
  return running;
}

/** Stops after the page in hand. What was read stays. */
export async function stopReading(): Promise<void> {
  stopping = true;
  await running;
}
