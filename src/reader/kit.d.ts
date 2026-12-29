// Types for the reader engine (kit.js).
import type { Highlight, Settings } from "../lib/types";

export interface Anchor {
  start: number;
  end: number;
  text: string;
  prefix: string;
  suffix: string;
  section?: string;
}

export type HighlightOpType = "add" | "update" | "remove";
/** One change made in this tab. For "remove", `highlight` is the removed one with deleted: true. */
export interface HighlightOp {
  type: HighlightOpType;
  highlight: Highlight;
}

export interface SavedSpot {
  offset: number;
  snippet: string;
}

export interface NarrationState {
  playing: boolean;
  active: boolean;
  index: number;
  total: number;
  minutesLeft: number;
  rate: number;
  mode: "speech" | "sim";
}

export interface TableData {
  title: string;
  labels: string[];
  series: { name: string; values: number[] }[];
}

export interface ArticleMeta {
  title?: string;
  author?: string;
  source?: string;
  goal?: string;
}

export interface Narrator {
  blocks: Element[];
  play(): void;
  pause(): void;
  toggle(): void;
  stop(): void;
  next(): void;
  prev(): void;
  playFrom(index: number): void;
  setRate(rate: number): void;
  cycleRate(): void;
  indexAt(node: Node): number;
  state(): NarrationState;
  destroy(): void;
}

/** The selected words to explain, with where they were read. `sentence` and `paragraph` have single spaces only. */
export interface MeaningAsk {
  /** Without quotes, brackets or punctuation at the ends. */
  anchor: Anchor;
  sentence: string;
  paragraph: string;
}
/** `word` is the saved word, or null when the meaning came back but couldn't be saved. `retry`: trying again may help. */
export type MeaningAnswer =
  | { ok: true; meaning: string; word: Highlight | null }
  | { ok: false; code: string; message: string; retry: boolean };

export interface CreateOptions {
  /** The element holding the article's HTML. */
  root: HTMLElement;
  /** Stamped on every new highlight. */
  docId?: string;
  article?: ArticleMeta;
  /** The saved highlights (deleted ones are ignored). */
  highlights?: Highlight[];
  /** The saved words (highlights with a `lookup`): underlined, and kept out of `highlights`. */
  words?: Highlight[];
  /** A word removed on its card, or put back with Undo: to be saved. */
  onWordsChange?(op: HighlightOp): void;
  /** A change made here, to be saved (repo.putHighlight / removeHighlight). */
  onHighlightsChange?(list: Highlight[], op: HighlightOp): void;
  /** Any change to the list on screen (made here or arriving through setHighlights), in reading order. */
  onChange?(list: Highlight[]): void;
  /** Where to go back to once the page is ready. */
  position?: SavedSpot | null;
  /** The reader stopped scrolling (300 ms), or is leaving: save the spot and progress. */
  onPosition?(p: SavedSpot & { progress: number }): void;
  /** Only `colors` is read; appearance itself is applied by appearance.ts. */
  settings?: Partial<Settings>;
  onProgress?(pct: number, minutesLeft: number): void;
  onNarration?(s: NarrationState): void;
  onAsk?(s: { text: string; section?: string; anchor: Anchor | Highlight }): void;
  /** "Meaning" on the toolbar: explains the words and saves them. Without it the button is hidden. */
  onMeaning?(s: MeaningAsk): Promise<MeaningAnswer>;
  onSearch?(s: { text: string; anchor: Anchor }): void;
  /** "To notepad" (toolbar or highlight popover): the passage is a saved highlight by now. Without it the button is hidden. */
  onToNotepad?(h: Highlight): void;
  /** "Send to note…": pick another note for the highlight. Without it the button is hidden. */
  onSendToNote?(h: Highlight): void;
  onChart?(data: TableData, table: HTMLTableElement): void;
  onEscape?(): void;
  /** The F key. Without it, the engine toggles <html data-focus>. */
  onToggleFocus?(): void;
  /** Layout may have moved (resize, settings): redraw anything placed by position. */
  onLayout?(): void;
  /** The sticky header's height: the line whose text is saved as the position (default 72). */
  line?: number;
}

export interface EngineHighlight extends Highlight {
  /** Where the passage was found in the current text (internal). */
  _pos?: [number, number] | null;
}

export interface KitApi {
  root: HTMLElement;
  /** In reading order. */
  highlights: EngineHighlight[];
  words: EngineHighlight[];
  progress: number;
  totalWords: number;
  totalMinutes: number;
  narrator: Narrator;
  icon(name: string, cls?: string): string;
  toast(msg: string, warn?: boolean, action?: { label: string; run: () => void }): void;
  add(anchor: Anchor, patch?: Partial<Highlight>): EngineHighlight;
  update(id: string, patch: Partial<Highlight>): EngineHighlight | undefined;
  remove(id: string): void;
  get(id: string): EngineHighlight | undefined;
  setHighlights(list: Highlight[]): void;
  setWords(list: Highlight[]): void;
  setSettings(s: Partial<Settings>): void;
  colors(): string[];
  refresh(): void;
  paint(): void;
  text(): string;
  offsetOf(node: Node, offset: number): number;
  rangeAt(start: number, end: number): Range | null;
  rangeOf(h: Highlight): Range | null;
  anchorFrom(range: Range): Anchor | null;
  sectionAt(offset: number): string;
  rectOf(id: string): { top: number; left: number; bottom: number; height: number } | null;
  flash(h: Highlight): void;
  /** Scroll to a highlight or a saved word and flash it. False if its place can't be found. */
  scrollTo(id: string): boolean;
  /** Highlights quoted in a note get the "In notes" marker. */
  setMarked(ids: Iterable<string>): void;
  isMarked(id: string): boolean;
  /** Scroll to a passage by text offsets and flash it. False if it isn't there. */
  revealRange(start: number, end: number): boolean;
  /** Draw search matches ([start, end] pairs), the current one stronger. An empty list clears them. */
  setFinds(list: [number, number][], current?: number): void;
  openHighlight(id: string): void;
  openNote(anchor: Anchor, rect?: { top: number; bottom: number; left: number; width: number }): void;
  closePopover(): void;
  hideToolbar(): void;
  markdown(meta?: ArticleMeta): string;
  /** The spot being read now. */
  position(): SavedSpot;
  /** Page y of a saved spot, or null. */
  positionY(p: SavedSpot | null): number | null;
  /** Scroll back to a saved spot (not when it's near the start). True if it scrolled. */
  restore(p: SavedSpot | null | undefined): boolean;
  /** Save the current spot now (calls onPosition). */
  savePosition(): void;
  destroy(): void;
  isDestroyed(): boolean;
}

export function create(opts: CreateOptions): KitApi;

export const ICONS: Record<string, string>;
export const FILLED_ICONS: Set<string>;
export function icon(name: string, cls?: string): string;
export function esc(s: unknown): string;
export function short(s: string, n: number): string;
export function countWords(s: string): number;
export function colorName(id: string): string;
export const PALETTE_CSS: string;
export function tableData(table: HTMLTableElement): TableData;
export function barChart(d: TableData, size?: { width?: number; height?: number }): string;
export function readingBlocks(root: Element): Element[];
export function pieces(text: string, lang?: string): [number, number][];
