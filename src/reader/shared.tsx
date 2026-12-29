// Pieces both reading views share: icons, the engine hook, the colour picker and the props a view gets.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Doc, Highlight, Layouts, Position, ScreenLayout, ScreenSize, Settings } from "../lib/types";
import { defaultLayouts } from "./layouts";
import { create, ICONS, FILLED_ICONS, type KitApi, type CreateOptions, type HighlightOp, type MeaningAnswer, type MeaningAsk, type SavedSpot } from "./kit";

export function Icon({ name, className = "" }: { name: string; className?: string }) {
  const filled = FILLED_ICONS.has(name);
  return (
    <svg
      className={`i ${className}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={filled ? undefined : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: ICONS[name] || "" }}
    />
  );
}

/** What ReaderScreen hands to PocketView and StudioView. */
export interface ViewProps {
  doc: Doc;
  /** Sanitized article HTML. */
  html: string;
  highlights: Highlight[];
  position: Position | null;
  settings: Settings;
  onSettings(patch: Partial<Settings>): void;
  onHighlightsChange(list: Highlight[], op: HighlightOp): void;
  /** The words saved in this item, with their meanings. */
  words?: Highlight[];
  onWordsChange?(op: HighlightOp): void;
  /** Explains the selected words and saves them. Without it there's no Meaning button. */
  onMeaning?(s: MeaningAsk): Promise<MeaningAnswer>;
  onPosition(p: SavedSpot & { progress: number }): void;
  onDone(done: boolean): void;
  onGoal(goal: string): void;
  /** Where the Back/Library links go. */
  libraryHref?: string;
  /** The engine is ready (or gone: null), e.g. for its toast. */
  onReady?(api: KitApi | null): void;
  /** The screen size (after ~1 s of stable size) and the window size it was measured at. */
  size?: ScreenSize;
  viewport?: { width: number; height: number };
  /** Every size's layout (the current one is layouts[size]). */
  layouts?: Layouts;
  /** Save layouts made on purpose. With `undo`, a 10-second Undo is offered ("Reset this screen size"…). */
  onLayouts?(next: Layouts, undo?: string): void;
  /** Highlight ids quoted in notes ("In notes" marker). */
  quoted?: Set<string>;
  /** #/read/<id>?h=<id>: scroll to that highlight or saved word and flash it (n changes for each request). */
  jump?: { id: string; n: number } | null;
  /** That jump has run, so it isn't asked for again. `found` is false when its place isn't in the text. */
  onJumped?(n: number, found: boolean): void;
}

/** The layout for this view's screen size, with defaults when none were passed (tests). */
export function layoutOf(props: ViewProps): { size: ScreenSize; layout: ScreenLayout; layouts: Layouts } {
  const size = props.size ?? (window.innerWidth < 640 ? "phone" : window.innerWidth < 1024 ? "middle" : "wide");
  const layouts = props.layouts ?? props.settings.layouts ?? defaultLayouts();
  return { size, layout: layouts[size], layouts };
}

export const kindLabel = (doc: Doc) => (doc.kind === "book" ? "Book" : doc.kind === "pdf" ? "PDF" : doc.kind === "web-summary" ? "Summary" : "Article");
export const docDate = (doc: Doc) => {
  const p = doc.published && new Date(doc.published);
  const d = p && !isNaN(p.getTime()) ? p : new Date(doc.addedAt || Date.now());
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
};
/** The reading goal isn't in the shared Doc type yet (see the report): read it if it's there. */
export const docGoal = (doc: Doc) => String((doc as Doc & { goal?: unknown }).goal || "");

type Handlers = Omit<CreateOptions, "root" | "highlights" | "words" | "onWordsChange" | "onMeaning" | "position" | "settings" | "docId" | "article">;

/**
 * Creates the engine on the article element once its HTML is in, and destroys it on unmount (or when
 * the HTML changes). Handlers are read through a ref, so they can change on every render.
 * Highlight and settings updates after the start go in through setHighlights / setSettings.
 */
export function useEngine(rootRef: RefObject<HTMLElement | null>, props: ViewProps, handlers: Handlers): KitApi | null {
  const [api, setApi] = useState<KitApi | null>(null);
  const latest = useRef({ props, handlers });
  latest.current = { props, handlers };
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const { props: p } = latest.current;
    const call = <K extends keyof Handlers>(k: K) =>
      ((...args: unknown[]) => (latest.current.handlers[k] as ((...a: unknown[]) => void) | undefined)?.(...args)) as NonNullable<Handlers[K]>;
    const a = create({
      root,
      docId: p.doc.id,
      article: { title: p.doc.title, author: p.doc.author, source: p.doc.siteName || p.doc.url },
      highlights: p.highlights,
      position: p.position,
      settings: p.settings,
      onHighlightsChange: (list, op) => latest.current.props.onHighlightsChange(list, op),
      words: p.words,
      onWordsChange: (op) => latest.current.props.onWordsChange?.(op),
      // Its answer is waited for, so it can't go through call().
      onMeaning: p.onMeaning ? (s) => latest.current.props.onMeaning!(s) : undefined,
      onPosition: (pos) => latest.current.props.onPosition(pos),
      onChange: call("onChange"),
      onProgress: call("onProgress"),
      onNarration: call("onNarration"),
      onAsk: call("onAsk"),
      onSearch: call("onSearch"),
      onChart: call("onChart"),
      onToNotepad: latest.current.handlers.onToNotepad ? call("onToNotepad") : undefined,
      onSendToNote: latest.current.handlers.onSendToNote ? call("onSendToNote") : undefined,
      onEscape: call("onEscape"),
      onToggleFocus: latest.current.handlers.onToggleFocus ? call("onToggleFocus") : undefined,
      onLayout: call("onLayout"),
      line: latest.current.handlers.line,
    });
    setApi(a);
    return () => { a.destroy(); setApi(null); };
  }, [rootRef, props.html, props.doc.id]);
  useEffect(() => { latest.current.props.onReady?.(api); }, [api]);
  useEffect(() => { api?.setHighlights(props.highlights); }, [api, props.highlights]);
  useEffect(() => { api?.setWords(props.words ?? []); }, [api, props.words]);
  useEffect(() => { api?.setSettings(props.settings); }, [api, props.settings]);
  return api;
}

/** Search the web for a passage: a real search in a new tab (the canned results are gone). */
export function searchWeb(text: string) {
  const q = text.replace(/\s+/g, " ").trim().slice(0, 200);
  window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`, "_blank", "noopener");
}

/** Rounded progress for the UI: changes at most ~100 times through an article, not every frame. */
export function useProgress() {
  const [state, setState] = useState({ pct: 0, left: 0 });
  const set = (pct: number, left: number) =>
    setState((s) => (Math.round(s.pct * 100) === Math.round(pct * 100) && s.left === left ? s : { pct, left }));
  return [state, set] as const;
}
