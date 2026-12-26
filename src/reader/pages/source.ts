// Where the pictures of the original pages come from: the PDF file kept on this device, or the photos of a paper book.
import { loadPdfJs, PDF_OPTIONS } from "../../lib/extract/pdf";
import { getMeta, getPage, getPhoto } from "../../lib/ocr/store";
import { wordsOfPage, type OcrWord } from "../../lib/ocr/reflow";
import { getFile } from "../../lib/study";
import type { Doc } from "../../lib/types";

/** A word read off a picture, with its box in shares of the page. */
export interface PageWord extends OcrWord { n: number }
export interface Pages {
  count: number;
  /** Width over height of the first page, to hold the others' places. */
  shape: number;
  /** The words of a page, to find the same place in the text. */
  text(n: number): Promise<string>;
  /** Draws page `n` into `host`, `width` CSS pixels wide. Returns what gives its memory back. */
  draw(n: number, host: HTMLElement, width: number): Promise<() => void>;
  close(): void;
}

/** The most pixels one page may take: a phone's browser gives up on more. */
const PIXELS = () => (matchMedia("(pointer: coarse)").matches ? 5_000_000 : 16_000_000);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => Object.assign(document.createElement(tag), { className });

/** The words read off a picture, laid over it where they stand, so that they can be selected and highlighted. */
async function layWords(docId: string, n: number, host: HTMLElement, width: number): Promise<boolean> {
  const page = await getPage(docId, n);
  if (page?.kind !== "ocr") return false;
  const layer = el("div", "pg-text pg-read"), pct = (v: number, of: number) => `${(v / of) * 100}%`;
  wordsOfPage(page.blocks).forEach((w, i) => {
    const s = el("span", w.c < 70 ? "pg-unsure" : "");
    s.textContent = `${w.t} `;
    s.dataset.w = String(i);
    Object.assign(s.style, { left: pct(w.box[0], page.width), top: pct(w.box[1], page.height), width: pct(w.box[2] - w.box[0], page.width), height: pct(w.box[3] - w.box[1], page.height), fontSize: `${((w.box[3] - w.box[1]) / page.width) * width * 0.85}px` });
    layer.append(s);
  });
  host.append(layer);
  return true;
}

async function fromPdf(doc: Doc, blob: Blob): Promise<Pages> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: new Uint8Array(await blob.arrayBuffer()) }), pdf = await task.promise;
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 }), kept = new Map<number, Promise<string>>();
  return {
    count: pdf.numPages,
    shape: first.width / first.height,
    text(n) {
      let t = kept.get(n);
      if (!t) kept.set(n, (t = (async () => {
        const read = await getPage(doc.id, n);
        if (read?.kind === "ocr") return wordsOfPage(read.blocks).map((w) => w.t).join(" ");
        return (await (await pdf.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
      })()));
      return t;
    },
    async draw(n, host, width) {
      const page = await pdf.getPage(n), one = page.getViewport({ scale: 1 }), scale = width / one.width, viewport = page.getViewport({ scale });
      const dense = Math.min(window.devicePixelRatio || 1, Math.sqrt(PIXELS() / (viewport.width * viewport.height)));
      const canvas = el("canvas", "pg-picture");
      canvas.width = Math.floor(viewport.width * dense);
      canvas.height = Math.floor(viewport.height * dense);
      host.style.aspectRatio = `${one.width} / ${one.height}`;
      host.style.setProperty("--total-scale-factor", String(scale));
      const task = page.render({ canvas, viewport, transform: [dense, 0, 0, dense, 0, 0] });
      const free = () => { task.cancel(); canvas.width = canvas.height = 0; host.replaceChildren(); page.cleanup(); };
      try { await task.promise; } catch { free(); return () => {}; }
      host.replaceChildren(canvas);
      if (!(await layWords(doc.id, n, host, width))) {
        const layer = el("div", "pg-text");
        host.append(layer);
        await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport }).render().catch(() => {});
        // pdf.js sizes its layer in steps of its own; the page's box is the size here.
        layer.style.width = layer.style.height = "";
      }
      return free;
    },
    close: () => void task.destroy(),
  };
}

async function fromPhotos(doc: Doc, count: number): Promise<Pages> {
  const first = await getPhoto(doc.id, 1), size = first ? await createImageBitmap(first) : null, shape = size ? size.width / size.height : 0.7;
  size?.close();
  return {
    count,
    shape,
    text: async (n) => { const p = await getPage(doc.id, n); return p?.kind === "ocr" ? wordsOfPage(p.blocks).map((w) => w.t).join(" ") : ""; },
    async draw(n, host, width) {
      const photo = await getPhoto(doc.id, n);
      if (!photo) return () => {};
      const url = URL.createObjectURL(photo), img = el("img", "pg-picture");
      img.alt = `Photo of page ${n}`;
      img.src = url;
      await img.decode().catch(() => {});
      host.style.aspectRatio = `${img.naturalWidth || 7} / ${img.naturalHeight || 10}`;
      host.replaceChildren(img);
      await layWords(doc.id, n, host, width);
      return () => { URL.revokeObjectURL(url); host.replaceChildren(); };
    },
    close: () => {},
  };
}

/** Null when the pages aren't on this device. */
export async function openPages(doc: Doc): Promise<Pages | null> {
  if (doc.extractor === "photos") {
    const meta = await getMeta(doc.id);
    return meta ? fromPhotos(doc, meta.pages) : null;
  }
  const file = await getFile(doc.id);
  return file ? fromPdf(doc, file.blob) : null;
}

export const hasPages = (doc: Doc) => doc.extractor === "photos" || doc.extractor.startsWith("pdf");
