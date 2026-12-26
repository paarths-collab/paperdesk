// The pages themselves (Original.tsx loads this when they are first opened: pdf.js is large).
import { useEffect, useRef, useState } from "react";
import { rebuild, startReading } from "../../lib/ocr/job";
import { getMeta, getPage, putPage } from "../../lib/ocr/store";
import { wordsOfPage } from "../../lib/ocr/reflow";
import { pdfSourceKey } from "../../lib/extract/pdf";
import { getFile, putFile } from "../../lib/study";
import { openOriginal } from "../../lib/original";
import { useLive } from "../../lib/useLive";
import { addPhotos } from "../../ui/ocr/photos";
import type { Reader } from "../reader";
import { pageOf, spanIn, squash } from "./match";
import { openPages, type Pages } from "./source";
import "./pages.css";

export interface Ask { offset: number; end?: number }

/** Every text node of a page's words as one string, and the way back to a range. */
function layerText(layer: Element) {
  const nodes: Text[] = [], starts: number[] = [];
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let n; (n = walk.nextNode() as Text | null); ) { nodes.push(n); starts.push(text.length); text += `${n.data} `; }
  const point = (at: number) => { let i = starts.length - 1; while (i > 0 && starts[i] > at) i--; return [nodes[i], Math.min(at - starts[i], nodes[i].length)] as const; };
  return { text, range(a: number, b: number) { const range = document.createRange(); range.setStart(...point(a)); range.setEnd(...point(b)); return range; } };
}

/** Marks the item's highlights, and the words asked for, on the pages that are drawn. */
function paint(host: HTMLElement, r: Reader, ask: Ask) {
  if (typeof Highlight === "undefined" || !r.api) return;
  const marked: Range[] = [], here: Range[] = [];
  const article = r.api.text(), asked = ask.end ? article.slice(ask.offset, ask.end) : "";
  for (const layer of host.querySelectorAll(".pg-text")) {
    const page = layerText(layer), flat = squash(page.text);
    if (!flat.s) continue;
    for (const h of r.list) { const found = h.text && spanIn(flat, h.text); if (found) marked.push(page.range(...found.at)); }
    const found = asked && spanIn(flat, asked);
    if (found) here.push(page.range(...found.at));
  }
  CSS.highlights.set("pg-mark", new Highlight(...marked));
  CSS.highlights.set("pg-here", new Highlight(...here));
}
const unpaint = () => { if (typeof Highlight !== "undefined") { CSS.highlights.delete("pg-mark"); CSS.highlights.delete("pg-here"); } };

interface Picked { words: string; page: number }
interface Fix { page: number; index: number; was: string }

export default function Sheets({ r, ask, closing }: { r: Reader; ask: Ask; closing: React.RefObject<() => void> }) {
  const { doc, api } = r;
  const [pages, setPages] = useState<Pages | null | undefined>(undefined), [again, setAgain] = useState(0);
  const [at, setAt] = useState(1), [zoom, setZoom] = useState(1), [dark, setDark] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null), [fix, setFix] = useState<Fix | null>(null);
  /** The word just put right, which can be taken back. */
  const [changed, setChanged] = useState<(Fix & { to: string }) | null>(null);
  const [width, setWidth] = useState(0);
  const room = useRef<HTMLDivElement>(null), began = useRef(0), redraw = useRef<(n: number) => void>(() => {});

  useEffect(() => {
    let live = true, opened: Pages | null = null;
    void openPages(doc).catch(() => null).then((p) => { if (live) setPages((opened = p)); else p?.close(); });
    return () => { live = false; opened?.close(); unpaint(); };
  }, [doc.id, again]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const box = room.current;
    if (!box) return;
    const measure = () => setWidth(Math.min(1100, box.clientWidth - 24));
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(box);
    return () => watch?.disconnect();
  }, [pages]);

  const show = (n: number) => room.current?.querySelector(`[data-page="${n}"]`)?.scrollIntoView({ block: "start" });

  // Opens at the page the words of the reading place are on.
  useEffect(() => {
    if (!pages || !width || began.current || !api) return;
    const article = api.text(), words = article.slice(ask.offset, ask.offset + 120);
    began.current = -1;
    void pageOf(words, pages.count, 1 + (ask.offset / Math.max(1, article.length)) * (pages.count - 1), pages.text).then((n) => { began.current = n; setAt(n); show(n); });
  }, [pages, width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draws the pages near the window, and lets go of those far from it.
  useEffect(() => {
    const box = room.current;
    if (!box || !pages || !width) return;
    const drawn = new Map<Element, Promise<() => void>>(), near = new Set<Element>();
    const draw = (slot: Element) => {
      const n = Number((slot as HTMLElement).dataset.page);
      drawn.set(slot, pages.draw(n, slot as HTMLElement, width * zoom).then((free) => { if (near.has(slot)) paint(box, r, ask); return free; }, () => () => {}));
    };
    const free = (slot: Element) => { void drawn.get(slot)?.then((f) => f()); drawn.delete(slot); };
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { near.add(e.target); if (!drawn.has(e.target)) draw(e.target); }
        else { near.delete(e.target); free(e.target); }
      }
    }, { root: box, rootMargin: "60% 0px" });
    box.querySelectorAll("[data-page]").forEach((s) => watch.observe(s));
    redraw.current = (n) => { const slot = box.querySelector(`[data-page="${n}"]`); if (slot && near.has(slot)) { free(slot); draw(slot); } };
    return () => { watch.disconnect(); [...drawn.keys()].forEach(free); };
  }, [pages, width, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (room.current) paint(room.current, r, ask); }, [r.list]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const box = room.current!, line = box.getBoundingClientRect().top + box.clientHeight * 0.3;
    for (const s of box.querySelectorAll<HTMLElement>("[data-page]")) if (s.getBoundingClientRect().bottom > line) { setAt(Number(s.dataset.page)); break; }
    setPicked(null);
  };

  // Going back to the text: to the page that was turned to, if it is another one.
  const textAt = async (words: string, page: number) => {
    const article = api!.text();
    return spanIn(squash(article), words, ((page - 1) / Math.max(1, pages!.count)) * article.length);
  };
  // Read while the pages are open: there is no time left for it while closing.
  const here = useRef({ page: 0, words: "" });
  useEffect(() => {
    let live = true;
    if (pages) void pages.text(at).then((words) => { if (live) here.current = { page: at, words }; }, () => {});
    return () => { live = false; };
  }, [pages, at]);
  closing.current = () => {
    if (!api || began.current < 1 || here.current.page < 1 || here.current.page === began.current) return;
    void textAt(here.current.words.slice(0, 300), here.current.page).then((found) => { if (found) api.goTo(found.at[0]); });
  };

  const onSelect = () => {
    const sel = window.getSelection(), words = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
    const slot = sel?.anchorNode?.parentElement?.closest<HTMLElement>("[data-page]");
    setPicked(words.length > 1 && slot ? { words, page: Number(slot.dataset.page) } : null);
  };
  const highlight = async () => {
    const found = await textAt(picked!.words, picked!.page);
    const range = found && api!.rangeAt(...found.at), anchor = range && api!.anchorFrom(range);
    window.getSelection()?.removeAllRanges();
    setPicked(null);
    if (!anchor) r.toast("Those words aren’t in the text. They may be part of a picture or a heading at the top of the page.", true);
    else {
      const { id } = api!.add(anchor);
      r.toast(found.whole ? "Highlighted" : "Only part of what you selected is in the text, so only that is highlighted.", false, { label: "Undo", run: () => api!.remove(id) });
    }
  };

  const onWord = async (e: React.MouseEvent) => {
    const word = (e.target as Element).closest<HTMLElement>(".pg-read span"), slot = word?.closest<HTMLElement>("[data-page]");
    if (!word || !slot || window.getSelection()?.toString()) return;
    setFix({ page: Number(slot.dataset.page), index: Number(word.dataset.w), was: word.textContent!.trim() });
  };
  const setWord = async (at: Fix, to: string) => {
    const page = await getPage(doc.id, at.page);
    if (page?.kind !== "ocr") return;
    const word = wordsOfPage(page.blocks)[at.index];
    word.t = to;
    word.c = 100;
    await putPage(doc.id, at.page, page);
    await rebuild(doc.id);
    redraw.current(at.page);
  };
  const saveWord = async (to: string) => {
    const was = fix!;
    setFix(null);
    if (!to || to === was.was) return;
    await setWord(was, to);
    setChanged({ ...was, to });
  };

  const addFile = async (file: File) => {
    if (pdfSourceKey(file).split(":").at(-1) !== doc.sourceKey.split(":").at(-1) && !confirm("This file isn’t the same size as the one this item was made from. Use it anyway?")) return;
    await putFile({ docId: doc.id, name: file.name, type: "application/pdf", blob: file });
    setPages(undefined);
    setAgain((n) => n + 1);
  };

  if (pages === undefined) return <p className="pg-say" aria-busy="true">Opening the pages…</p>;
  if (!pages) return (
    <div className="pg-say">
      <p>The file is on your other device. Add it here to see its pages.</p>
      <label className="rx-btn is-main pg-add">Choose the PDF<input type="file" accept=".pdf,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addFile(f); }} /></label>
    </div>
  );
  const bigger = (by: number) => setZoom((z) => Math.min(4, Math.max(0.5, Math.round(z * by * 100) / 100)));
  return (
    <>
      <div className="pg-bar">
        <label className="pg-go">Page <input type="number" inputMode="numeric" min={1} max={pages.count} value={at} onChange={(e) => { const n = Math.round(+e.target.value); if (n >= 1 && n <= pages.count) { setAt(n); show(n); } }} /> of {pages.count}</label>
        <span className="pg-zoom">
          <button type="button" className="rx-x" aria-label="Smaller" onClick={() => bigger(0.8)}>−</button>
          <button type="button" className="pg-fit" onClick={() => setZoom(1)}>Fit width</button>
          <button type="button" className="rx-x" aria-label="Larger" onClick={() => bigger(1.25)}>+</button>
        </span>
        <button type="button" className="pg-fit" aria-pressed={dark} onClick={() => setDark((d) => !d)}>Dark page</button>
        <button type="button" className="rx-btn" onClick={() => { closing.current(); r.setSheet(null); }}>Text</button>
        <More r={r} onPictures={() => setAgain((n) => n + 1)} />
      </div>
      <Pinch room={room} onZoom={bigger} />
      <div className={`pg-room${dark ? " is-dark" : ""}`} ref={room} onScroll={onScroll} onPointerUp={() => setTimeout(onSelect)} onKeyUp={onSelect} onClick={(e) => void onWord(e)} tabIndex={0} data-first
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && ["=", "+", "-", "0"].includes(e.key)) { e.preventDefault(); if (e.key === "0") setZoom(1); else bigger(e.key === "-" ? 0.8 : 1.25); } }}>
        {Array.from({ length: pages.count }, (_, i) => <div key={i} className="pg-page" data-page={i + 1} role="group" aria-label={`Page ${i + 1}`} style={{ width: width * zoom, aspectRatio: String(pages.shape) }} />)}
      </div>
      {changed && !fix && !picked && (
        <div className="pg-pick" role="status">
          <span>Changed “{changed.was}” to “{changed.to}”</span>
          <button type="button" className="rx-btn" onClick={() => { setChanged(null); void setWord(changed, changed.was); }}>Undo</button>
          <button type="button" className="rx-x" aria-label="Close this message" onClick={() => setChanged(null)}>×</button>
        </div>
      )}
      {picked && <div className="pg-pick"><button type="button" className="rx-btn is-main" onClick={() => void highlight()}>Highlight</button></div>}
      {fix && (
        <form className="pg-pick" onSubmit={(e) => { e.preventDefault(); void saveWord((new FormData(e.currentTarget).get("word") as string).trim()); }}>
          <input key={`${fix.page}:${fix.index}`} name="word" className="rx-field" defaultValue={fix.was} aria-label={`What the page says for “${fix.was}”`} autoFocus onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setFix(null); } }} />
          <button type="submit" className="rx-btn is-main">Save word</button>
          <button type="button" className="rx-btn is-quiet" onClick={() => setFix(null)}>Cancel</button>
        </form>
      )}
    </>
  );
}

/** The rest of what there is of the original: its file, its page on the web, and more pictures of a paper book. */
function More({ r, onPictures }: { r: Reader; onPictures(): void }) {
  const { doc } = r;
  const file = useLive(() => getFile(doc.id).catch(() => undefined), [doc.id], undefined);
  const web = /^https?:\/\//i.test(doc.url), photos = doc.extractor === "photos";
  if (!web && !file && !photos) return null;
  const add = async (files: File[]) => {
    const added = await addPhotos(doc.id, files), meta = await getMeta(doc.id);
    onPictures();
    if (added.length && meta) await startReading(doc.id, added, meta.lang);
  };
  return (
    <details className="pg-more">
      <summary className="pg-fit">More</summary>
      <div>
        {file && <button type="button" className="rx-btn is-quiet" onClick={() => openOriginal(file, doc.extractor.startsWith("pdf"))}>Open the original file</button>}
        {web && <a className="rx-btn is-quiet" href={doc.url} target="_blank" rel="noopener noreferrer">Open the page on the web</a>}
        {photos && <label className="rx-btn is-quiet pg-add">Add more pictures<input type="file" accept="image/*" multiple onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ""; if (files.length) void add(files).catch(() => r.toast("Those pictures couldn’t be added. Try again.", true)); }} /></label>}
      </div>
    </details>
  );
}

/** Two fingers on the pages make them larger or smaller. */
function Pinch({ room, onZoom }: { room: React.RefObject<HTMLDivElement | null>; onZoom(by: number): void }) {
  const zoom = useRef(onZoom);
  zoom.current = onZoom;
  useEffect(() => {
    const box = room.current;
    if (!box) return;
    let from = 0, by = 1;
    const apart = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent) => { if (e.touches.length === 2) { from = apart(e); by = 1; } };
    const move = (e: TouchEvent) => { if (from && e.touches.length === 2) { e.preventDefault(); by = apart(e) / from; } };
    const end = (e: TouchEvent) => { if (from && e.touches.length < 2) { from = 0; if (Math.abs(by - 1) > 0.05) zoom.current(by); } };
    box.addEventListener("touchstart", start, { passive: true });
    box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("touchend", end);
    return () => { box.removeEventListener("touchstart", start); box.removeEventListener("touchmove", move); box.removeEventListener("touchend", end); };
  }, [room]);
  return null;
}
