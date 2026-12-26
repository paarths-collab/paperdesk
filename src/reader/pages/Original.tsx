// "Page" beside "Text", for items that came from a PDF or from photos: the real pages, drawn as they come into view.
// Words can be selected and highlighted there, the highlights are the same ones as in the text, and going from one view
// to the other keeps the place. The same view shows what was read off a picture beside the picture, to set it right.
import { useEffect, useRef, useState } from "react";
import { rebuild } from "../../lib/ocr/job";
import { getPage, putPage } from "../../lib/ocr/store";
import { wordsOfPage } from "../../lib/ocr/reflow";
import { pdfSourceKey } from "../../lib/extract/pdf";
import { putFile } from "../../lib/study";
import { useCommand, usePassageAction, useReader, type Reader } from "../reader";
import { Full } from "../sheet";
import { findIn, pageOf, squash } from "./match";
import { hasPages, openPages, type Pages } from "./source";
import "./pages.css";

interface Ask { offset: number; end?: number }

export function Original() {
  const { doc } = useReader();
  return hasPages(doc) ? <Viewer /> : null;
}

function Viewer() {
  const r = useReader(), [ask, setAsk] = useState<Ask>({ offset: 0 });
  const open = (a: Partial<Ask>) => {
    const offset = a.offset ?? r.attention?.here() ?? r.attention?.steady() ?? 0;
    setAsk({ offset, end: a.end });
    r.setSheet("pages");
  };
  useCommand("pages", (a) => open(a ?? {}));
  usePassageAction({ id: "pages", label: "See on the page", icon: "external", more: true, run: ({ start, end }) => open({ offset: start, end }) }, 9);
  const close = useRef<() => void>(() => {});
  return (
    <Full id="pages" title="Original pages" className="pg-full" onClose={() => close.current()}>
      <Sheets r={r} ask={ask} closing={close} />
    </Full>
  );
}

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
    for (const h of r.list) { const at = h.text && findIn(flat, h.text); if (at) marked.push(page.range(...at)); }
    const at = asked && findIn(flat, asked);
    if (at) here.push(page.range(...at));
  }
  CSS.highlights.set("pg-mark", new Highlight(...marked));
  CSS.highlights.set("pg-here", new Highlight(...here));
}
const unpaint = () => { if (typeof Highlight !== "undefined") { CSS.highlights.delete("pg-mark"); CSS.highlights.delete("pg-here"); } };

interface Picked { words: string; page: number }
interface Fix { page: number; index: number; was: string }

function Sheets({ r, ask, closing }: { r: Reader; ask: Ask; closing: React.RefObject<() => void> }) {
  const { doc, api } = r;
  const [pages, setPages] = useState<Pages | null | undefined>(undefined), [again, setAgain] = useState(0);
  const [at, setAt] = useState(1), [zoom, setZoom] = useState(1), [dark, setDark] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null), [fix, setFix] = useState<Fix | null>(null);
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
    const article = api!.text(), hay = squash(article), near = ((page - 1) / Math.max(1, pages!.count)) * article.length;
    for (const line of words.split("\n")) {
      for (let from = 0; from < line.length; from += 40) { const found = findIn(hay, line.slice(from, from + 60), near); if (found && line.slice(from, from + 60).length > 12) return found; }
    }
    return findIn(hay, words.slice(0, 60), near);
  };
  closing.current = () => {
    if (!pages || !api || began.current < 1 || at === began.current) return;
    void pages.text(at).then((words) => textAt(words, at)).then((found) => { if (found) api.goTo(found[0]); });
  };

  const onSelect = () => {
    const sel = window.getSelection(), words = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
    const slot = sel?.anchorNode?.parentElement?.closest<HTMLElement>("[data-page]");
    setPicked(words.length > 1 && slot ? { words, page: Number(slot.dataset.page) } : null);
  };
  const highlight = async () => {
    const found = await textAt(picked!.words, picked!.page);
    const range = found && api!.rangeAt(found[0], found[1]), anchor = range && api!.anchorFrom(range);
    window.getSelection()?.removeAllRanges();
    setPicked(null);
    if (!anchor) r.toast("Those words aren’t in the text. They may be part of a picture or a heading at the top of the page.", true);
    else { api!.add(anchor); r.toast("Highlighted"); }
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
    r.toast(`Changed “${was.was}” to “${to}”`, false, { label: "Undo", run: () => void setWord(was, was.was) });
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
      </div>
      <Pinch room={room} onZoom={bigger} />
      <div className={`pg-room${dark ? " is-dark" : ""}`} ref={room} onScroll={onScroll} onPointerUp={() => setTimeout(onSelect)} onKeyUp={onSelect} onClick={(e) => void onWord(e)} tabIndex={0} data-first
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && ["=", "+", "-", "0"].includes(e.key)) { e.preventDefault(); if (e.key === "0") setZoom(1); else bigger(e.key === "-" ? 0.8 : 1.25); } }}>
        {Array.from({ length: pages.count }, (_, i) => <div key={i} className="pg-page" data-page={i + 1} role="group" aria-label={`Page ${i + 1}`} style={{ width: width * zoom, aspectRatio: String(pages.shape) }} />)}
      </div>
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
