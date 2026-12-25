// Pocket: the quiet, phone-first reading view (prototypes/b-pocket.html).
import { useEffect, useMemo, useRef, useState } from "react";
import type { Highlight, Settings } from "../lib/types";
import type { NarrationState } from "./kit";
import { Icon, docDate, docGoal, kindLabel, layoutOf, searchWeb, useEngine, useProgress, type ViewProps } from "./shared";
import { usePanel } from "./panel";
import { ReaderProvider, useCommands, useReaderCore, useReaderValue, type Reader } from "./reader";
import { Extras, HelpButton } from "./extras";
import { HighlightPicker, ToneCards } from "../ui/ColourChoices";
import { LayoutSheet } from "./LayoutSheet";
import { ReaderMenu } from "./ReaderMenu";
import { shortcutsName } from "./nav/Shortcuts";
import { useBackButton } from "./backButton";
import { editLayout } from "./layouts";
import { trapTab } from "../ui/focusTrap";
import { useFocusInside } from "./sheet";
import { usualComfort } from "./ways/aids";
import { FontChoice, Spacing, type Draw } from "./ways/Comfort";
import { useGoTo } from "./ways/goTo";
import { MODE_HINTS, VIEW_FONTS, VIEW_TONES, SIZE_MAX, SIZE_MIN, clampSize, fontFor, resolveMode, themeFor } from "./appearance";
import { cover, hash } from "./cover";
import "./pocket.css";

type Sheet = null | "settings";
const MODES: [Settings["mode"], string, string][] = [["light", "sun", "Light"], ["dark", "moon", "Dark"], ["eyesafe", "eye", "Eye safe"], ["auto", "auto", "Auto"]];
const LEADING: [Settings["leading"], string][] = [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]];
const WIDTH: [Settings["width"], string][] = [["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]];
const LOOKS: [Settings["look"], string][] = [["auto", "Auto"], ["pocket", "Pocket"], ["studio", "Studio"]];
/** The spacing controls in this look: rows with the control on the right. */
const DRAW: Draw = {
  slide: (name, words, input) => <div key={name} className="srow"><span>{name}<small>{words}</small></span>{input}</div>,
  pick: (name, value, options, onPick) => (
    <div key={name} className="srow">
      <span>{name}</span>
      <div className="pair tri" role="group" aria-label={name}>{options.map(([v, label]) => <button key={v} className="pill" aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>)}</div>
    </div>
  ),
};

export function PocketView(props: ViewProps) {
  const { doc, html, settings, onSettings } = props;
  const libraryHref = props.libraryHref ?? "#/inbox";
  const rootRef = useRef<HTMLElement>(null);
  const goalRef = useRef<HTMLSpanElement>(null);
  const [list, setList] = useState<Highlight[]>(props.highlights);
  const [progress, setProgress] = useProgress();
  const [narr, setNarr] = useState<NarrationState | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [page, setPage] = useState(0);
  /** What the second page of the settings shows: its rows, or one of the lists behind them. */
  const [part, setPart] = useState<"font" | "spacing" | null>(null);
  const sheetRef = useRef({ sheet, menuOpen, layoutOpen });
  sheetRef.current = { sheet, menuOpen, layoutOpen };
  const { size: screen, layout, layouts } = layoutOf(props);
  const panelApi = useRef<ReturnType<typeof usePanel> | null>(null);
  const htmlEl = document.documentElement;

  const openSheet = (name: Sheet) => setSheet(name);
  const closeSheets = () => { setSheet(null); setPart(null); };
  const toast: Reader["toast"] = (m, warn, action) => apiRef.current?.toast(m, warn, action);
  const core = useReaderCore();
  // Focus mode (F key) hides the bars; the Exit button and Esc bring them back
  const setFocus = (on: boolean) => { htmlEl.dataset.focus = on ? "on" : "off"; toast(on ? "Focus mode on (F to exit)" : "Focus mode off"); };

  const api = useEngine(rootRef, props, {
    onChange: setList,
    onProgress: setProgress,
    onNarration: setNarr,
    onAsk: (s) => { closeSheets(); panelApi.current?.handlers.onAsk(s); },
    onToNotepad: (h) => panelApi.current?.handlers.onToNotepad(h),
    onSendToNote: (h) => panelApi.current?.handlers.onSendToNote(h),
    onSearch: (s) => searchWeb(s.text),
    onChart: (data, table) => panelApi.current?.handlers.onChart(data, table),
    onEscape: () => {
      const { sheet: sh, menuOpen: m, layoutOpen: lo } = sheetRef.current;
      if (lo) { setLayoutOpen(false); return; }
      if (core.sheet) { core.setSheet(null); return; }
      if (sh || m) { closeSheets(); setMenuOpen(false); return; }
      if (panelApi.current?.escape()) return;
      if (htmlEl.dataset.focus === "on") setFocus(false);
    },
    onToggleFocus: () => setFocus(htmlEl.dataset.focus !== "on"),
    onCommand: core.dispatch,
  });
  const apiRef = useRef(api);
  apiRef.current = api;
  const panel = usePanel({ props, api, apiRef, list, toast: (m) => toast(m), onLayoutSheet: () => setLayoutOpen(true) });
  panelApi.current = panel;
  const bar = layout.bar;
  useBackButton(!!(core.sheet || sheet || menuOpen || layoutOpen || (panel.open && panel.placement === "sheet")));
  const setLayout = (patch: Parameters<typeof editLayout>[1]) => props.onLayouts?.({ ...layouts, [screen]: editLayout(layout, patch) });
  const toggleDone = () => { const v = !doc.done; props.onDone(v); toast(v ? "Marked as finished" : "Marked as not finished"); };
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => { if (!(e.target as Element)?.closest?.(".rd-menu, .p-more")) setMenuOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);
  useEffect(() => () => { delete document.documentElement.dataset.focus; }, []);

  // The goal is typed in place; it's put back only when it isn't being edited.
  const goal = docGoal(doc);
  useEffect(() => { const g = goalRef.current; if (g && document.activeElement !== g) g.textContent = goal; }, [goal]);

  const thumb = useMemo(() => cover({ width: 300, height: 300, seed: (hash(doc.id) % 97) + 1 }), [doc.id]);
  const minutes = api?.totalMinutes ?? Math.max(1, Math.round((doc.words || 0) / 230));
  const p = progress.pct;
  const meta = [doc.author, docDate(doc), p > 0.02 && p < 0.98 ? `${progress.left} min left` : `${minutes} min`].filter(Boolean).join(" · ");
  const mode = resolveMode(settings.mode);
  const tone = themeFor(settings, "pocket", mode);
  const fonts = VIEW_FONTS.pocket;
  const font = fontFor(settings, "pocket"), fontName = (fonts.find((f) => f[0] === font) || fonts[0])[1];
  const spacing = usualComfort(settings.comfort) ? "Usual" : "Changed";
  const size = clampSize(settings.size);
  const n = api?.narrator;
  useCommands(core.handle, {
    text: () => { if (sheetRef.current.sheet) closeSheets(); else openSheet("settings"); },
    panel: () => panel.toggle(),
    search: () => panel.search(),
    ask: () => panel.openPanel("ask"),
    note: () => panel.openPanel("notepad"),
    listen: (arg) => { if (arg.offset !== undefined) n?.playAt(arg.offset); else n?.toggle(); },
    done: toggleDone,
  });
  const reader = useReaderValue(core, {
    doc, api, root: rootRef.current, list, settings, onSettings, visit: props.visit ?? null, setVisit: (v) => props.onVisit?.(v), start: props.start ?? null,
    narr, progress, panel, look: "pocket", size: screen, toast,
  });

  // The settings take the focus and give it back; another sheet that opens takes their place.
  const card = useFocusInside(sheet === "settings"), rows = useRef<HTMLDivElement>(null), goTo = useGoTo(rows);
  const sheetOver = core.sheet !== core.window;
  useEffect(() => { if (sheetOver) { setSheet(null); setPart(null); } }, [sheetOver]);
  const show = (next: "font" | "spacing" | null) => { setPart(next); goTo(next ? ".back" : `[data-opens=${part}]`); };

  return (
    <ReaderProvider value={reader}>
    <div className="rd rd-pocket">
      <header className="top">
        <a className="ibtn" href={libraryHref} aria-label="Back to library"><Icon name="back" /></a>
        <div className="p-more" style={{ display: "flex", gap: 4, position: "relative" }}>
          <button className="ibtn ring" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><Icon name="more" /></button>
          {menuOpen && (
            <ReaderMenu
              doc={doc}
              articleText={() => api?.text() || doc.text || ""}
              toast={toast}
              onClose={() => setMenuOpen(false)}
              groups={[
                [
                  { label: "Contents", icon: "list", run: () => reader.run("contents") },
                  !bar.includes("search") && { label: "Search", icon: "search", run: () => panel.openPanel("search") },
                  !bar.includes("listen") && { label: "Listen", icon: "headphones", run: () => reader.run("listen") },
                  !bar.includes("ways") && { label: "Ways to read", icon: "ways", run: () => reader.run("ways") },
                  !bar.includes("notes") && { label: "Notes and highlights", icon: "notepad", run: () => panel.openPanel("notepad") },
                  !bar.includes("ask") && { label: "Ask AI", icon: "sparkles", run: () => panel.openPanel("ask") },
                ],
                [
                  reader.can("session") && { label: "Short session", icon: "clock", run: () => reader.run("session") },
                  reader.can("check") && { label: "Check what you remember", icon: "cards", run: () => reader.run("check") },
                  { label: "Focus mode", icon: "focus", run: () => setFocus(true) },
                  { label: doc.done ? "Mark as not finished" : "Mark as read", icon: "check", run: toggleDone },
                ],
                [
                  !bar.includes("aa") && { label: "Reading settings", icon: "type", run: () => openSheet("settings") },
                  { label: "Layout…", icon: "layout", run: () => setLayoutOpen(true) },
                  { ...shortcutsName(), run: () => reader.run("shortcuts") },
                ],
              ]}
            />
          )}
        </div>
        <span className="progress" style={{ width: `${(p * 100).toFixed(1)}%` }} />
      </header>

      <main className="page">
        <p className="kicker">{[kindLabel(doc), doc.genre].filter(Boolean).join(" · ")}</p>
        <h1 lang={doc.lang || undefined} dir="auto">{doc.title}</h1>
        <p className="meta">{meta}</p>
        {doc.previewOnly && <p className="preview-note">Only the start of this article was available: the site keeps the rest for subscribers.</p>}
        <details className="pocket-goal">
          <summary>Reading goal</summary>
          <div className="goal" onClick={() => goalRef.current?.focus()}>
            <Icon name="target" />
            <div>
              <b>Reading for</b>
              <span
                ref={goalRef}
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-label="Reading goal"
                spellCheck={false}
                data-placeholder="What do you want to get from this? Tap to write it."
                onBlur={(e) => { const g = (e.currentTarget.textContent || "").trim(); if (g !== goal) { props.onGoal(g); toast("Goal saved"); } }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
              />
            </div>
          </div>
          {goal && <button className="goal-ask" onClick={() => panel.ask(`Am I on track for my goal: ${goal}`, "goal")}><Icon name="sparkles" />Am I on track?</button>}
        </details>
        <hr className="rule" />
        <article className="article-body" lang={doc.lang || undefined} dir="auto" ref={rootRef} dangerouslySetInnerHTML={{ __html: html }} />
        <div className="end">
          <div>You reached the end of “{doc.title}”.</div>
          <button className="done" onClick={toggleDone}>
            <Icon name="check" />
            {doc.done ? "Finished" : "Mark as read"}
          </button>
          {goal && <button className="goal-ask" onClick={() => panel.ask(`Did this article answer my goal: ${goal}? What did it say, and what is still open?`, "goal")}><Icon name="sparkles" />Check my goal</button>}
          <a className="lib" href={libraryHref}>Back to library</a>
        </div>
      </main>

      <div className="dock">
        <div className={`mini${narr?.active ? " is-on" : ""}`}>
          <button className="x" aria-label="Stop narration" onClick={() => n?.stop()}><Icon name="x" /></button>
          <div className="thumb" dangerouslySetInnerHTML={{ __html: thumb }} />
          <div className="txt">
            <div className="t">{doc.title}</div>
            <div className="s">{narr ? (narr.mode === "sim" && narr.playing ? `Read-along · ${narr.minutesLeft} minutes left` : `${narr.minutesLeft} minutes left`) : ""}</div>
          </div>
          <button className="ctl rate" aria-label="Playback speed" onClick={() => n?.cycleRate()}>{(narr?.rate ?? 1) + "×"}</button>
          <button className="ctl" aria-label={narr?.playing ? "Pause" : "Play"} onClick={() => n?.toggle()}><Icon name={narr?.playing ? "pause" : "play"} /></button>
          <span className="track" style={{ width: narr && narr.total ? `${(narr.index / narr.total) * 100}%` : 0 }} />
        </div>
        <div className="bars">
        <nav className="tabbar" aria-label="Paperdesk actions">
          {bar.map((b) => {
            if (b === "listen") return <button key={b} className="ibtn" aria-label={narr?.playing ? "Pause listening" : "Listen"} onClick={() => n?.toggle()}><Icon name={narr?.playing ? "pause" : "headphones"} /></button>;
            if (b === "ways") return <button key={b} className="ibtn" aria-label="Ways to read" aria-expanded={core.sheet === "ways"} onClick={() => reader.run("ways")}><Icon name="ways" /></button>;
            if (b === "ask") return <button key={b} className="ibtn" aria-label="Ask AI" onClick={() => panel.openPanel("ask")}><Icon name="sparkles" /></button>;
            if (b === "search") return <button key={b} className="ibtn" aria-label="Search" onClick={() => panel.openPanel("search")}><Icon name="search" /></button>;
            if (b === "notes") return (
              <button key={b} className="ibtn" aria-label="Notes and highlights" aria-expanded={panel.open} onClick={() => (panel.open ? panel.close() : panel.openPanel())}>
                <Icon name="notepad" />
                <span className="badge">{list.length || ""}</span>
              </button>
            );
            if (b === "aa") return <button key={b} className="ibtn" aria-label="Reading settings" onClick={() => openSheet("settings")}><Icon name="type" /></button>;
            return null;
          })}
          {!bar.length && <button className="ibtn" aria-label="More" onClick={() => setMenuOpen(true)}><Icon name="more" /></button>}
        </nav>
        <HelpButton className="p-help" />
        </div>
      </div>

      <button className="focus-exit" type="button" aria-label="Exit focus mode" onClick={() => setFocus(false)}><Icon name="x" />Exit focus</button>
      <button className="focus-notes" type="button" aria-label="Open notes (leaves focus mode)" onClick={() => { setFocus(false); panel.openPanel("notepad"); }}><Icon name="note" /></button>
      <div className={`scrim${sheet ? " is-on" : ""}`} onClick={closeSheets} />

      <section
        ref={card} className={`sheet${sheet === "settings" ? " is-open" : ""}`} role="dialog" aria-modal="true" aria-label="Reading settings" inert={sheet !== "settings"} tabIndex={-1}
        // Esc goes back one step: from a list to the rows, then out.
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (part) show(null); else closeSheets(); } else trapTab(card.current, e); }}
      >
        <button className="handle" aria-label="Close" onClick={closeSheets} />
        <div className="pages" onScroll={(e) => { const t = e.currentTarget; setPage(Math.round(t.scrollLeft / Math.max(1, t.clientWidth))); }}>
          <div className="spage">
            <div className="modes" role="group" aria-label="Appearance">
              {MODES.map(([m, ic, label]) => (
                <button key={m} aria-pressed={settings.mode === m} onClick={() => onSettings({ mode: m })}><Icon name={ic} />{label}</button>
              ))}
            </div>
            <p className="hint">{MODE_HINTS.pocket[settings.mode] || ""}</p>
            <div className="srow">
              <span>Page colour</span>
              <ToneCards tones={VIEW_TONES.pocket[mode]} value={tone} label="Page colour" onPick={(id) => onSettings({ tones: { ...settings.tones, pocket: { ...settings.tones.pocket, [mode]: id } } })} />
            </div>
            <div className="srow">
              <span>Brightness</span>
              <input
                className="wy-range"
                type="range"
                min={45}
                max={100}
                value={Math.round(100 - (settings.dim || 0) * 100)}
                aria-label="Brightness"
                onChange={(e) => onSettings({ dim: +((100 - +e.target.value) / 100).toFixed(2) })}
              />
            </div>
          </div>
          <div className="spage" ref={rows}>
            {part && <button className="back" onClick={() => show(null)}><Icon name="back" />{part === "font" ? "Typeface" : "Spacing and contrast"}</button>}
            {part === "font" && <FontChoice fonts={fonts} value={font} onPick={(id) => onSettings({ font: { ...settings.font, pocket: id } })} />}
            {part === "spacing" && <Spacing comfort={settings.comfort} forNow={!!props.visit?.patch.comfort} onChange={(comfort) => onSettings({ comfort })} draw={DRAW} />}
            {!part && <>
            <div className="srow">
              <span>Typeface</span>
              <button className="pill" data-opens="font" aria-label={`Typeface: ${fontName}`} style={{ fontFamily: "var(--read-font)" }} onClick={() => show("font")}>{fontName}</button>
            </div>
            <div className="srow">
              <span>Font size</span>
              <div className="pair tri" role="group" aria-label="Font size">
                <button className="pill" aria-label="Smaller" onClick={() => onSettings({ size: Math.max(SIZE_MIN, size - 1) })}>—</button>
                <span className="val">{size}</span>
                <button className="pill" aria-label="Larger" onClick={() => onSettings({ size: Math.min(SIZE_MAX, size + 1) })}>+</button>
              </div>
            </div>
            <div className="srow">
              <span>Justify text</span>
              <button className="pill" aria-pressed={!!settings.justify} onClick={() => onSettings({ justify: !settings.justify })}>{settings.justify ? "On" : "Off"}</button>
            </div>
            <div className="srow">
              <span>Line spacing</span>
              <div className="pair tri" role="group" aria-label="Line spacing">
                {LEADING.map(([v, label]) => <button key={v} className="pill" aria-pressed={settings.leading === v} onClick={() => onSettings({ leading: v })}>{label}</button>)}
              </div>
            </div>
            <div className="srow">
              <span>Spacing and contrast</span>
              <button className="pill" data-opens="spacing" aria-label={`Spacing and contrast: ${spacing.toLowerCase()}`} onClick={() => show("spacing")}>{spacing}</button>
            </div>
            <div className="srow">
              <span>Width</span>
              <div className="pair tri" role="group" aria-label="Column width">
                {WIDTH.map(([v, label]) => <button key={v} className="pill" aria-pressed={settings.width === v} onClick={() => (props.onLayouts ? setLayout({ textWidth: v }) : onSettings({ width: v }))}>{label}</button>)}
              </div>
            </div>
            </>}
          </div>
          <div className="spage">
            <div className="srow">
              <span>Look</span>
              <div className="pair tri" role="group" aria-label="Reading look">
                {LOOKS.map(([v, label]) => {
                  const cur = screen !== "phone" && layout.look !== "auto" ? layout.look : settings.look || "auto";
                  return <button key={v} className="pill" aria-pressed={cur === v} onClick={() => (screen !== "phone" && props.onLayouts ? setLayout({ look: v }) : onSettings({ look: v }))}>{label}</button>;
                })}
              </div>
            </div>
            <div className="srow"><span>Highlight colours</span></div>
            <HighlightPicker colors={settings.colors} onColors={(colors) => onSettings({ colors })} toast={toast} />
            <div className="srow"><span>Layout</span><button className="pill" onClick={() => { closeSheets(); setLayoutOpen(true); }}><Icon name="layout" />Layout…</button></div>
          </div>
        </div>
        <div className="dots">{[0, 1, 2].map((i) => <span key={i} className={i === page ? "on" : ""} />)}</div>
      </section>

      {panel.element}
      <LayoutSheet open={layoutOpen} size={screen} layouts={layouts} onLayouts={(next, label) => props.onLayouts?.(next, label)} onClose={() => setLayoutOpen(false)} toast={toast} />
      <Extras />
    </div>
    </ReaderProvider>
  );
}
