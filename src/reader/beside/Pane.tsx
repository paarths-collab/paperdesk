// The side of the window that shows the other thing: an item (its own small reader, with no second engine) or a note.
// Reading aids and listening stay with the text on the left; keys go to the side one is in.
import { lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hlTone, HL_COLORS } from "../../lib/palette";
import { isLater } from "../../lib/bring/lists/mark";
import { labelOf } from "../../lib/meanings";
import { addToNote } from "../../lib/noteAdd";
import { getArticleNote, getDoc, getNote, getPosition, getSettings, listHighlights, newArticleNote } from "../../lib/repo";
import { getKept, keep } from "../../lib/study";
import { markdownToDoc, quotesInDoc } from "../../lib/notesMarkdown";
import { noteTitle } from "../../lib/notesAutosave";
import { passageWords } from "../../lib/highlightWords";
import { useLive } from "../../lib/useLive";
import type { Doc, Highlight, Note } from "../../lib/types";
import { hrefFor, navigate } from "../../ui/router";
import { quoteCards } from "../../ui/quoteCard";
import { usePictures } from "../assets";
import { directed } from "../direction";
import { dropHighlight, saveHighlight } from "../highlightSaves";
import { GONE } from "../../lib/gone";
import { short, type KitApi } from "../kit";
import { Icon } from "../shared";
import { closeBeside, hrefBeside, openBeside, targetOfLink, type Target } from "./open";
import { anchorFrom, blocksOf, blockAt, indexOf, itemHtml, locate, together, type TextIndex } from "./text";
import "./beside.css";

const NotesEditor = lazy(() => import("../../ui/NotesEditor").then((m) => ({ default: m.NotesEditor })));

const WIDTH_KEY = "paperdesk:beside-width";
/** The least each side can be, in pixels. */
const MIN_PANE = 320, MIN_MAIN = 420, STEP = 24;
const fit = (px: number) => Math.round(Math.max(MIN_PANE, Math.min(window.innerWidth - MIN_MAIN, px)));
function keptShare(): number {
  try { const n = Number(localStorage.getItem(WIDTH_KEY)); return n > 0 && n < 1 ? n : 0.45; } catch { return 0.45; }
}

/** The pane's width, put on <html> so the reading page makes room for it (beside.css). */
function useWidth() {
  const [width, setWidth] = useState(() => fit(window.innerWidth * keptShare()));
  // (Set and taken away by layout effects, so that a pane replacing another never loses the room it has just asked for.)
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.dataset.beside = "on";
    html.style.setProperty("--bw", `${width}px`);
  }, [width]);
  useLayoutEffect(() => () => {
    delete document.documentElement.dataset.beside;
    document.documentElement.style.removeProperty("--bw");
  }, []);
  useEffect(() => {
    const onResize = () => setWidth(fit(window.innerWidth * keptShare()));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const set = (px: number) => {
    const next = fit(px);
    setWidth(next);
    try { localStorage.setItem(WIDTH_KEY, String(next / window.innerWidth)); } catch { /* private mode */ }
  };
  return [width, set] as const;
}

function Divider({ width, onWidth }: { width: number; onWidth(px: number): void }) {
  const dragging = useRef(false);
  return (
    <div
      className="bs-divider" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Width of the side text"
      aria-valuemin={MIN_PANE} aria-valuemax={fit(window.innerWidth)} aria-valuenow={width}
      onPointerDown={(e) => { e.preventDefault(); dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); }}
      onPointerMove={(e) => { if (dragging.current) onWidth(window.innerWidth - e.clientX); }}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}
      onKeyDown={(e) => {
        const to = e.key === "ArrowLeft" ? width + STEP : e.key === "ArrowRight" ? width - STEP : e.key === "Home" ? MIN_PANE : e.key === "End" ? window.innerWidth : null;
        if (to !== null) { e.preventDefault(); onWidth(to); }
      }}
    />
  );
}

interface Props { doc: Doc; engine: KitApi | null; target: Target }
/** Where the side text is now, for swapping the two. */
type Spot = { offset: number; snippet: string };

export function Pane({ doc, engine, target }: Props) {
  const [width, setWidth] = useWidth();
  const [together, setTogether] = useState(false);
  const spot = useRef<(() => Spot) | null>(null);
  const item = useLive<Doc | null | undefined>(async () => (target.kind === "item" ? (await getDoc(target.id)) ?? null : undefined), [target.kind, target.id], undefined);
  const box = useRef<HTMLElement>(null);

  // Escape on the page, with nothing else open for it to close, closes this side.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target !== document.body) return;
      if (!document.querySelector('.rx-sheet, .kit-pop, .rd-menu, .kit-toolbar.is-open, [aria-modal="true"]:not([inert]), .rp-host.is-open')) closeBeside();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // A selection stays on the side it began on: dragged across, it would take in the rest of that text.
  useEffect(() => {
    let other: HTMLElement | null = null;
    const release = () => { other?.style.removeProperty("user-select"); other = null; };
    const onDown = (e: PointerEvent) => {
      release();
      const pane = box.current, page = engine?.root.closest<HTMLElement>("main") ?? null;
      other = pane?.contains(e.target as Node) ? page : pane;
      other?.style.setProperty("user-select", "none");
    };
    const ends = ["pointerup", "pointercancel", "blur"] as const;
    window.addEventListener("pointerdown", onDown, true);
    ends.forEach((k) => window.addEventListener(k, release));
    return () => { release(); window.removeEventListener("pointerdown", onDown, true); ends.forEach((k) => window.removeEventListener(k, release)); };
  }, [engine]);

  const same = target.kind === "item" && target.id === doc.id;
  /** The two change places: what was on the side is read, what was read stands beside it. */
  const swap = () => {
    if (target.kind !== "item" || !engine || engine.isDestroyed()) return;
    const right = spot.current?.() ?? { offset: 0, snippet: "" }, left = engine.position();
    const next = hrefBeside(target.id, { kind: "item", id: doc.id, at: left.offset }, right);
    navigate(next, { replace: true });
  };
  const title = target.kind === "note" ? (target.id ? "Note" : "My note on this") : same ? "Another place in this text" : item === null ? "Not in your library" : item?.title || "Untitled";

  return (
    <aside
      ref={box} className="rd bs" aria-label="Beside"
      onKeyDown={(e) => {
        // Keys pressed here are for this side: the reading page's one-letter commands must not act on the other one.
        if (e.ctrlKey || e.metaKey || e.key === "Tab") return;
        e.stopPropagation();
        if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest("input, textarea, [contenteditable=true]")) closeBeside();
      }}
    >
      <Divider width={width} onWidth={setWidth} />
      <Head
        title={title} onSwap={target.kind === "item" && item ? swap : null} width={width}
        together={target.kind === "item" && !same && item ? together : null} onTogether={() => setTogether((t) => !t)}
        href={target.kind === "item" && item && !same ? hrefFor.read(target.id) : target.kind === "note" && target.id ? hrefFor.notes(target.id) : null}
      />
      {target.kind === "note" ? <NoteSide doc={doc} id={target.id} />
        : item && isLater(item) ? <p className="bs-empty">The text of this one isn’t here yet. Open it to get it.</p>
        : item ? <ItemSide key={item.id} item={item} main={doc} engine={engine} target={target} together={together} spot={spot} />
          : item === null ? <p className="bs-empty">That item has been removed, or has not arrived on this device yet.</p> : null}
    </aside>
  );
}

function Head({ title, onSwap, together, onTogether, href, width }: { title: string; onSwap: (() => void) | null; together: boolean | null; onTogether(): void; href: string | null; width: number }) {
  // The bar can also be dragged across to the other half.
  const from = useRef<number | null>(null);
  return (
    <div className="bs-head">
      <h2
        dir="auto" title={onSwap ? `${title}. Drag to the other side to swap.` : title}
        onPointerDown={(e) => { if (onSwap) { from.current = e.clientX; e.currentTarget.setPointerCapture?.(e.pointerId); } }}
        onPointerUp={(e) => { if (from.current !== null && from.current - e.clientX > 80 && e.clientX < window.innerWidth - width) onSwap?.(); from.current = null; }}
      >{title}</h2>
      {onSwap && <button type="button" className="bs-icon" aria-label="Swap sides" title="Swap sides" onClick={onSwap}><svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 8h13l-4-4M17 16H4l4 4" /></svg></button>}
      {together !== null && <button type="button" className="bs-btn" aria-pressed={together} onClick={onTogether}>{together && <Icon name="check" />}Scroll together</button>}
      {href && <a className="bs-icon" href={href} aria-label="Open on its own" title="Open on its own"><Icon name="external" /></a>}
      <button type="button" className="bs-icon" aria-label="Close" title="Close (Esc)" onClick={closeBeside}><Icon name="x" /></button>
    </div>
  );
}

function NoteSide({ doc, id }: { doc: Doc; id: string }) {
  const [fresh] = useState(() => newArticleNote(doc.id));
  const stored = useLive<Note | null | undefined>(async () => (id ? await getNote(id) : await getArticleNote(doc.id)) ?? null, [id, doc.id], undefined);
  const note = stored ?? (stored === null && !id ? fresh : null);
  if (!note) return stored === null ? <p className="bs-empty">That note has been removed, or has not arrived on this device yet.</p> : null;
  return <div className="bs-note ui"><NotesEditor key={note.id} note={note} /></div>;
}

/** Highlight colours for the side text. Its marks have their own names, as the reader redraws its own. */
function useMarkStyle(): string {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "paper");
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(document.documentElement.dataset.theme || "paper"));
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return HL_COLORS.map(({ id }) => `::highlight(beside-${id}){background-color:${hlTone(theme, id).fill}}`).join("")
    + "::highlight(beside-picked){text-decoration:underline solid 2px;text-underline-offset:5px}::highlight(beside-note){text-decoration:underline dotted;text-underline-offset:5px}";
}

const MARKS = [...HL_COLORS.map((c) => c.id), "picked", "note"].map((n) => `beside-${n}`);
const hasMarks = () => typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight === "function";

type Anchor = NonNullable<ReturnType<typeof anchorFrom>>;
interface ItemProps { item: Doc; main: Doc; engine: KitApi | null; target: Extract<Target, { kind: "item" }>; together: boolean; spot: React.RefObject<(() => Spot) | null> }

function ItemSide({ item, main, engine, target, together: joined, spot }: ItemProps) {
  const scroller = useRef<HTMLDivElement>(null), root = useRef<HTMLElement>(null), words = useRef<TextIndex | null>(null);
  const [html] = useState(() => directed(itemHtml(item)));
  const highlights = useLive<Highlight[] | null>(() => listHighlights(item.id), [item.id], null);
  const settings = useLive(() => getSettings(), [], null);
  const style = useMarkStyle();
  const [picked, setPicked] = useState<Anchor | null>(null), [open, setOpen] = useState("");
  const chosen = highlights?.find((h) => h.id === open);
  const other = item.id !== main.id;
  const say = (m: string, action?: { label: string; run(): void }) => engine?.toast(m, false, action);
  const index = () => (words.current ??= indexOf(root.current!));
  const [drawn, setDrawn] = useState<KitApi | null>(null);
  useEffect(() => setDrawn({ root: root.current! } as KitApi), []); // (pictures only need to know where the text is)
  usePictures(drawn, item);

  /** The paragraph at the top of the side. */
  const here = (): Spot => {
    const el = scroller.current, art = root.current;
    if (!el || !art) return { offset: 0, snippet: "" };
    const blocks = blocksOf(art), at = blocks.length && el.scrollTop > 0 ? blockAt(blocks, el.getBoundingClientRect().top + 8).i : 0;
    const offset = at > 0 ? index().offsetOf(blocks[at], 0) : 0;
    return { offset, snippet: index().text.slice(offset, offset + 60) };
  };
  spot.current = here;

  const goTo = (offset: number) => {
    const at = Math.max(0, Math.min(offset, index().text.length - 1)), el = scroller.current, range = index().rangeAt(at, at + 1);
    if (!el || !range) return;
    // (A part of a long book that isn't laid out yet has no place for its words: its paragraph stands for them.)
    const move = () => {
      const words = range.getBoundingClientRect?.(), box = words?.height ? words : range.startContainer.parentElement?.getBoundingClientRect();
      if (box) el.scrollTop += box.top - el.getBoundingClientRect().top - 24;
    };
    // A long book lays its parts out as they come into view, so a far place is found in two or three steps.
    range.startContainer.parentElement?.scrollIntoView?.({ block: "start" });
    move();
    requestAnimationFrame(() => { move(); requestAnimationFrame(move); });
  };

  // Where this side starts: what was asked for, else where it was left, else where the item was being read.
  const asked = target.h ? `h:${target.h}` : target.at !== undefined ? `at:${target.at}` : "";
  const placed = useRef<string | null>(null);
  useEffect(() => {
    if (placed.current === asked || (target.h && !highlights)) return;
    placed.current = asked;
    const h = target.h ? highlights?.find((x) => x.id === target.h) : undefined;
    if (h) { const at = locate(index().text, h); if (at) { setOpen(h.id); goTo(at[0]); } return; }
    if (target.at !== undefined) { goTo(target.at); return; }
    if (!other) return;
    void (async () => {
      const kept = (await getKept<Spot>(item.id, "beside", "place"))?.data ?? (await getPosition(item.id));
      if (!kept?.offset) return;
      const text = index().text, found = kept.snippet && !text.startsWith(kept.snippet, kept.offset) ? text.indexOf(kept.snippet) : -1;
      goTo(found >= 0 ? found : Math.min(kept.offset, text.length - 1));
    })();
  }, [asked, highlights]); // eslint-disable-line react-hooks/exhaustive-deps

  // Its place is kept like a reading place, apart from it: looking something up here doesn't count as reading it.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !other) return;
    let timer: ReturnType<typeof setTimeout> | undefined, due: Spot | null = null;
    const save = () => { clearTimeout(timer); if (due) { void keep(item.id, "beside", "place", due).catch(() => {}); due = null; } };
    const onScroll = () => { clearTimeout(timer); timer = setTimeout(() => { due = here(); save(); }, 600); };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    return () => { el.removeEventListener("scroll", onScroll); window.removeEventListener("pagehide", save); save(); };
  }, [item.id, other]); // eslint-disable-line react-hooks/exhaustive-deps

  // The marks.
  useEffect(() => {
    if (!hasMarks() || !highlights) return;
    const by: Record<string, Range[]> = Object.fromEntries(MARKS.map((n) => [n, []]));
    for (const h of highlights) {
      const at = locate(index().text, h), r = at && index().rangeAt(at[0], at[1]);
      if (!r) continue;
      (by[`beside-${h.color}`] ?? by["beside-yellow"]).push(r);
      if (h.note) by["beside-note"].push(r.cloneRange());
      if (h.id === open) by["beside-picked"].push(r.cloneRange());
    }
    for (const [name, ranges] of Object.entries(by)) CSS.highlights.set(name, new Highlight(...ranges));
  }, [highlights, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => { if (hasMarks()) MARKS.forEach((n) => CSS.highlights.delete(n)); }, []);

  // What is selected here gets its own small bar.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSelect = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const s = window.getSelection();
        if (!root.current) return;
        setPicked(s && !s.isCollapsed && s.rangeCount ? anchorFrom(root.current, index(), s.getRangeAt(0)) : null);
      }, 150);
    };
    document.addEventListener("selectionchange", onSelect);
    return () => { clearTimeout(timer); document.removeEventListener("selectionchange", onSelect); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll together: whichever side was last touched leads.
  useEffect(() => {
    const el = scroller.current, art = root.current;
    if (!joined || !el || !art || !engine) return;
    const left = { root: engine.root as Element, blocks: blocksOf(engine.root) as Element[] }, right = { root: art as Element, blocks: blocksOf(art) as Element[] };
    let lead: "left" | "right" = "left", frame = 0;
    const lines = () => ({ l: 90, r: el.getBoundingClientRect().top + 36 });
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (engine.isDestroyed()) return;
        const at = lines(), a = { ...left, line: at.l }, b = { ...right, line: at.r };
        if (lead === "left") el.scrollTop += together(a, b);
        else window.scrollBy(0, together(b, a));
      });
    };
    const who = (e: Event) => { lead = el.parentElement?.contains(e.target as Node) ? "right" : "left"; };
    const fromLeft = () => { if (lead === "left") follow(); }, fromRight = () => { if (lead === "right") follow(); };
    const kinds = ["pointerdown", "wheel", "touchstart", "keydown"] as const;
    kinds.forEach((k) => window.addEventListener(k, who, { capture: true, passive: true }));
    window.addEventListener("scroll", fromLeft, { passive: true });
    el.addEventListener("scroll", fromRight, { passive: true });
    follow();
    return () => {
      cancelAnimationFrame(frame);
      kinds.forEach((k) => window.removeEventListener(k, who, { capture: true }));
      window.removeEventListener("scroll", fromLeft);
      el.removeEventListener("scroll", fromRight);
    };
  }, [joined, engine]);

  const colors = settings?.colors ?? ["yellow"];
  const mark = (color: string) => {
    if (!picked) return;
    const now = Date.now();
    const row: Highlight = { ...picked, id: crypto.randomUUID(), docId: item.id, color, note: "", created: now, updatedAt: now, deleted: false };
    // (Its own Undo: without one, the button left over from a highlight on the other side would stand beside this.)
    saveHighlight(row).then(() => engine?.toast("Highlighted", false, { label: "Undo", stays: true, run: () => { void dropHighlight(row.id).catch(() => {}); } }), () => engine?.toast("This highlight couldn’t be saved.", true));
    window.getSelection()?.removeAllRanges();
    setPicked(null);
  };
  const remove = (h: Highlight) => {
    setOpen("");
    void dropHighlight(h.id).then(() => say("Highlight removed", { label: "Undo", run: () => { void saveHighlight({ ...h, updatedAt: Date.now() }).catch((e) => engine?.toast(e instanceof Error && e.message === GONE ? `${GONE}.` : "This highlight couldn’t be saved.", true)); } }));
  };
  const copy = () => {
    const h = chosen, at = picked;
    const link = hrefFor.passage(item.id, { offset: at?.start ?? 0, snippet: at?.text ?? "" });
    const nodes = h ? quoteCards([h], { title: item.title || "Untitled", docId: item.id })
      : markdownToDoc(`> ${passageWords(at!).replace(/\s+/g, " ")}\n\nFrom [${(item.title || "Untitled").replace(/[[\]]/g, "")}](${link})`).content ?? [];
    void addToNote(`notepad:${main.id}`, async () => (await getArticleNote(main.id)) ?? newArticleNote(main.id), nodes, (n, next, text) => ({ title: noteTitle(text, n.title), quotes: quotesInDoc(next) }))
      .then(() => say("Copied into your note"), () => engine?.toast("Couldn’t copy it into your note.", true));
    window.getSelection()?.removeAllRanges();
    setPicked(null);
  };

  const press = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest("a[href]"), href = a?.getAttribute("href") || "";
    if (a && href.startsWith("#")) {
      // A footnote goes to its place on this side; a link to another item takes this side there.
      e.preventDefault();
      e.stopPropagation();
      const to = targetOfLink(href);
      if (to) openBeside(to);
      else if (!href.startsWith("#/")) root.current!.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ block: "center" });
      else navigate(href);
      return;
    }
    const s = window.getSelection();
    if (a || !s?.anchorNode || !s.isCollapsed || !root.current!.contains(s.anchorNode)) return;
    const at = index().offsetOf(s.anchorNode, s.anchorOffset);
    setOpen(highlights?.find((h) => { const p = locate(index().text, h); return p && at >= p[0] && at < p[1]; })?.id ?? "");
  };

  return (
    <>
      <style>{style}</style>
      <div
        ref={scroller} className="bs-body" tabIndex={0} role="region" aria-label={item.title || "Untitled"}
        onKeyDown={(e) => {
          const n = e.key === "h" ? 0 : Number(e.key) - 1;
          if (picked && !e.ctrlKey && !e.metaKey && !e.altKey && colors[n]) { e.preventDefault(); mark(colors[n]); }
        }}
      >
        <article ref={root} className="article-body" lang={item.lang || undefined} dir={html.dir} onClick={press} dangerouslySetInnerHTML={{ __html: html.html }} />
      </div>
      {(picked || chosen) && (
        // (Pressing a button here must not take the selection away first.)
        <div className="bs-bar" role="group" aria-label={picked ? "Selected words" : "Highlight"} onPointerDown={(e) => e.preventDefault()}>
          {chosen && !picked && chosen.note && <p>{short(chosen.note, 200)}</p>}
          {picked && colors.map((c) => (
            <button key={c} type="button" className="bs-swatch" aria-label={`Highlight: ${labelOf(c, settings?.meanings)}`} title={labelOf(c, settings?.meanings)} onClick={() => mark(c)}>
              <i style={{ background: `var(--sw-${c})` }} />
            </button>
          ))}
          <button type="button" className="bs-btn" onClick={copy}><Icon name="notepad" />Copy into my note</button>
          {chosen && !picked && <button type="button" className="bs-btn" onClick={() => remove(chosen)}><Icon name="trash" />Remove</button>}
          {chosen && !picked && <button type="button" className="bs-icon" aria-label="Done" onClick={() => setOpen("")}><Icon name="x" /></button>}
        </div>
      )}
    </>
  );
}
