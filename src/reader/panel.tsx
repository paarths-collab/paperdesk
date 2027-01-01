// The side panel's host and state, shared by Pocket and Studio. Where it sits comes from the layout
// for this screen size (layouts.ts): docked right or left (resizable, folds to an edge tab), below the
// article (resizable), over the text, or a half/full pull-up sheet on phones. Whether it is open is
// kept on this device. Opening or closing it never moves your place in the article.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Highlight } from "../lib/types";
import type { KitApi, TableData } from "./kit";
import { Icon, layoutOf, type ViewProps } from "./shared";
import { BELOW_MAX, BELOW_MIN, SIDE_MAX, SIDE_MIN, belowPx, editLayout, placementFor, saveOpen, sidePx, startOpen, visibleTabs, type Placement } from "./layouts";
import { SidePanel, type ChartItem, type TabId } from "./SidePanel";
import { NotePicker } from "./NotePicker";
import type { NotepadApi } from "./NotepadTab";
import type { SearchApi } from "./SearchTab";
import type { AskRequest, Passage } from "./AskTab";
import type { AiTask } from "../lib/ai";
import { useIsBeside } from "./beside/open";
import "./panel.css";

const EMPTY = new Set<string>();
/** The sticky bar's height: the line kept in place when the panel opens or closes. */

export interface Panel {
  open: boolean;
  tab: TabId;
  placement: Placement;
  /** Opens it, at a tab. It is open the next time too, unless it is only for this visit (a mood). */
  openPanel(tab?: TabId, justNow?: boolean): void;
  close(): void;
  toggle(): void;
  /** Opens the search tab with the cursor in it. */
  search(): void;
  /** Opens Ask AI with the cursor in the question. */
  question(): void;
  /** Ask a question from elsewhere (goal card): opens Ask AI and sends it. */
  ask(prompt: string, task?: AiTask, passage?: Passage | null): void;
  /** Adds words (Markdown) to this item's notepad, without opening it. */
  clip(md: string): Promise<void>;
  /** Esc: closes the picker, or a panel that covers the text. True if something closed. */
  escape(): boolean;
  handlers: {
    onAsk(s: { text: string; section?: string; start?: number; anchor?: { start: number } }): void;
    onToNotepad(h: Highlight): void;
    onSendToNote(h: Highlight): void;
    onChart(data: TableData, table: HTMLTableElement): void;
  };
  element: React.ReactNode;
}

export function usePanel(o: { props: ViewProps; api: KitApi | null; apiRef: RefObject<KitApi | null>; list: Highlight[]; toast(m: string): void; onLayoutSheet(): void }): Panel {
  const { props, api, apiRef, list, toast } = o;
  const { size, layout, layouts } = layoutOf(props);
  const vp = props.viewport ?? { width: window.innerWidth, height: window.innerHeight };
  const placement = placementFor(size, layout, vp.width, vp.height);
  const [charts, setCharts] = useState<ChartItem[]>([]);
  const tabs = visibleTabs(layout, charts.length);
  const [open, setOpenState] = useState(() => startOpen(size, layout));
  const [tab, setTab] = useState<TabId>(tabs[0]);
  const [full, setFull] = useState(layout.sheet === "full");
  const [passage, setPassage] = useState<Passage | null>(null);
  const [askRequest, setAskRequest] = useState<AskRequest | null>(null);
  const [picker, setPicker] = useState<Highlight | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const notepadRef = useRef<NotepadApi | null>(null);
  const searchRef = useRef<SearchApi | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);
  const now = useRef({ open, placement, full, picker, size });
  now.current = { open, placement, full, picker, size };
  const html = document.documentElement;

  // Keep the line being read in place while the text reflows. (The engine puts it back again whenever the column
  // changes width.)
  const keepPlace = useCallback((change: () => void) => {
    const back = window.scrollY > 40 ? apiRef.current?.holdPlace() : undefined;
    change();
    if (back) requestAnimationFrame(back);
  }, [apiRef]);

  const setOpen = useCallback((v: boolean, justNow = false) => {
    if (now.current.open === v) return;
    now.current.open = v;
    const moves = now.current.placement === "right" || now.current.placement === "left";
    if (moves) keepPlace(() => setOpenState(v)); else setOpenState(v);
    // Opening and closing with a button is saved by us, on this device only.
    if (!justNow) saveOpen(now.current.size, v);
    if (v && now.current.placement === "sheet") setFull(layout.sheet === "full");
  }, [keepPlace, layout.sheet]);

  const openPanel = useCallback((t?: TabId, justNow?: boolean) => { if (t) setTab(t); setOpen(true, justNow); }, [setOpen]);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const toggle = useCallback(() => setOpen(!now.current.open), [setOpen]);
  // Something opened beside the text takes a docked panel's room: the panel folds away for as long.
  const beside = useIsBeside();
  useEffect(() => {
    if (!beside || !now.current.open || now.current.placement === "sheet") return;
    setOpen(false, true);
    return () => setOpen(true, true);
  }, [beside]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tab that's hidden in the layout still opens when asked for; the first shown tab otherwise.
  useEffect(() => { if (!tabs.includes(tab) && tab !== "ask" && tab !== "search" && tab !== "chart") setTab(tabs[0]); }, [tabs.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const onJump = useCallback(() => {
    const p = now.current.placement;
    if (p === "over") setOpen(false);
    if (p === "sheet") setFull(false);
  }, [setOpen]);

  const ask = useCallback((prompt: string, task: AiTask = "ask", psg: Passage | null = null) => {
    setAskRequest((r) => ({ n: (r?.n ?? 0) + 1, prompt, task, passage: psg }));
    openPanel("ask");
  }, [openPanel]);

  // On a phone the half-high sheet shows little more than the field: asking takes it to full height, and puts the
  // keyboard away so that the answer can be read.
  const asked = useCallback(() => {
    if (now.current.placement !== "sheet") return;
    setFull(true);
    if (window.matchMedia?.("(pointer: coarse)")?.matches) hostRef.current?.querySelector<HTMLElement>(".rp-composer textarea")?.blur();
  }, []);

  const clip = useCallback((md: string) => notepadRef.current?.clip(md) ?? Promise.reject(new Error("The notepad isn’t ready yet.")), []);

  // The cursor goes where someone would type next. (Left on the page, what they type would act on the text.)
  const question = useCallback(() => {
    openPanel("ask");
    // (Not once they are in the panel already.)
    setTimeout(() => { const h = hostRef.current; if (h && !h.contains(document.activeElement)) h.querySelector<HTMLElement>("#rp-ask-input")?.focus({ preventScroll: true }); }, 60);
  }, [openPanel]);

  const handlers: Panel["handlers"] = {
    onAsk: (s) => { setPassage({ text: s.text, section: s.section, start: s.start ?? s.anchor?.start }); question(); },
    onToNotepad: (h) => {
      openPanel("notepad");
      const go = () => notepadRef.current ? notepadRef.current.quote(h).then(() => toast("Added to your notepad"), () => toast("Couldn’t add it to the notepad")) : setTimeout(go, 50);
      go();
    },
    onSendToNote: (h) => setPicker(h),
    onChart: (data, table) => {
      const a = apiRef.current;
      setCharts((c) => [{ id: Date.now(), data, table, section: a ? a.sectionAt(a.offsetOf(table, 0)) : "" }, ...c]);
      openPanel("chart");
    },
  };

  // Closed with the keyboard in it, it gives the keyboard back to what opened it (a button, or the ⋯ of the menu).
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    return () => { setTimeout(() => {
      const at = document.activeElement;
      if (before?.isConnected && (!at || at === document.body || hostRef.current?.contains(at))) before.focus({ preventScroll: true });
    }); };
  }, [open]);

  const escape = () => {
    if (now.current.picker) { setPicker(null); return true; }
    const p = now.current.placement;
    if (now.current.open && (p === "over" || p === "sheet")) { setOpen(false); return true; }
    return false;
  };

  // Sizes in pixels (a drag in progress wins).
  const side = placement === "right" || placement === "left" ? drag ?? sidePx(layout, vp.width) : 0;
  const below = placement === "below" ? drag ?? belowPx(layout, vp.height) : 0;

  // The panel's place goes on <html> for the CSS (data-panel, data-panel-side and --pl / --pr / --pb).
  useLayoutEffect(() => {
    const ds = html.dataset, st = html.style;
    ds.panel = !open ? "closed" : placement === "right" || placement === "left" ? "docked" : placement;
    if (placement === "right" || placement === "left") ds.panelSide = placement; else delete ds.panelSide;
    st.setProperty("--panel", `${side || sidePx(layout, vp.width)}px`);
    st.setProperty("--panel-h", `${below || belowPx(layout, vp.height)}px`);
    st.setProperty("--pl", open && placement === "left" ? `${side}px` : "0px");
    st.setProperty("--pr", open && placement === "right" ? `${side}px` : "0px");
    st.setProperty("--pb", open && placement === "below" ? `${below}px` : "0px");
    ds.autohide = layout.hideBars ? "on" : "off";
  }, [open, placement, side, below, layout, vp.width, vp.height, html]);
  useEffect(() => () => {
    const ds = html.dataset;
    delete ds.panel; delete ds.panelSide; delete ds.autohide;
    ["--panel", "--panel-h", "--pl", "--pr", "--pb", "--vv-h", "--vv-top"].forEach((v) => html.style.removeProperty(v));
  }, [html]);

  // "In notes" markers in the article.
  useEffect(() => { api?.setMarked(props.quoted ?? EMPTY); }, [api, props.quoted]);

  // A link to a highlight, a saved word or a passage: once the page has settled, scroll there and flash it.
  useEffect(() => {
    const j = props.jump;
    // Followed once: a view built again (another look) has the same link, and the person has read on since.
    if (!j || j.done || !api) return;
    let live = true;
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready ?? Promise.resolve();
    fonts.then(() => setTimeout(() => {
      if (!live || api.isDestroyed()) return;
      j.done = true;
      if (j.place) {
        const at = api.findSpot(j.place);
        onJump();
        api.revealRange(at, at + Math.max(1, j.place.snippet.length));
        return;
      }
      if (!j.id) return;
      const there = api.get(j.id) ?? api.words.find((w) => w.id === j.id);
      if (!there || !api.rangeOf(there)) { toast("Couldn’t find that place in the book any more"); return; }
      onJump();
      api.scrollTo(j.id);
      props.onJumped?.();
    }, 80));
    return () => { live = false; };
  }, [props.jump?.n, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Keys for the panel and for search are commands: see lib/commands.ts and the views.)
  const search = useCallback(() => { openPanel("search"); setTimeout(() => searchRef.current?.focus(), 60); }, [openPanel]);

  // Phones: typing in the notepad or in Ask takes the sheet to full height, kept above the keyboard.
  useEffect(() => {
    if (placement !== "sheet") return;
    const vv = window.visualViewport;
    const sync = () => {
      if (!vv) return;
      const { height, offsetTop } = vv; // both first: asking after writing makes the browser go through the whole page once more
      html.style.setProperty("--vv-h", `${Math.round(height)}px`);
      html.style.setProperty("--vv-top", `${Math.round(offsetTop)}px`);
    };
    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    return () => { vv?.removeEventListener("resize", sync); vv?.removeEventListener("scroll", sync); };
  }, [placement, html]);

  const saveSize = (px: number) => {
    if (!props.onLayouts) return;
    const patch = placement === "below" ? { below: +(px / vp.height).toFixed(3) } : { side: +(px / vp.width).toFixed(3) };
    props.onLayouts({ ...layouts, [size]: editLayout(layout, patch) });
  };

  const element = (
    <>
      <aside
        ref={hostRef}
        className={`rp-host at-${placement}${open ? " is-open" : ""}${placement === "sheet" && full ? " is-full" : ""}`}
        aria-label="Side panel"
        inert={!open}
        onFocus={(e) => { if (placement === "sheet" && (e.target as Element).closest?.(".rp-np-editor, .rp-composer textarea")) setFull(true); }}
      >
        {placement === "sheet" && <SheetGrip full={full} onFull={setFull} onClose={close} />}
        {(placement === "right" || placement === "left" || placement === "below") && (
          <Resizer
            placement={placement}
            value={placement === "below" ? below : side}
            min={placement === "below" ? BELOW_MIN : SIDE_MIN}
            max={Math.round(placement === "below" ? vp.height * BELOW_MAX : vp.width * SIDE_MAX)}
            onDrag={setDrag}
            onDone={(px) => { setDrag(null); if (px === null) close(); else saveSize(px); }}
          />
        )}
        <SidePanel
          api={api}
          doc={props.doc}
          highlights={list}
          quoted={props.quoted ?? EMPTY}
          tabs={tabs}
          tab={tab}
          onTab={setTab}
          onClose={close}
          onJump={onJump}
          onLayout={o.onLayoutSheet}
          passage={passage}
          onClearPassage={() => setPassage(null)}
          askRequest={askRequest}
          onAsked={asked}
          charts={charts}
          meta={{ title: props.doc.title, author: props.doc.author, source: props.doc.siteName || props.doc.url, goal: props.doc.goal }}
          notepadRef={notepadRef}
          searchRef={searchRef}
          toNotepad={handlers.onToNotepad}
          toast={toast}
          active={open}
        />
      </aside>
      {!open && (placement === "right" || placement === "left") && (
        <button className={`rp-edge at-${placement}`} onClick={() => openPanel()} aria-label={`Open the side panel${list.length ? `, ${list.length} ${list.length === 1 ? "highlight" : "highlights"}` : ""}`} title="Open the side panel (\)">
          <Icon name="panel" />
          <span className="rp-edge-n">{list.length || ""}</span>
        </button>
      )}
      <NotePicker highlight={picker} doc={props.doc} onClose={() => setPicker(null)} toast={toast} />
    </>
  );

  return { open, tab, placement, openPanel, close, toggle, search, question, ask, clip, escape, handlers, element };
}

/** Drag the top of the sheet up for full height, down for half height or to close. */
function SheetGrip({ full, onFull, onClose }: { full: boolean; onFull(v: boolean): void; onClose(): void }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className="rp-grip"
      onPointerDown={(e) => { start.current = e.clientY; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (s == null) return;
        const dy = e.clientY - s;
        if (dy < -40) onFull(true);
        else if (dy > 40) { if (full) onFull(false); else onClose(); }
      }}
      onPointerCancel={() => { start.current = null; }}
    >
      <button className="handle" aria-label={full ? "Make the panel smaller" : "Make the panel taller"} onClick={() => onFull(!full)} />
    </div>
  );
}

/** The panel's edge: drag (44px grab area) or arrow keys to resize. Dragging a below panel all the way down closes it. */
function Resizer({ placement, value, min, max, onDrag, onDone }: { placement: "right" | "left" | "below"; value: number; min: number; max: number; onDrag(px: number | null): void; onDone(px: number | null): void }) {
  const drag = useRef<{ start: number; from: number; last: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  const at = (e: React.PointerEvent) => (placement === "below" ? e.clientY : e.clientX);
  const sizeFrom = (pos: number) => {
    const d = drag.current!;
    const delta = pos - d.start;
    return placement === "right" ? d.from - delta : placement === "left" ? d.from + delta : d.from - delta;
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div
      className={`rp-resize at-${placement}`}
      role="separator"
      tabIndex={0}
      aria-label="Resize the panel"
      aria-orientation={placement === "below" ? "horizontal" : "vertical"}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={(e) => { drag.current = { start: at(e), from: value, last: value }; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); e.preventDefault(); }}
      onPointerMove={(e) => { if (!drag.current) return; const raw = sizeFrom(at(e)); drag.current.last = raw; onDrag(clamp(raw)); }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (Math.abs(d.last - d.from) < 3) { onDrag(null); return; }
        onDone(placement === "below" && d.last < min * 0.55 ? null : clamp(d.last));
      }}
      onPointerCancel={() => { drag.current = null; onDrag(null); }}
      onKeyDown={(e) => {
        const grow = placement === "right" ? "ArrowLeft" : placement === "left" ? "ArrowRight" : "ArrowUp";
        const shrink = placement === "right" ? "ArrowRight" : placement === "left" ? "ArrowLeft" : "ArrowDown";
        const step = e.shiftKey ? 64 : 24;
        let next = value;
        if (e.key === grow) next = clamp(value + step);
        else if (e.key === shrink) next = clamp(value - step);
        else if (e.key === "Home") next = min;
        else if (e.key === "End") next = max;
        else return;
        e.preventDefault();
        onDrag(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => onDone(next), 500);
      }}
    />
  );
}
