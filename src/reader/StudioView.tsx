// Studio: the desktop reading view (prototypes/c-studio.html): rail, strip with listen controls,
// article header, reading goal, minimap, contents drawer and a research panel that docks from 1024px.
import { AlsoAtEnd } from "../ui/map/AlsoAtEnd";
import { SummaryBy } from "../ui/SummaryBy";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { inMinutes } from "../lib/reading";
import type { Highlight, Settings } from "../lib/types";
import { short, type NarrationState } from "./kit";
import { Icon, docGoal, kindLabel, layoutOf, searchWeb, useEngine, useProgress, type ViewProps } from "./shared";
import { usePanel } from "./panel";
import { ReaderProvider, useCommands, useReaderCore, useReaderValue, type Reader } from "./reader";
import { Extras, HelpButton } from "./extras";
import { ContentsDrawer } from "./nav/Contents";
import { shortcutsName } from "./nav/Shortcuts";
import { guessLang } from "./listen/language";
import { useBackButton } from "./backButton";
import { directed, lineDirection } from "./direction";
import { HighlightPicker, ToneCards } from "../ui/ColourChoices";
import { LayoutSheet } from "./LayoutSheet";
import { TurnChoice } from "./pages/TurnChoice";
import { ReaderMenu } from "./ReaderMenu";
import { setChoosing, besideName, useIsBeside } from "./beside/open";
import { editLayout } from "./layouts";
import { useFocusInside } from "./sheet";
import { usualComfort } from "./ways/aids";
import { FontChoice, Spacing, type Draw } from "./ways/Comfort";
import { MODE_HINTS, VIEW_FONTS, VIEW_TONES, SIZE_MAX, SIZE_MIN, clampSize, fontFor, resolveMode, themeFor, bothFonts, bothTones } from "./appearance";
import { StripPlayer } from "./listen/Player";
import { prefs } from "../ui/prefs";
import "./studio.css";
import "./guide/workspace.css";


const MODES: [Settings["mode"], string][] = [["light", "Light"], ["dark", "Dark"], ["eyesafe", "Eye safe"], ["auto", "Auto"]];
const LEADING: [Settings["leading"], string][] = [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]];
const WIDTH: [Settings["width"], string][] = [["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]];
const LOOKS: [Settings["look"], string][] = [["auto", "Auto"], ["pocket", "Pocket"], ["studio", "Studio"]];
/** The spacing controls in this look: a slider under its name, and choices as a bar. */
const DRAW: Draw = {
  slide: (name, words, input) => <div key={name} className="slide"><span>{name}</span><span>{words}</span>{input}</div>,
  pick: (name, value, options, onPick) => (
    <div key={name} className="grp">
      <h3 className="mono">{name}</h3>
      <div className="seg" role="group" aria-label={name}>{options.map(([v, label]) => <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>)}</div>
    </div>
  ),
};

interface MapState { secs: number[]; dots: { id: string; color: string; top: number; title: string }[] }

export function StudioView(props: ViewProps) {
  const { doc, html, settings, onSettings } = props;
  // An item saved without its language is told in the one its words look like, as the voice hears it.
  const lang = useMemo(() => doc.lang || guessLang(doc.text) || undefined, [doc.id, doc.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const libraryHref = props.libraryHref ?? "#/inbox";
  const htmlEl = document.documentElement;
  const rootRef = useRef<HTMLElement>(null);
  const shown = useMemo(() => directed(html), [html]);
  const goalRef = useRef<HTMLSpanElement>(null);
  const [list, setList] = useState<Highlight[]>(props.highlights);
  const [progress, setProgress] = useProgress();
  const [narr, setNarr] = useState<NarrationState | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { size: screen, layout, layouts } = layoutOf(props);
  const [setOpen, setSetOpen] = useState(false);
  const [map, setMap] = useState<MapState>({ secs: [], dots: [] });
  const now = useRef({ tocOpen, setOpen, menuOpen, layoutOpen });
  now.current = { tocOpen, setOpen, menuOpen, layoutOpen };

  const toast: Reader["toast"] = (m, warn, action) => apiRef.current?.toast(m, warn, action);
  const core = useReaderCore();
  const apiRef = useRef<ReturnType<typeof useEngine>>(null);
  const panelApi = useRef<ReturnType<typeof usePanel> | null>(null);
  // Focus mode hides the rail and strip; the Exit button, Esc and F bring them back.
  const setFocus = (on: boolean) => {
    // A panel sliding over the text would cover the Exit button, so focus closes it.
    const pn = panelApi.current;
    if (on && pn && pn.open && (pn.placement === "over" || pn.placement === "sheet")) pn.close();
    // The bar above the text goes: the line being read stays where it is.
    const back = apiRef.current?.holdPlace();
    htmlEl.dataset.focus = on ? "on" : "off";
    back?.();
    toast(on ? "Focus mode on" : "Focus mode off");
  };

  const drawMap = useCallback(() => {
    const a = apiRef.current, art = rootRef.current;
    if (!a || !art || !art.offsetHeight) return;
    const top = art.getBoundingClientRect().top + window.scrollY, h = art.offsetHeight;
    const pos = (y: number) => Math.max(0, Math.min(100, ((y - top) / h) * 100));
    setMap({
      secs: a.sections().flatMap((x) => { const y = x.el ? a.yOf(x.start) : null; return y == null ? [] : [pos(y)]; }),
      dots: a.highlights.flatMap((x) => { const y = x._pos ? a.yOf(x._pos[0]) : null; return y == null ? [] : [{ id: x.id, color: x.color, top: pos(y), title: short(x.text, 80) }]; }),
    });
  }, []);

  const api = useEngine(rootRef, props, {
    onChange: (l) => { setList(l); drawMap(); },
    onLayout: drawMap,
    onProgress: setProgress,
    onNarration: setNarr,
    onAsk: (s) => panelApi.current?.handlers.onAsk(s),
    onToNotepad: (h) => panelApi.current?.handlers.onToNotepad(h),
    onSendToNote: (h) => panelApi.current?.handlers.onSendToNote(h),
    onSearch: (s) => searchWeb(s.text),
    onChart: (data, table) => panelApi.current?.handlers.onChart(data, table),
    // Esc closes whatever is open first; with nothing open it leaves focus mode
    onEscape: () => {
      const { tocOpen: t, setOpen: s, menuOpen: m, layoutOpen: lo } = now.current;
      if (lo) { setLayoutOpen(false); return; }
      if (core.sheet) { core.setSheet(null); return; }
      const closed = panelApi.current?.escape() ?? false;
      const open = closed || t || s || m;
      setTocOpen(false); setSetOpen(false); setMenuOpen(false);
      if (!open && htmlEl.dataset.focus === "on") setFocus(false);
    },
    onToggleFocus: () => setFocus(htmlEl.dataset.focus !== "on"),
    onCommand: core.dispatch,
  });
  apiRef.current = api;
  const panel = usePanel({ props, api, apiRef, list, toast: (m) => toast(m), onLayoutSheet: () => setLayoutOpen(true) });
  panelApi.current = panel;
  useBackButton(!!(core.sheet || tocOpen || setOpen || menuOpen || layoutOpen || (panel.open && (panel.placement === "sheet" || panel.placement === "over"))));
  const tocDocked = layout.contents && screen === "wide" && (props.viewport?.width ?? window.innerWidth) >= 1280;

  const beside = useIsBeside();
  const [showGuide, setShowGuide] = useState(() => layout.preset !== "focus" && prefs.get("reader:guide-open") !== "0");
  const canDock = screen === "wide" && !beside && !tocDocked;
  const guideOpen = canDock && !panel.open && showGuide;
  const setGuide = (open: boolean) => {
    const back = window.scrollY > 40 ? api?.holdPlace() : undefined;
    if (open && panel.open) panel.close();
    prefs.set("reader:guide-open", open ? "1" : "0");
    setShowGuide(open);
    if (back) requestAnimationFrame(back);
  };

  // The map moves once the panel has slid; the contents pane and map follow the layout.
  useLayoutEffect(() => {
    const t = setTimeout(drawMap, 300);
    return () => clearTimeout(t);
  }, [panel.open, panel.placement, guideOpen, htmlEl, drawMap]);
  useLayoutEffect(() => {
    htmlEl.dataset.toc = tocDocked ? "docked" : "drawer";
    htmlEl.dataset.minimap = layout.minimap || screen !== "wide" ? "on" : "off";
  }, [tocDocked, layout.minimap, screen, htmlEl]);
  useEffect(() => () => { delete htmlEl.dataset.focus; delete htmlEl.dataset.toc; delete htmlEl.dataset.minimap; }, [htmlEl]);

  // A press anywhere else closes the contents drawer and the settings card.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || !t.closest) return;
      if (!t.closest(".toc, .r-toc")) setTocOpen(false);
      if (!t.closest(".rd-menu, .s-more")) setMenuOpen(false);
      if (!t.closest(".sheet, .r-aa, .s-aa")) setSetOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // The settings card takes the focus and gives it back; a sheet that opens takes its place.
  const card = useFocusInside(setOpen), looked = useRef(false);
  if (setOpen) looked.current = true;
  const sheetOver = core.sheet !== core.window;
  useEffect(() => { if (sheetOver) setSetOpen(false); }, [sheetOver]);

  const goal = docGoal(doc);
  useEffect(() => { const g = goalRef.current; if (g && document.activeElement !== g) g.textContent = goal; }, [goal]);

  const p = progress.pct;
  const mode = resolveMode(settings.mode);
  const tones = VIEW_TONES.studio[mode];
  const tone = themeFor(settings, "studio", mode);
  const font = fontFor(settings, "studio");
  const size = clampSize(settings.size);
  const kind = kindLabel(doc);
  const tags = [...new Set((doc.tags || []).slice(0, 2).filter(Boolean))];
  const toggleDone = () => { const v = !doc.done; props.onDone(v); toast(v ? "Marked as finished" : "Marked as not finished"); };
  const setLayout = (patch: Parameters<typeof editLayout>[1]) => props.onLayouts?.({ ...layouts, [screen]: editLayout(layout, patch) });
  const bar = (id: string) => layout.bar.includes(id);
  useCommands(core.handle, {
    text: () => { setTocOpen(false); setSetOpen((o) => !o); },
    panel: () => panel.toggle(),
    search: () => panel.search(),
    ask: () => panel.question(),
    note: () => panel.openPanel("notepad"),
    done: toggleDone,
  });
  const reader = useReaderValue(core, {
    doc, api, root: rootRef.current, list, settings, onSettings, visit: props.visit ?? null, setVisit: (v) => props.onVisit?.(v), start: props.start ?? null,
    narr, progress, panel, guide: canDock ? { open: guideOpen, setOpen: setGuide } : undefined, look: "studio", size: screen, toast,
  });

  return (
    <ReaderProvider value={reader}>
    <div className={`rd rd-studio${guideOpen ? " with-guide" : ""}`}>
      <nav className="rail" aria-label="Main">
        <a className="rbtn" href={libraryHref} title="Library" aria-label="Back to the library"><img className="studio-brand" src="/icons/margin-note.svg" alt="" /><Icon name="book" /><span className="rl">Library</span></a>
        <button className="rbtn r-toc" title="Contents" aria-label="Contents" aria-expanded={tocOpen || tocDocked} onClick={() => { reader.run("contents"); setSetOpen(false); }}>
          <Icon name="list" /><span className="rl">Contents</span>
        </button>
        <button className="rbtn r-ways" title="Ways to read (W)" aria-label="Ways to read" aria-expanded={core.sheet === "ways"} onClick={() => reader.run("ways")}>
          <Icon name="ways" /><span className="rl">Ways</span>
        </button>
        <HelpButton className="rbtn" label />
        <button className="rbtn" title="Focus mode (F)" aria-label="Focus mode" onClick={() => setFocus(htmlEl.dataset.focus !== "on")}>
          <Icon name="focus" /><span className="rl">Focus</span>
        </button>
        <button className="rbtn r-lay" title="Layout" aria-label="Layout" onClick={() => setLayoutOpen(true)}>
          <Icon name="layout" /><span className="rl">Layout</span>
        </button>
        <span className="grow" />
        <button className="rbtn r-aa" title="Type and reading settings" aria-label="Type and reading settings" aria-expanded={setOpen} onClick={() => { setSetOpen((o) => !o); setTocOpen(false); }}>
          <Icon name="type" /><span className="rl">Type</span>
        </button>
      </nav>

      <ContentsDrawer open={tocOpen} docked={tocDocked} onOpen={setTocOpen} />

      <div className="wrap">
        <header className="strip">
          <span className="crumbs mono"><a href={libraryHref}>Library</a> <span aria-hidden="true"> / </span> <b lang={lang}>{doc.title}</b></span>
          <span className="sp" />
          {(bar("listen") || narr?.active) && <StripPlayer />}
          {bar("progress") && <span className="pct mono">{Math.round(p * 100)}%</span>}
          {bar("ask") && <button className="chip mono" onClick={() => panel.question()}><Icon name="sparkles" /><span className="wd">Ask AI</span></button>}
          {bar("search") && <button className="chip mono" aria-label="Search" onClick={() => panel.search()}><Icon name="search" /></button>}
          {canDock && <button type="button" className={`chip mono studio-guide${guideOpen ? " on" : ""}`} aria-expanded={guideOpen}
            title="Reading guide" aria-label="Reading guide" onClick={() => guideOpen ? setGuide(false) : reader.run("learning")}>
            <Icon name="target" /><span className="wd">Guide</span>
          </button>}
          <button className={`chip mono${panel.open ? " on" : ""}`} aria-expanded={panel.open} title={"Side panel (\\)"} onClick={panel.toggle}>
            <Icon name="panel" /><span className="wd">{panel.open ? "Hide" : "Side panel"}</span>
          </button>
          <button className="chip phone-only s-aa" aria-label="Reading settings" onClick={() => setSetOpen((o) => !o)}>Aa</button>
          <div className="s-more">
            <button className="chip" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><Icon name="more" /></button>
            {menuOpen && (
              <ReaderMenu
                doc={doc}
                articleText={() => api?.text() || doc.text || ""}
                toast={toast}
                onClose={() => setMenuOpen(false)}
                // Contents, ways to read, focus and layout are in the rail; it has no room for the layout on phones.
                groups={[
                  [
                    reader.can("pages") && { label: "Original pages", icon: "external", run: () => reader.run("pages") },
                    reader.can("scan") && { label: "Read the pages", icon: "type", run: () => reader.run("scan") },
                    !bar("search") && { label: "Search", icon: "search", run: () => panel.search() },
                    !bar("listen") && !narr?.active && { label: "Listen", icon: "headphones", run: () => reader.run("listen") },
                    { label: "Notes and highlights", icon: "notepad", run: () => panel.openPanel("notepad") },
                    !bar("ask") && { label: "Ask AI", icon: "sparkles", run: () => panel.question() },
                  ],
                  [
                    { label: `${besideName()}…`, icon: "panel", run: () => setChoosing(true) },
                    reader.can("session") && { label: "Short session", icon: "clock", run: () => reader.run("session") },
                    reader.can("digest") && { label: "Main points", icon: "points", run: () => reader.run("digest") },
                    reader.can("check") && { label: "Quick check", icon: "cards", run: () => reader.run("check") },
                    { label: doc.done ? "Mark as not finished" : "Mark as finished", icon: "check", run: toggleDone },
                  ],
                  [
                    screen === "phone" && { label: "Layout…", icon: "layout", run: () => setLayoutOpen(true) },
                    { ...shortcutsName(), run: () => reader.run("shortcuts") },
                  ],
                ]}
              />
            )}
          </div>
          {bar("progress") && <div className="studio-progress" aria-hidden="true"><span style={{ width: `${p * 100}%` }} /></div>}
        </header>

        <main>
          <section className="head">
            <div>
              <p className="kick mono">{[kind, doc.genre === "General" ? "" : doc.genre, doc.author, api?.totalMinutes && inMinutes(api.totalMinutes)].filter(Boolean).join("  ·  ")}</p>
              <h1 lang={lang} dir={lineDirection(doc.title, shown.dir)}>{doc.title}</h1>
              {doc.summary && !doc.text?.trimStart().startsWith(doc.summary.trim()) && <p className="dek" lang={lang} dir="auto">{doc.summary}</p>}
              <SummaryBy doc={doc} />
              {doc.previewOnly && <p className="preview-note">Only the start of this article was available: the site keeps the rest for subscribers.</p>}
            </div>
          </section>

          {!canDock && <button type="button" className="lg-open" onClick={() => reader.run("learning")}><Icon name="target" />Reading guide</button>}
          <details className="goalcard">
            <summary>
              <Icon name={guideOpen ? "settings" : "target"} />
              <span>{guideOpen ? "Reading tools" : goal || "Reading goal and tools"}</span><Icon name="down" />
              {!!tags.length && <span className="tags">{tags.map((t) => <span key={t} className="tag mono">{t}</span>)}</span>}
            </summary>
            <span
              className="goaltext"
              ref={goalRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-label="Reading goal"
              spellCheck={false}
              data-placeholder="What do you want to get from this? Click to write it."
              onBlur={(e) => { const g = (e.currentTarget.textContent || "").trim(); if (g !== goal) { props.onGoal(g); toast("Goal saved"); } }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            />
            <div className="row">
              <div className="meter"><span style={{ width: `${(p * 100).toFixed(1)}%` }} /></div>
              <span className="pct2 mono">{p > 0.98 ? "Finished" : `${inMinutes(p === 0 && !progress.left ? (api?.totalMinutes ?? 1) : progress.left)} left`}</span>
            </div>
            <div className="acts">
              <button className="chip mono" disabled={!goal} title={goal ? "" : "Write a goal first"} onClick={() => panel.ask(`Am I on track for my goal: ${goal}`, "goal")}><Icon name="sparkles" />Am I on track?</button>
              <button className="chip mono" onClick={() => panel.ask(goal ? `List the key points of this article for my goal: ${goal}` : "List the key points of this article.", "goal")}><Icon name="list" />Key points</button>
              <button className="chip mono" onClick={toggleDone}><Icon name="check" />{doc.done ? "Finished" : "Mark as finished"}</button>
            </div>
          </details>

          <article className="article-body" lang={lang} dir={shown.dir} ref={rootRef} dangerouslySetInnerHTML={{ __html: shown.html }} />

          {/* With no words there is no end to reach. */}
          {api?.totalWords !== 0 && (
          <section className="end">
            <p>You reached the end.{goal ? " Did it answer your question?" : ""}</p>
            <div className="acts">
              <button className="chip mono" onClick={toggleDone}><Icon name="check" />{doc.done ? "Finished" : "Mark as finished"}</button>
              {goal && <button className="chip mono" onClick={() => panel.ask(`Did this article answer my goal: ${goal}? What did it say, and what is still open?`, "goal")}><Icon name="sparkles" />Check my goal</button>}
              <button className="chip mono" onClick={() => reader.run("report")}><Icon name="points" />Learning report</button>
              <button className="chip mono" onClick={() => panel.openPanel("notepad")}><Icon name="note" />Notepad</button>
              <a className="chip mono" href={libraryHref}><Icon name="book" />Back to library</a>
            </div>
            <AlsoAtEnd docId={doc.id} />
          </section>
          )}
        </main>
      </div>

      <div className="minimap" role="group" aria-label="Highlights map">
        {map.secs.map((top, i) => <span key={`s${i}`} className="sec" style={{ top: `${top}%` }} />)}
        {map.dots.map((d) => (
          <button key={d.id} className="dot" style={{ top: `${d.top}%`, "--hl": `var(--sw-${d.color})` } as React.CSSProperties} title={d.title} aria-label="Go to highlight" onClick={() => api?.scrollTo(d.id)} />
        ))}
        <span className="you" style={{ top: `${p * 100}%` }} />
      </div>

      {panel.element}
      <button className="focus-exit" type="button" aria-label="Exit focus mode" onClick={() => setFocus(false)}><Icon name="x" />Exit focus</button>
      <button className="focus-notes" type="button" aria-label="Open notes (leaves focus mode)" onClick={() => { setFocus(false); panel.openPanel("notepad"); }}><Icon name="note" /></button>
      <LayoutSheet open={layoutOpen} size={screen} layouts={layouts} onLayouts={(next, label) => props.onLayouts?.(next, label)} onClose={() => setLayoutOpen(false)} toast={toast} />

      <div
        ref={card} className={`sheet${setOpen ? " is-open" : ""}`} role="dialog" aria-label="Reading settings" inert={!setOpen} tabIndex={-1}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setSetOpen(false); } }}
      >
        <div className="grp">
          <h3 className="mono">Appearance</h3>
          <div className="seg">{MODES.map(([m, label]) => <button key={m} aria-pressed={settings.mode === m} onClick={() => onSettings({ mode: m })}>{label}</button>)}</div>
          <p className="hint">{MODE_HINTS.studio[settings.mode] || ""}</p>
        </div>
        {tones.length > 1 && (
          <div className="grp">
            <h3 className="mono">Page colour</h3>
            <ToneCards tones={tones} value={tone} label="Page colour" onPick={(id) => onSettings({ tones: bothTones(settings.tones, mode, id) })} />
          </div>
        )}
        <div className="grp">
          <h3 className="mono">Typeface</h3>
          {/* Each name needs its own font file, so they wait until someone looks. */}
          {looked.current && <FontChoice fonts={VIEW_FONTS.studio} value={font} onPick={(id) => onSettings({ font: bothFonts(settings.font, id) })} />}
        </div>
        <div className="grp">
          <h3 className="mono">Size</h3>
          <div className="stepper">
            <button aria-label="Smaller" onClick={() => onSettings({ size: Math.max(SIZE_MIN, size - 1) })}>−</button>
            <span className="mono">{size} px</span>
            <button aria-label="Larger" onClick={() => onSettings({ size: Math.min(SIZE_MAX, size + 1) })}>+</button>
          </div>
        </div>
        <div className="grp">
          <h3 className="mono">Line spacing</h3>
          <div className="seg">{LEADING.map(([v, label]) => <button key={v} aria-pressed={settings.leading === v} onClick={() => onSettings({ leading: v })}>{label}</button>)}</div>
          <details>
            <summary>Spacing and contrast{!usualComfort(settings.comfort) && <small>changed</small>}</summary>
            <Spacing comfort={settings.comfort} forNow={!!props.visit?.patch.comfort} onChange={(comfort) => onSettings({ comfort })} draw={DRAW} />
          </details>
        </div>
        <div className="grp">
          <h3 className="mono">Width</h3>
          <div className="seg">{WIDTH.map(([v, label]) => <button key={v} aria-pressed={settings.width === v} onClick={() => (props.onLayouts ? setLayout({ textWidth: v }) : onSettings({ width: v }))}>{label}</button>)}</div>
          <p className="hint">For {screen === "wide" ? "wide" : screen === "middle" ? "middle-sized" : "phone"} screens.</p>
        </div>
        <TurnChoice />
        <div className="switchrow"><span>Justify text</span><button className="switch" aria-pressed={!!settings.justify} aria-label="Justify text" onClick={() => onSettings({ justify: !settings.justify })} /></div>
        <div className="grp" style={{ margin: "18px 0 0" }}>
          <h3 className="mono">Look</h3>
          <div className="seg">{LOOKS.map(([v, label]) => {
            const cur = screen !== "phone" && layout.look !== "auto" ? layout.look : settings.look || "auto";
            return <button key={v} aria-pressed={cur === v} onClick={() => (screen !== "phone" && props.onLayouts ? setLayout({ look: v }) : onSettings({ look: v }))}>{label}</button>;
          })}</div>
          <button className="chip mono" style={{ marginTop: 10 }} onClick={() => { setSetOpen(false); setLayoutOpen(true); }}><Icon name="layout" />Layout…</button>
        </div>
        <div className="grp" style={{ margin: "18px 0 0" }}><h3 className="mono">Highlight colours</h3><HighlightPicker colors={settings.colors} onColors={(colors) => onSettings({ colors })} toast={toast} /></div>
      </div>
      <Extras />
    </div>
    </ReaderProvider>
  );
}
