// Page by page: a tap at the edge, a swipe, the arrow keys, Space, the wheel (one page a turn) and the Page keys. The
// page number and what is left of the chapter stand quietly at the bottom.
import { useEffect, useRef, useState } from "react";
import { useKitEvent, useReader } from "../reader";
import { footOf, joinLines, lineAt, nextTop, paging, previousTop, useWay, type Line } from "./paging";
import "./turn.css";

export function Turning() {
  return useWay() === "pages" ? <Turn /> : null;
}

const PIECES = "h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,figure,figcaption,img,table,hr,dt,dd,summary,button,a.lib,a.chip,.tag";
const HEADINGS = "h1,h2,h3,h4,h5,h6";
/** Things that have a press of their own. */
const OWN = "a,button,input,textarea,select,summary,label,img,table,pre,[contenteditable],[role=dialog],.bs,.bs-scrim,.kit-pop,.kit-toolbar,.rx-dock,nav,header,aside,.dock,.rp,.minimap,.toc";

/** The column the item is read in. */
const column = (root: HTMLElement) => root.closest("main") ?? root.parentElement!;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function makePages(root: HTMLElement) {
  let blocks: Element[] = [];
  const list = () => (blocks.length && blocks[0].isConnected ? blocks : (blocks = [...column(root).querySelectorAll(PIECES)].filter((e) => !e.querySelector(PIECES))));
  return {
    reset() { blocks = []; },
    /** The lines between two heights of the document. Only what is near is measured, however long the book. */
    lines(from: number, to: number): Line[] {
      const all = list(), sy = window.scrollY;
      let lo = 0, hi = all.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid].getBoundingClientRect().bottom + sy < from) lo = mid + 1; else hi = mid; }
      const rects: Line[] = [], range = document.createRange();
      for (let i = Math.max(0, lo - 2); i < all.length; i++) {
        const el = all[i], box = el.getBoundingClientRect();
        if (box.top + sy > to) break;
        if (!box.height) continue;
        const heading = el.matches(HEADINGS);
        if (el.matches("img,figure,hr,button,a")) rects.push({ top: box.top + sy, bottom: box.bottom + sy });
        else {
          range.selectNodeContents(el);
          for (const r of range.getClientRects()) if (r.height > 4 && r.width > 1 && r.height < window.innerHeight) rects.push({ top: r.top + sy, bottom: r.bottom + sy, heading });
        }
      }
      return joinLines(rects);
    },
  };
}

interface Frame { top: number; bottom: number; left: number; width: number }
/** The part of the window the words may stand in. */
function frame(root: HTMLElement): Frame {
  const header = document.querySelector(".rd-studio .strip, .rd-pocket .top")?.getBoundingClientRect();
  const top = Math.max(0, header?.bottom ?? 0) + 12;
  let bottom = window.innerHeight;
  for (const bar of document.querySelectorAll<HTMLElement>(".rd-pocket .dock, .rx-dock")) {
    const b = bar.getBoundingClientRect();
    if (b.height > 4 && b.top > window.innerHeight / 2) bottom = Math.min(bottom, b.top);
  }
  const col = column(root).getBoundingClientRect();
  return { top, bottom: bottom - 34, left: col.left, width: col.width };
}

interface Shown { frame: Frame; foot: number; number: number; of: number; left: number }

function Turn() {
  const r = useReader(), { api, root } = r;
  const [shown, setShown] = useState<Shown | null>(null);
  /** Where the page begins, and the place in the text that stays on it when the page changes shape. */
  const at = useRef({ top: -1, offset: 0, scroll: -1 }), pages = useRef<ReturnType<typeof makePages> | null>(null), apply = useRef<(top: number, dir?: number, keep?: boolean) => void>(() => {});
  const busy = !!r.sheet;

  useEffect(() => {
    if (!api || !root) return;
    const book = (pages.current = makePages(root));
    // Room to scroll the last page to the top.
    document.body.style.paddingBottom = `${window.innerHeight}px`;
    document.documentElement.dataset.turn = "pages";
    apply.current = (top, dir = 0, keep = false) => {
      const f = frame(root), height = f.bottom - f.top;
      window.scrollTo(0, Math.max(0, top - f.top));
      const y = window.scrollY + f.top, lines = book.lines(y - 4, y + height * 2);
      const foot = Math.min(footOf(lines, top, height), top + height);
      at.current.top = top;
      at.current.scroll = window.scrollY;
      if (!keep) { const o = api.textAt(f.left + 8, f.top + 6 + Math.max(0, top - y)); if (o >= 0) at.current.offset = o; }
      const box = root.getBoundingClientRect(), start = box.top + window.scrollY, number = Math.max(1, Math.ceil((top - start) / height - 0.05) + 1);
      const next = api.sections().find((s) => s.start > at.current.offset + 1), end = next ? api.yOf(next.start) ?? box.bottom + window.scrollY : box.bottom + window.scrollY;
      setShown({ frame: f, foot: foot - window.scrollY, number, of: Math.max(number, Math.ceil(box.height / height)), left: Math.max(0, Math.ceil((end - top) / height) - 1) });
      if (dir && !calm()) column(root).animate?.([{ transform: `translateX(${dir * 24}px)`, opacity: 0.5 }, { transform: "none", opacity: 1 }], { duration: 150, easing: "ease-out" });
    };
    const here = () => {
      const f = frame(root), y = window.scrollY + f.top;
      return lineAt(book.lines(y - 40, y + 200), y);
    };
    apply.current(here());

    // Something else moved the page (contents, search, a link, the guide): its words are cut at a line again.
    let settle = 0;
    const onScroll = () => {
      clearTimeout(settle);
      if (Math.abs(window.scrollY - at.current.scroll) < 2) return;
      settle = window.setTimeout(() => apply.current(here()), 160);
    };
    const onResize = () => { document.body.style.paddingBottom = `${window.innerHeight}px`; };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    // The bars at the bottom come and go: the page is as high as what they leave.
    const dock = document.querySelector(".rx-dock"), watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => apply.current(at.current.top, 0, true));
    if (dock) watch?.observe(dock);

    paging.view = () => { const f = frame(root); return { top: f.top, bottom: f.bottom }; };
    paging.show = (offset) => {
      const y = api.yOf(offset);
      if (y == null) return null;
      const f = frame(root), lines = book.lines(y - (f.bottom - f.top), y + 100);
      // Already on the page: it stays.
      if (y >= at.current.top - 2 && y < footOf(lines, at.current.top, f.bottom - f.top) - 4) return window.scrollY;
      apply.current(lineAt(lines, y - 1), y > at.current.top ? 1 : -1);
      return window.scrollY;
    };
    return () => {
      clearTimeout(settle);
      watch?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.body.style.paddingBottom = "";
      delete document.documentElement.dataset.turn;
      paging.view = () => null;
      paging.show = () => null;
    };
  }, [api, root]);

  // Another size of letters, a turned phone: the words that were first on the page stay on it.
  const reshape = () => {
    if (!api || at.current.top < 0) return;
    pages.current?.reset();
    const y = api.yOf(at.current.offset);
    if (y != null) apply.current(y, 0, true);
  };
  useKitEvent("layout", reshape);

  useEffect(() => {
    if (!api || !root || busy) return;
    const turn = (by: 1 | -1) => {
      const book = pages.current!, f = frame(root), height = f.bottom - f.top, top = at.current.top;
      const lines = book.lines(top - height - 40, top + height * 2);
      const to = by > 0 ? nextTop(lines, top, height) : top <= 0 ? null : previousTop(lines, top, height);
      if (to != null) apply.current(to, by);
    };
    const covered = () => !!document.querySelector(".rd .sheet.is-open, .rx-scrim, .rx-full, .kit-pop.is-open, .rd-menu, .lay-scrim, .bs-scrim");
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : document.body;
      if (e.ctrlKey || e.metaKey || e.altKey || covered() || t.closest("input,textarea,select,[contenteditable],[role=slider],.rp,.bs")) return;
      if (e.key === " " && t.closest("button,a,summary,[role=button]")) return;
      const by = ["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) || (e.key === " " && !e.shiftKey) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key) || e.key === " " ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      turn(by);
    };
    const outside = (t: EventTarget | null) => !!(t as Element | null)?.closest?.("[role=dialog],.rp,.bs,aside,.toc,.kit-pop,.rd-menu,.rx-dock");
    // One page for each turn of the wheel, however long it spins.
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || outside(e.target) || covered()) return;
      e.preventDefault();
      const by = Math.sign(e.deltaY || e.deltaX) as 1 | -1 | 0, now = Date.now();
      if (by && now - last > 220) turn(by);
      last = now;
    };
    let from: { x: number; y: number; t: number } | null = null, swiped = 0;
    // A wide table or a long line of code is dragged sideways by itself.
    const sideways = (t: EventTarget | null) => { const box = (t as Element | null)?.closest?.("table,pre"); return !!box && box.scrollWidth > box.clientWidth + 2; };
    const onStart = (e: TouchEvent) => { from = e.touches.length === 1 && !outside(e.target) && !sideways(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; };
    const selecting = () => !!window.getSelection()?.toString();
    const onMove = (e: TouchEvent) => { if (from && e.touches.length === 1 && !selecting() && !covered()) e.preventDefault(); };
    const onEnd = (e: TouchEvent) => {
      if (!from || selecting() || covered()) return;
      const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y, far = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      // A finger that rested first is selecting words.
      if (Math.abs(far) > 45 && Date.now() - from.t < 700) { swiped = Date.now(); turn(far < 0 ? 1 : -1); }
      from = null;
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      if (Date.now() - swiped < 400 || selecting() || covered() || e.defaultPrevented || t.closest(OWN) || !t.closest(".rd")) return;
      const offset = api.offsetAt(e.clientX, e.clientY);
      if (offset >= 0 && api.highlights.some((h) => h._pos && offset >= h._pos[0] && offset < h._pos[1])) return;
      const x = e.clientX / window.innerWidth;
      if (x < 0.22) turn(-1); else if (x > 0.78) turn(1);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      document.removeEventListener("click", onClick);
    };
  }, [api, root, busy]);

  if (!shown) return null;
  const { frame: f } = shown, side = { left: Math.max(0, f.left - 4), width: f.width + 8 };
  return (
    <>
      <div className="turn-top" aria-hidden="true" style={{ ...side, height: f.top - 2 }} />
      <div className="turn-foot" style={{ ...side, top: Math.max(f.top + 20, shown.foot - 1) }}>
        <p style={{ top: f.bottom - Math.max(f.top + 20, shown.foot - 1) + 8 }}>Page {shown.number} of about {shown.of}{shown.left > 0 && r.api!.sections().length > 1 ? ` · ${shown.left} left in this chapter` : ""}</p>
      </div>
    </>
  );
}
