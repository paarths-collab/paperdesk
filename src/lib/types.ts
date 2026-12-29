// Shared data shapes. Every module codes against these; change them only together.

export type DocKind = "article" | "pdf" | "book" | "web-summary";

/** A saved item: an article, a PDF turned into text, or an AI web summary. */
export interface Doc {
  id: string;
  kind: DocKind;
  title: string;
  author: string;
  siteName: string;
  /** The page's final address ("" for pasted text and PDFs). */
  url: string;
  /** Duplicate check key: a normalized URL ("url:…"), "pdf:<name>:<size>", or "" when there is none. */
  sourceKey: string;
  /** Sanitized article HTML (DOMPurify). Sanitized again on every render. */
  html: string;
  /** Plain text of the article, for search, AI and read-aloud. */
  text: string;
  words: number;
  leadImage: string;
  published: string;
  summary: string;
  genre: string;
  tags: string[];
  /** Fields the person chose themselves; automatic sorting never overwrites these. */
  userSet: { genre?: boolean; tags?: boolean; title?: boolean };
  /** True only when we really got a teaser (paywall), not the whole article. */
  previewOnly: boolean;
  /** The folder it's filed in ("" = not in a folder). An item is in at most one folder. */
  folderId: string;
  /** The person's reading goal for this item ("Reading for …"), optional. */
  goal?: string;
  /** Which extractor produced the text, e.g. "defuddle@0.19.6", "readability@0.6.0", "paste", "pdf". */
  extractor: string;
  addedAt: number;
  openedAt: number;
  progress: number; // 0..1
  done: boolean;
  updatedAt: number;
  deleted: boolean;
}

/** A folder ("project") in the library. Folders nest: parentId is "" at the top level. */
export interface Folder {
  id: string;
  name: string;
  parentId: string;
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** Same shape the reader engine (src/reader/kit.js) creates: text offsets plus context. */
/** A standalone note (the Notes tab). The document is the editor's JSON; text is its plain text, for search. */
export interface Note {
  id: string;
  /** Taken from the first line of the note. */
  title: string;
  /** The Tiptap document as JSON. */
  doc: unknown;
  text: string;
  pinned: boolean;
  /** The article this is the notepad of ("" = a standalone note). One notepad per article. */
  docId: string;
  tags: string[];
  /** Ids of the highlights quoted in this note (quote cards), for the "In notes" marker. */
  quotes: string[];
  created: number;
  updatedAt: number;
  deleted: boolean;
}

export interface Highlight {
  id: string;
  docId: string;
  color: string;
  note: string;
  start: number;
  end: number;
  text: string;
  prefix: string;
  suffix: string;
  section?: string;
  /** Set only on a saved word: what it means here, and the sentence it was read in. `note` stays the person's own writing. */
  lookup?: { meaning: string; sentence: string };
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** Where the person stopped, as a character offset into the article text (same idea as the prototype's :anchor). */
export interface Position {
  docId: string;
  offset: number;
  snippet: string; // the next ~40 characters, to find the spot again
  updatedAt: number;
}

export type Mode = "light" | "dark" | "eyesafe" | "auto";

/** One appearance profile per person (synced). Per-view page colours live in `tones`. */
export interface Settings {
  mode: Mode;
  size: number;
  leading: "tight" | "normal" | "loose";
  width: "narrow" | "normal" | "wide";
  justify: boolean;
  /** Which reading look to use: by screen width, or always one. */
  look: "auto" | "pocket" | "studio";
  tones: {
    pocket: { light: string; dark: string; eyesafe: string };
    studio: { light: string; dark: string; eyesafe: string };
    app: { light: string; dark: string; eyesafe: string };
  };
  font: { pocket: string; studio: string };
  dim: number;
  /** The highlight colours shown in the toolbar (5 of 10). */
  colors: string[];
  /** AI: on/off, which engine and model, thinking effort (Advanced), and the country web search assumes. */
  ai: AiSettings;
  /** The reader's layout for each screen size (phone < 640px, middle 640–1023px, wide ≥ 1024px). getSettings always fills it. */
  layouts?: Layouts;
  updatedAt: number;
}

export type ScreenSize = "phone" | "middle" | "wide";
/** The side panel's tabs (a Charts tab is added by itself once a table is charted). */
export type PanelTabId = "notepad" | "highlights" | "ask" | "search";
/** One screen size's reader layout. Only changes made on purpose are saved; whether the panel is open now stays on each device. */
export interface ScreenLayout {
  /** The preset last chosen, or "custom" once something was changed by hand. */
  preset: "default" | "focus" | "research" | "notes" | "custom";
  /** Pocket or Studio for this size ("auto": the reading settings decide). Phones always use Pocket. */
  look: "auto" | "pocket" | "studio";
  /** Where the panel sits: phone "sheet"; middle "below" | "over"; wide "right" | "left" | "over". */
  panel: "sheet" | "below" | "over" | "right" | "left";
  /** Beside the text: share of the window width (0.2–0.45, never under 280px). */
  side: number;
  /** Below the text: share of the window height (0.25–0.7, never under 220px). */
  below: number;
  /** Phones: the sheet opens at half or full height. */
  sheet: "half" | "full";
  /** When an article opens: panel closed, open, or as it was left on this device. */
  onOpen: "closed" | "open" | "last";
  /** Text width for this size ("" = the reading settings' width). */
  textWidth: "" | "narrow" | "normal" | "wide";
  /** Panel tabs shown, in order; the first opens first. */
  tabs: PanelTabId[];
  /** Bar buttons shown, in order (phone: up to 4 of listen/ask/notes/aa/search; wider: listen/progress/ask/search). */
  bar: string[];
  /** Bars hide while scrolling down. */
  hideBars: boolean;
  /** Wide (1280px and up): contents pane docked beside the text. */
  contents: boolean;
  /** Wide: the highlights map beside the text. */
  minimap: boolean;
}
export type Layouts = Record<ScreenSize, ScreenLayout>;

/** Where an AI request runs: Paperdesk's server with the OpenAI key, or the owner's Mac helper (Codex / Claude Code). */
export type AiEngine = "openai" | "codex" | "claude";
/** Quick and Deeper use the model preferences stored on the server. */
export type AiModel = "quick" | "deeper";
export type AiEffort = "auto" | "none" | "low" | "medium" | "high";

export interface AiSettings {
  enabled: boolean;
  engine: AiEngine;
  model: AiModel;
  effort: AiEffort;
  /** ISO 3166 two-letter country for web search ("" = not set). */
  country: string;
}

/** What extraction returns before it becomes a Doc. */
export interface ExtractResult {
  title: string;
  author: string;
  siteName: string;
  published: string;
  url: string;
  html: string; // sanitized
  text: string;
  words: number;
  leadImage: string;
  previewOnly: boolean;
  extractor: string;
  /** Plain-English warnings to show, e.g. "Some images couldn't be kept." */
  notes: string[];
}

/** Errors with a machine-readable code, so the UI can say the right thing. */
export type ReaderErrorCode =
  | "blocked" // the site refused (401/402/403/405/429, bot check)
  | "robots" // the site's robots.txt says no
  | "not-public" // private or local address
  | "not-html" // PDF or other file type
  | "too-big"
  | "timeout"
  | "network"
  | "no-article" // downloaded but no article found
  | "no-server" // the /api server isn't reachable
  | "quota" // device storage full
  | "unauthorized" // not signed in, or the session expired
  | "bad-url";

export class ReaderError extends Error {
  code: ReaderErrorCode;
  constructor(code: ReaderErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
