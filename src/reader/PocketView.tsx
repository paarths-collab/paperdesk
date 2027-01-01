// Pocket: the quiet, phone-first reading view (prototypes/b-pocket.html).
import { AlsoAtEnd } from "../ui/map/AlsoAtEnd";
import { useEffect, useRef, useState, useMemo } from "react";
import { inMinutes } from "../lib/reading";
import type { Highlight, Settings } from "../lib/types";
import type { NarrationState } from "./kit";
import { Icon, docDate, docGoal, kindLabel, layoutOf, searchWeb, useEngine, useProgress, type ViewProps } from "./shared";
import { usePanel } from "./panel";
import { ReaderProvider, useCommands, useReaderCore, useReaderValue, type Reader } from "./reader";
import { Extras, HelpButton } from "./extras";
import { HighlightPicker, ToneCards } from "../ui/ColourChoices";
import { LayoutSheet } from "./LayoutSheet";
import { ReaderMenu } from "./ReaderMenu";
import { setChoosing, besideName } from "./beside/open";
import { shortcutsName } from "./nav/Shortcuts";
import { guessLang } from "./listen/language";
import { useBackButton } from "./backButton";
import { directed, lineDirection } from "./direction";
import { editLayout } from "./layouts";
import { trapTab } from "../ui/focusTrap";
import { useFocusInside } from "./sheet";
import { usualComfort } from "./ways/aids";
import { FontChoice, Spacing, type Draw } from "./ways/Comfort";
import { useGoTo } from "./ways/goTo";
import { MODE_HINTS, VIEW_FONTS, VIEW_TONES, SIZE_MAX, SIZE_MIN, clampSize, fontFor, resolveMode, themeFor, bothFonts, bothTones } from "./appearance";
import { TurnChoice } from "./pages/TurnChoice";
import { PhonePlayer } from "./listen/Player";
import "./pocket.css";

type Sheet = null | "settings";
const MODES: [Settings["mode"], string, string][] = [["light", "sun", "Light"], ["dark", "moon", "Dark"], ["eyesafe", "eye", "Eye safe"], ["auto", "auto", "Auto"]];
const LEADING: [Settings["leading"], string][] = [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]];
const WIDTH: [Settings["width"], string][] = [["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]];
const LOOKS: [Settings["look"], string][] = [["auto", "Auto"], ["pocket", "Pocket"], ["studio", "Studio"]];
/** The parts of the reading settings, side by side. The letters come first: they are what most people look for. */
const PARTS = ["Text", "Colours", "More"];
/** Narrower than this, the narrowest width is as wide as the window: a choice of width would do nothing. */
const WIDTH_FROM = 500;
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
  // An item saved without its language is told in the one its words look like, as the voice hears it.
  const lang = useMemo(() => doc.lang || guessLang(doc.text) || undefined, [doc.id, doc.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const libraryHref = props.libraryHref ?? "#/inbox";
  const rootRef = useRef<HTMLElement>(null);
  const shown = useMemo(() => directed(html), [html]);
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

  const pages = useRef<HTMLDivElement>(null);
  const turnTo = (i: number, behavior?: ScrollBehavior) => {
    pages.current?.scrollTo?.({ left: i * pages.current.clientWidth, behavior });
    setPage(i);
  };
  const openSheet = (name: Sheet) => { turnTo(0, "instant"); setSheet(name); };
  const closeSheets = () => { setSheet(null); setPart(null); };
  const toast: Reader["toast"] = (m, warn, action) => apiRef.current?.toast(m, warn, action);
  const core = useReaderCore();
  // Focus mode (F key) hides the bars; the Exit button and Esc bring them back
  const setFocus = (on: boolean) => { htmlEl.dataset.focus = on ? "on" : "off"; toast(on ? "Focus mode on" : "Focus mode off"); };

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
  // In a wider window these are the phone's buttons too: the list for that size is about Studio's strip.
  const bar = screen === "phone" || !layout.bar.length ? layout.bar : layouts.phone.bar;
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

  const minutes = api?.totalMinutes ?? Math.max(1, Math.round((doc.words || 0) / 230));
  const p = progress.pct;
  const meta = [doc.author, docDate(doc), p > 0.02 && p < 0.98 ? `${inMinutes(progress.left)} left` : inMinutes(minutes)].filter(Boolean).join(" · ");
  const mode = resolveMode(settings.mode);
  const tone = themeFor(settings, "pocket", mode);
  const fonts = VIEW_FONTS.pocket;
  const font = fontFor(settings, "pocket"), fontName = (fonts.find((f) => f[0] === font) || fonts[0])[1];
  const spacing = usualComfort(settings.comfort) ? "Usual" : "Changed";
  const size = clampSize(settings.size);
  /** A tenth darker or lighter, between as bright as the screen is and 45%. */
  const dimBy = (step: 1 | -1) => Math.max(0, Math.min(0.55, +((settings.dim || 0) + step * 0.1).toFixed(2)));
  useCommands(core.handle, {
    text: () => { if (sheetRef.current.sheet) closeSheets(); else openSheet("settings"); },
    panel: () => panel.toggle(),
    search: () => panel.search(),
    ask: () => panel.question(),
    note: () => panel.openPanel("notepad"),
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
        <a className="ibtn" href={props.back?.href ?? libraryHref} aria-label={props.back?.label ?? "Back to library"}><Icon name="back" /></a>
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
                  reader.can("pages") && { label: "Original pages", icon: "external", run: () => reader.run("pages") },
                  reader.can("scan") && { label: "Read the pages", icon: "type", run: () => reader.run("scan") },
                  !bar.includes("search") && { label: "Search", icon: "search", run: () => panel.search() },
                  !bar.includes("listen") && { label: "Listen", icon: "headphones", run: () => reader.run("listen") },
                  !bar.includes("ways") && { label: "Ways to read", icon: "ways", run: () => reader.run("ways") },
                  !bar.includes("notes") && { label: "Notes and highlights", icon: "notepad", run: () => panel.openPanel("notepad") },
                  !bar.includes("ask") && { label: "Ask AI", icon: "sparkles", run: () => panel.question() },
                ],
                [
                  reader.can("session") && { label: "Short session", icon: "clock", run: () => reader.run("session") },
                  reader.can("digest") && { label: "Main points", icon: "points", run: () => reader.run("digest") },
                  reader.can("check") && { label: "Quick check", icon: "cards", run: () => reader.run("check") },
                  { label: `${besideName()}…`, icon: "panel", run: () => setChoosing(true) },
                  { label: "Focus mode", icon: "focus", run: () => setFocus(true) },
                  { label: doc.done ? "Mark as not finished" : "Mark as finished", icon: "check", run: toggleDone },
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
        <h1 lang={lang} dir={lineDirection(doc.title, shown.dir)}>{doc.title}</h1>
        <p className="meta">{meta}</p>
        {doc.previewOnly && <p className="preview-note">Only the start of this article was available: the site keeps the rest for subscribers.</p>}
        <button type="button" className="lg-open" onClick={() => reader.run("learning")}><Icon name="target" />Reading guide</button>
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
        <article className="article-body" lang={lang} dir={shown.dir} ref={rootRef} dangerouslySetInnerHTML={{ __html: shown.html }} />
        {/* With no words there is no end to reach. */}
        {api?.totalWords !== 0 && (
        <div className="end">
          <div>You reached the end of “{doc.title}”.</div>
          {doc.done && <p className="finished"><Icon name="check" />Finished</p>}
          {/* One button, so that the keyboard stays on it. Once finished it is quiet: the library is what comes next. */}
          <button className={doc.done ? "undone" : "done"} onClick={toggleDone}>
            {!doc.done && <Icon name="check" />}
            {doc.done ? "Mark as not finished" : "Mark as finished"}
          </button>
          {goal && <button className="goal-ask" onClick={() => panel.ask(`Did this article answer my goal: ${goal}? What did it say, and what is still open?`, "goal")}><Icon name="sparkles" />Check my goal</button>}
          <button type="button" className="lg-open" onClick={() => reader.run("report")}><Icon name="points" />Learning report</button>
          <a className="lib" href={libraryHref}>Back to library</a>
          <AlsoAtEnd docId={doc.id} />
        </div>
        )}
      </main>

      <div className="dock">
        <PhonePlayer />
        <div className="bars">
        <nav className="tabbar" aria-label="Paperdesk actions">
          {bar.map((b) => {
            // While the player is there it has the one button for the voice. For a keyboard, the focus moves over to it.
            if (b === "listen") return narr?.active ? null : <button key={b} className="ibtn" data-listen aria-label="Listen" onClick={(e) => { const keys = !e.detail; reader.run("listen"); if (keys) requestAnimationFrame(() => document.querySelector<HTMLElement>(".ln-phone .ln-play")?.focus({ preventScroll: true })); }}><Icon name="headphones" /></button>;
            if (b === "ways") return <button key={b} className="ibtn" aria-label="Ways to read" aria-expanded={core.sheet === "ways"} onClick={() => reader.run("ways")}><Icon name="ways" /></button>;
            if (b === "ask") return <button key={b} className="ibtn" aria-label="Ask AI" onClick={() => panel.question()}><Icon name="sparkles" /></button>;
            if (b === "search") return <button key={b} className="ibtn" aria-label="Search" onClick={() => panel.search()}><Icon name="search" /></button>;
            if (b === "notes") return (
              <button key={b} className="ibtn" aria-label={`Notes and highlights${list.length ? `, ${list.length}` : ""}`} aria-expanded={panel.open} onClick={() => (panel.open ? panel.close() : panel.openPanel(panel.tab === "highlights" ? "highlights" : "notepad"))}>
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
        <div className="sheet-top">
          <button className="handle" aria-label="Close" onClick={closeSheets} />
          <nav className="parts" aria-label="Parts of the reading settings">
            {PARTS.map((name, i) => <button key={name} aria-current={i === page || undefined} onClick={() => turnTo(i)}>{name}</button>)}
          </nav>
        </div>
        <div className="pages" ref={pages} onScroll={(e) => { const t = e.currentTarget; setPage(Math.round(t.scrollLeft / Math.max(1, t.clientWidth))); }}>
          <div className="spage" ref={rows}>
            {part && <button className="back" onClick={() => show(null)}><Icon name="back" />{part === "font" ? "Typeface" : "Spacing and contrast"}</button>}
            {part === "font" && <FontChoice fonts={fonts} value={font} onPick={(id) => onSettings({ font: bothFonts(settings.font, id) })} />}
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
            {(props.viewport?.width ?? window.innerWidth) > WIDTH_FROM && <div className="srow">
              <span>Width</span>
              <div className="pair tri" role="group" aria-label="Column width">
                {WIDTH.map(([v, label]) => <button key={v} className="pill" aria-pressed={settings.width === v} onClick={() => (props.onLayouts ? setLayout({ textWidth: v }) : onSettings({ width: v }))}>{label}</button>)}
              </div>
            </div>}
            </>}
          </div>
          <div className="spage">
            <div className="modes" role="group" aria-label="Appearance">
              {MODES.map(([m, ic, label]) => (
                <button key={m} aria-pressed={settings.mode === m} onClick={() => onSettings({ mode: m })}><Icon name={ic} />{label}</button>
              ))}
            </div>
            <p className="hint">{MODE_HINTS.pocket[settings.mode] || ""}</p>
            <div className="srow">
              <span>Page colour</span>
              <ToneCards tones={VIEW_TONES.pocket[mode]} value={tone} label="Page colour" onPick={(id) => onSettings({ tones: bothTones(settings.tones, mode, id) })} />
            </div>
            <div className="srow">
              <span>Brightness</span>
              <div className="pair tri" role="group" aria-label="Brightness">
                <button className="pill" aria-label="Dimmer" onClick={() => onSettings({ dim: dimBy(1) })}>—</button>
                <span className="val">{Math.round(100 - (settings.dim || 0) * 100)}%</span>
                <button className="pill" aria-label="Brighter" onClick={() => onSettings({ dim: dimBy(-1) })}>+</button>
              </div>
            </div>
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
            <TurnChoice />
            <div className="srow"><span>Highlight colours</span></div>
            <HighlightPicker colors={settings.colors} onColors={(colors) => onSettings({ colors })} toast={toast} />
            <div className="srow"><span>Layout</span><button className="pill" onClick={() => { closeSheets(); setLayoutOpen(true); }}><Icon name="layout" />Layout…</button></div>
          </div>
        </div>
      </section>

      {panel.element}
      <LayoutSheet open={layoutOpen} size={screen} layouts={layouts} onLayouts={(next, label) => props.onLayouts?.(next, label)} onClose={() => setLayoutOpen(false)} toast={toast} />
      <Extras />
    </div>
    </ReaderProvider>
  );
}
