// Types for the reader engine (kit.js).
import type { Highlight, Settings } from "../lib/types";
import type { CommandArg, CommandId } from "../lib/commands";
import type { Place } from "../lib/search";

export interface Anchor {
  start: number;
  end: number;
  text: string;
  /** The words with their breaks, when the passage runs over a paragraph, line or cell. */
  words?: string;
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
  /** How far through, when it is known. */
  progress?: number;
  /** Marked as not started: open at the beginning, whatever the offset says. */
  restart?: boolean;
}

export interface NarrationState {
  playing: boolean;
  /** Something was started and not closed: playing, or paused. */
  active: boolean;
  /** Which of the paragraphs, headings, pictures… it is at. */
  index: number;
  /** The sentence being read, or the one it was paused at, as text offsets. */
  sentence: Place | null;
  /** One passage is being read, as help with it (“Read it slowly”): that isn't where the person has got to. */
  aside: boolean;
  minutesLeft: number;
  rate: number;
  /** "sim": there is no voice, the words are only marked. */
  mode: "speech" | "sim";
  /** Why there is no voice: this browser has none or it won't start, none for the language of the text, or only ones
   *  that send the text away (they speak once one was picked). "" when there is one. */
  silent: "" | "voice" | "language" | "online";
  /** When it stops by itself: in so many minutes, or at the end of the section. */
  stopsIn: number | "section" | null;
  /** Why it has just stopped by itself: everything was read, the passage was, or it was asked to stop by then. */
  ended: "text" | "passage" | "limit" | null;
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

/** A voice that isn't the browser's own: it is given a sentence at a time, and the two that come after it. */
export interface PaidVoice {
  prime(): void;
  say(text: string, rate: number, ahead: string[], on: { ended(): void; interrupted(): void; failed(why: string): void }): void;
  stop(): void;
  rate(rate: number): void;
}

export interface Narrator {
  /** Reads with this voice from now on (null: with the browser's). */
  setPaid(voice: PaidVoice | null): void;
  /** What is read, in order: paragraphs, headings, list items, pictures with words to them… (state().index is one of them). */
  readonly blocks: Element[];
  /** The one that holds a node, else the first one after it. */
  indexAt(node: Node): number;
  /** Goes on from the sentence it was paused at, or starts at the line being read. */
  play(): void;
  pause(): void;
  toggle(): void;
  stop(): void;
  /** One paragraph on or back. Back is first to the start of this one. */
  next(): void;
  prev(): void;
  /** One sentence on or back. */
  skip(by: 1 | -1): void;
  /** Starts at the sentence holding this place in the text. With `end`, it reads up to there and stops. */
  playAt(offset: number, end?: number): void;
  /** The word (or sentence) being read, as text offsets; null when nothing is. */
  at(): Place | null;
  /** The language of the text ("en"). */
  lang(): string;
  /** "" = the best voice for the text's language. One picked `byHand` for this text also reads it when it is made for another language. */
  setVoice(name: string, byHand?: boolean): void;
  /** The voices for the text's language, best first (or those for other languages). Those that aren't `local` send the
   *  text to the company that makes them. */
  voices(others?: boolean): { name: string; lang: string; local: boolean }[];
  setRate(rate: number): void;
  /** What is marked on the page meanwhile. */
  setMarks(marks: { word: boolean; sentence: boolean }): void;
  /** Stops by itself after some minutes of listening or before a place in the text (null: it doesn't). */
  stopAfter(when: { minutes: number } | { offset: number } | null): void;
  /** While it isn't reading: says the sentence it would start with, to try the voice and the speed. */
  sample(): void;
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
  /** A keyboard command the engine doesn't do itself. Return false when nothing took it. */
  onCommand?(id: CommandId, arg?: CommandArg): boolean | void;
  /** What to say on going back to `position`, instead of "Picked up where you left off". "" says nothing. */
  positionNote?: string;
  /** They said they stay where they are (the way back's "Stay here", or the voice asked to read from somewhere). */
  onStay?(): void;
  /** Is a place further on still being kept as theirs? The way back stays while it is. */
  placeHeld?(): boolean;
}

/** A button for a selected passage or an open highlight, from another part of the reader (api.setActions). */
export interface PassageAction {
  /** Also the keyboard command that runs it. One of the person's own questions has no key. */
  id: CommandId | `question:${string}`;
  label: string;
  icon: string;
  title?: string;
  /** In the second row, behind the ⋯ button. */
  more?: boolean;
  /** `highlight` is the saved highlight on exactly these words, if there is one. */
  run(anchor: Anchor, highlight: Highlight | null): void;
}

/** A part of the text under one heading. */
export interface Section {
  title: string;
  start: number;
  end: number;
  /** The heading (null for what comes before the first one). */
  el: HTMLElement | null;
}

/** What api.on can follow. */
export interface KitEvents {
  /** Scrolling (at most once a frame), and once on opening. */
  move: { pct: number; left: number };
  narration: NarrationState;
  /** The word being read aloud (null between sentences and when it stops). */
  word: Place | null;
  /** A highlight changed here. `by` says whether the person made the change, or took one back. */
  op: { type: HighlightOpType; highlight: Highlight; before: Highlight | null; by: "you" | "undo" | "redo" };
  /** The highlights on screen changed, from here or from another device. */
  list: Highlight[];
  /** The page has a new shape: redraw anything placed by position. */
  layout: undefined;
  /** How many places Back and Forward can go to. */
  trail: { back: number; forward: number; from?: number };
  /** The page is going to this place in the text (contents, search, a highlight, Back). */
  jump: number;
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
  toast(msg: string, warn?: boolean, action?: { label: string; run: () => void; stays?: boolean }): void;
  /** Follow along with the reader. Returns a function that stops it. */
  on<K extends keyof KitEvents>(name: K, fn: (data: KitEvents[K]) => void): () => void;
  /** Does a command (keyboard, gesture, button). False when nothing could take it. */
  run(id: CommandId, arg?: CommandArg): boolean;
  setActions(list: PassageAction[]): void;
  /** Takes back the last highlight change made here, and says what that did (null: nothing left). */
  undo(): HighlightOpType | null;
  redo(): HighlightOpType | null;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Puts a removed highlight back as it was. */
  putBack(h: Highlight): void;
  /** Remember this place before going somewhere else, so Back returns to it. */
  leave(): void;
  back(): boolean;
  forward(): boolean;
  canGoBack(): boolean;
  /** Goes to the very top, with the title. */
  toTop(behavior: ScrollBehavior): void;
  /** Goes to a place in the text and puts it just under the header (or `share` of the way down the window). */
  goTo(offset: number, opts?: { remember?: boolean; share?: number }): boolean;
  /** Where a saved spot is in the text now (its words are looked for when the text has changed). */
  findSpot(p: SavedSpot): number;
  sections(): Section[];
  /** Headings for a text that has none of its own (a made contents list). `el` of such a section is its first paragraph. */
  setSections(list: { title: string; start: number }[]): void;
  /** The text offset at a point of the window: -1 outside the article, and where something lies over it. */
  offsetAt(x: number, y: number): number;
  /** The same, whatever lies over the article: a sheet, a window, a card. */
  textAt(x: number, y: number): number;
  /** About where a place is on the page, without laying out parts of a long book that aren't on screen. */
  yOf(offset: number): number | null;
  /** Remembers the line being read; call what it returns after the page changed shape. */
  holdPlace(): () => void;
  /** The person's own reading speed (words a minute), for the minutes left. */
  setPace(wpm: number): void;
  add(anchor: Anchor, patch?: Partial<Highlight>): EngineHighlight;
  update(id: string, patch: Partial<Highlight>): EngineHighlight | undefined;
  remove(id: string): void;
  get(id: string): EngineHighlight | undefined;
  /** A highlight or word that can't be saved any more leaves the page, and Undo doesn't put it back. */
  forget(id: string): void;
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
  /** Highlights and notes as Markdown: all of them, or only these. */
  markdown(meta?: ArticleMeta, list?: Highlight[]): string;
  /** The spot being read now. */
  position(): SavedSpot;
  /** The place the page was opened at ("where you left off"), for as long as nobody has scrolled; else null. */
  openedAt(): number | null;
  /** A window has put the page at this sentence: saves it as the place. */
  placed(offset: number): void;
  /** The person has settled where they are now (after a jump): from here on that is saved as their place. */
  settled(): void;
  /** The person pressed "Stay here": as settled(), also where Tab took the page. */
  stay(): void;
  /** Is a place further on still being kept as theirs (see CreateOptions.placeHeld)? */
  placeHeld(): boolean;
  /** Set by the reader: how much longer the voice takes at a place (1 to 1⅓), when it is to slow down over hard passages. */
  slow?(offset: number): number;
  /** Set by the reader: what a guide or a window marks as being read, else null. */
  markedPlace?(): number | null;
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
export function tableData(table: HTMLTableElement): TableData;
export function barChart(d: TableData, size?: { width?: number; height?: number }): string;
export function readingBlocks(root: Element): Element[];
export function pieces(text: string, lang?: string): [number, number][];
