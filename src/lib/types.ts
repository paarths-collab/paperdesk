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
  /** Duplicate check key: a normalized URL ("url:…"), "pdf:<name>:<size>", "file:<SHA-256>" for other files, or "" when there is none. */
  sourceKey: string;
  /** Sanitized article HTML (DOMPurify). Sanitized again on every render. */
  html: string;
  /** Plain text of the article, for search, AI and read-aloud. */
  text: string;
  words: number;
  leadImage: string;
  published: string;
  summary: string;
  /** The summary as the AI wrote it. While `summary` still says the same, it is shown as the AI's (see SummaryBy). */
  aiSummary?: string;
  genre: string;
  tags: string[];
  /** Fields the person chose themselves; automatic sorting never overwrites these. */
  userSet: { genre?: boolean; tags?: boolean; title?: boolean; author?: boolean; summary?: boolean; published?: boolean; leadImage?: boolean };
  /** True only when we really got a teaser (paywall), not the whole article. */
  previewOnly: boolean;
  /** The folder it's filed in ("" = not in a folder). An item is in at most one folder. */
  folderId: string;
  /** The person's reading goal for this item ("Reading for …"), optional. */
  goal?: string;
  /** Which extractor produced the text, e.g. "defuddle@0.19.6", "readability@0.6.0", "paste", "pdf", "epub", "kindle". */
  extractor: string;
  /** The language of the text as a BCP 47 tag ("en", "hi"), when the file says. Read-aloud picks its voice by it. */
  lang?: string;
  /** Kept away from the AI by the person: nothing of it is ever sent (src/lib/aiContext.ts). Written as true or
   *  false, so that sync can tell "switched off" from a row of a version that doesn't know it. */
  noAi?: boolean;
  /** Set on rows from listDocs whose long text is kept apart: `html` is empty and `text` is only the start
   *  (src/lib/content.ts). getDoc always gives the whole item, without this. */
  apart?: true;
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
  /** The words with a break where a paragraph, line or cell ends, when the passage runs over one (lib/highlightWords.ts). */
  words?: string;
  /** The `text` that `words` were made from, where they write a formula out and so no longer have its letters. */
  wordsFor?: string;
  prefix: string;
  suffix: string;
  section?: string;
  tags?: string[];
  /** Set only on a saved word: what it means here, and the sentence it was read in. `note` stays the person's own writing. */
  lookup?: { meaning: string; sentence: string };
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** What happens to a passage after it is highlighted (src/lib/meanings.ts). */
export type MeaningId = "important" | "new" | "confusing" | "action" | "idea" | "word";
/** What one highlight colour stands for: its name ("" = the usual one) and what follows ("none" = just the colour). */
export interface HighlightMeaning { label: string; does: MeaningId | "none" }

/** How well a card was remembered. */
export type Grade = "again" | "hard" | "good" | "easy";

/** Something to recall later: a question and its answer, a sentence with a gap, a new word, or a quiz question. */
export interface Card {
  id: string;
  kind: "basic" | "cloze" | "word" | "quiz";
  /** The item it came from ("" = typed by hand). */
  docId: string;
  /** The highlight it was made from ("" = none). */
  highlightId: string;
  /** The question. In a cloze card the hidden words are written {{like this}} and `back` repeats them. */
  front: string;
  back: string;
  /** The sentence around it, shown with the answer. */
  context: string;
  /** Who wrote it: the person, the AI (always labelled), or a rule of ours. */
  source: "me" | "ai" | "auto";
  /** Place in the schedule (index into REVIEW_DAYS in src/lib/recall.ts); -1 = not recalled yet. */
  step: number;
  /** When to ask next. */
  due: number;
  /** When it was last asked (0 = never). */
  last: number;
  reviews: number;
  /** Answers graded hard, good or easy. */
  right: number;
  /** Times it was forgotten after being remembered. */
  lapses: number;
  /** Paused: kept, but never asked. */
  suspended: boolean;
  /** The latest answers (up to 20), oldest first. */
  history: { at: number; grade: Grade }[];
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** An action taken from reading ("Actionable" highlights), or typed by hand. */
export interface Task {
  id: string;
  docId: string;
  highlightId: string;
  text: string;
  done: boolean;
  /** When it was ticked (0 = not done). */
  doneAt: number;
  /** When it should be done (0 = no date). */
  due: number;
  /** A habit: how often it comes back ("" = a single action). */
  repeat: "" | "daily" | "weekdays" | "weekly";
  /** The time of day to be reminded, as "18:30" ("" = no reminder). */
  remind: string;
  /** When a habit was ticked (the latest 120 times). */
  log: number[];
  /** A habit that is resting: it isn't asked for until it is taken up again. (An ended habit is `done`.) */
  paused?: boolean;
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** One sitting: reading, listening or recalling. Only time spent actively counts. */
export interface Session {
  id: string;
  kind: "read" | "listen" | "recall";
  docId: string;
  start: number;
  /** The last moment anything happened. */
  end: number;
  /** Active milliseconds (pauses, hidden tabs and idle time are left out). */
  ms: number;
  words: number;
  /** Text offsets where the sitting began and ended. */
  from: number;
  to: number;
  /** Reading modes that were on, e.g. ["sentence","spotlight"]. */
  modes: string[];
  /** The answer to "How are you feeling?" ("" = not asked). */
  mood: string;
  /** Minutes chosen for a short session (0 = open-ended). */
  goalMinutes: number;
  /** Recall questions asked and answered right during it. */
  asked: number;
  right: number;
  /** "How well did you follow that?" 1 (lost) to 5 (all of it); 0 = not answered. */
  understood: number;
  updatedAt: number;
  deleted: boolean;
}

/** A marked place in an item. */
export interface Bookmark {
  id: string;
  docId: string;
  offset: number;
  /** The words at the place, to find it again and to show in lists. */
  snippet: string;
  section: string;
  note: string;
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** A followed source on the Discover screen: a news feed or a book catalogue. */
export interface Feed {
  id: string;
  kind: "rss" | "opds";
  url: string;
  title: string;
  siteUrl: string;
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** Where a reading preset starts: the page, one sentence at a time, speed reading, read-aloud, or recall questions. */
export type StartView = "page" | "sentence" | "speed" | "listen" | "recall";

/** A combination of reading modes, picked with one tap (the built-in ones are in src/lib/presets.ts). */
export interface Preset {
  id: string;
  name: string;
  /** When to use it, in a few words. */
  note: string;
  start: StartView;
  modes: ReadingModes;
  /** Spacing and contrast, or null to leave them as they are. */
  comfort: Comfort | null;
  /** Length of the sitting in minutes (0 = open-ended). */
  minutes: number;
  /** Ask a short question after each section. */
  questions: boolean;
  /** The side panel tab to open ("" = none). */
  panel: "" | "notepad" | "highlights" | "ask";
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** Something worked out about an item and worth keeping, so it is not asked (or paid) for twice: a chapter
 *  digest, a character list, a translation, a drawing… `data` has a shape of its own for each kind. */
export interface Kept {
  /** keptId(docId, kind, key) in src/lib/study.ts, so two devices that work out the same thing share one row. */
  id: string;
  /** "" = about the whole library. */
  docId: string;
  kind: string;
  /** Which part of the item ("" = all of it), e.g. a section's offset. */
  key: string;
  data: unknown;
  /** Who wrote it: a model's name, or "" for the person or a rule of ours. */
  by: string;
  created: number;
  updatedAt: number;
  deleted: boolean;
}

/** The original file of a PDF or EPUB, kept on this device only (never synced or put in backups). */
export interface LocalFile {
  docId: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  addedAt: number;
}

/** Where the person stopped, as a character offset into the article text (same idea as the prototype's :anchor). */
export interface Position {
  docId: string;
  offset: number;
  snippet: string; // the next ~40 characters, to find the spot again
  /** How far the reading got (0..1) and when the item was last opened. They travel with the place, so reading
   *  on doesn't send the whole text of a book to the other devices again. */
  progress?: number;
  openedAt?: number;
  /** Which browser saved it (a random name kept on that device), to offer a place from another one. */
  by?: string;
  /** A place further on, saved by another device, that this one took over without having been there. It is offered
   *  until the reading gets there or it is put away. */
  other?: Pick<Position, "offset" | "snippet" | "progress" | "by" | "updatedAt">;
  /** Marked as not started: open at the beginning. The next place saved by reading takes it off. */
  restart?: boolean;
  updatedAt: number;
}

export type Mode = "light" | "dark" | "eyesafe" | "auto";

/** A question the person asks often and saved: a button in the Ask tab (src/reader/ask). */
export interface SavedQuestion {
  id: string;
  /** What the button says. */
  name: string;
  /** What is asked. */
  ask: string;
  /** Also offered for selected words. */
  inToolbar?: boolean;
}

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
  /** The highlight colours shown in the toolbar (up to 6 of 10). */
  colors: string[];
  /** What each highlight colour stands for; a colour that isn't listed is a plain highlight. */
  meanings: Record<string, HighlightMeaning>;
  /** Optional ways to read (dynamic highlighting, spotlight, ruler…), as last left. */
  modes: ReadingModes;
  /** The reading preset in use ("" = none, or its modes were changed by hand). */
  preset: string;
  /** Comfort: spacing and contrast on top of size, leading and width. */
  comfort: Comfort;
  /** Read-aloud: which voice and how fast. */
  voice: VoiceSettings;
  /** Daily reading goal. */
  goal: ReadingGoal;
  /** Flashcards and questions while reading. */
  recall: RecallSettings;
  /** What makes reading hard, from the setup questions (src/lib/profile.ts). */
  needs: ReadingNeed[];
  /** When the setup questions were answered or skipped (0 = not yet). */
  setupAt: number;
  /** Keyboard shortcuts the person changed: action id → key ("" = none). */
  keys: Record<string, string>;
  /** Touch gestures in the reader: gesture id → action id ("" = nothing). */
  gestures: Record<string, string>;
  /** AI: on/off, which engine and model, thinking effort (Advanced), and the country web search assumes. */
  ai: AiSettings;
  /** The reader's layout for each screen size (phone < 640px, middle 640–1023px, wide ≥ 1024px). getSettings always fills it. */
  layouts?: Layouts;
  /** Letting go after selecting a few words highlights them at once. */
  atOnce?: boolean;
  /** How many marked passages to show again each day (0 = none; left out: five). */
  daily?: number;
  /** Saved questions, in the person's order (at most 12). */
  questions?: SavedQuestion[];
  /** The language to translate into, named in English ("Hindi", "Hinglish"); left out or "" = not chosen yet. */
  translateTo?: string;
  /** Look up words in Wiktionary and Wikipedia (left out: yes). */
  lookUp?: boolean;
  /** Use the paid voice of the server (left out: no). */
  paidVoice?: boolean;
  updatedAt: number;
}

/** The optional ways to read. Everything starts off, so the page is plain until the person asks for help. */
export interface ReadingModes {
  /** Dynamic highlighting: what is marked as you read (sentence, a phrase of a few words, or the paragraph). */
  guide: "off" | "sentence" | "phrase" | "paragraph";
  /** Words in a phrase (3 to 5). */
  phrase: number;
  /** Spotlight: everything but the current paragraph is dimmed. */
  spotlight: boolean;
  /** Bionic reading: the start of each word stands out. */
  bionic: boolean;
  /** A ruler that follows the line. */
  ruler: boolean;
  /** Text is marked under your finger or pointer. */
  finger: boolean;
  /** Words per minute for what moves by itself, and for speed reading until that has its own (80 to 900). */
  wpm: number;
  /** Speed reading's own speed, once it was changed there; until then it is `wpm`. */
  speedWpm?: number;
  /** What moves by itself takes more time over hard passages (left out: no). */
  slowHard?: boolean;
  /** Speed reading: words shown at a time (1 to 3). */
  chunk: number;
}
export interface Comfort {
  /** Extra space between letters and between words, in em. */
  letter: number;
  word: number;
  /** Space between paragraphs. */
  para: "tight" | "normal" | "loose";
  contrast: "soft" | "normal" | "strong";
}
export interface VoiceSettings {
  /** The browser voice's name ("" = the best one for the text's language). */
  name: string;
  rate: number;
  /** What is marked on the page while it reads (left out: the word, and its sentence more softly). */
  mark?: "word" | "sentence" | "none";
  /** Footnotes are read along with the text (left out: they are skipped). */
  notes?: boolean;
}
export interface ReadingGoal {
  /** Minutes of reading a day (0 = no goal). */
  minutes: number;
}
export interface RecallSettings {
  /** Fixed: after 1, 3, 7 and 30 days. Adaptive: the wait grows or shrinks with how each card goes. */
  plan: "fixed" | "adaptive";
  /** Offer a short question after a section. */
  questions: boolean;
  /** Most cards to ask in one go. */
  perDay: number;
}
/** What the person finds hard about reading. */
export type ReadingNeed = "focus" | "letters" | "tired" | "meaning" | "memory" | "habit" | "language" | "slow";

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
  /** How much of an item may be sent with a question: the passage only, the part around it, or all of it. */
  share: "passage" | "part" | "all";
  /** Sort what is added (genre, tags, a short summary) with the AI, without being asked each time. */
  sort: boolean;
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
  lang?: string;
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
