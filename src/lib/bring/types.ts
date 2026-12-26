// What every reading of another app's file comes to: books with their highlights and notes, plus words saved for learning.

export type Source = "kindle" | "kobo" | "play-books" | "apple-books" | "readwise" | "hypothesis" | "zotero";

export const SOURCE_NAMES: Record<Source, string> = {
  kindle: "Kindle", kobo: "Kobo", "play-books": "Google Play Books", "apple-books": "Apple Books",
  readwise: "Readwise", hypothesis: "Hypothesis", zotero: "Zotero",
};

export interface Mark {
  kind: "highlight" | "note" | "bookmark";
  /** The words of the book that were marked. Empty for a note on its own, or when the shop left them out. */
  text: string;
  /** What the person wrote themselves. */
  note: string;
  /** One of Paperdesk's highlight colours, or "" when the source says none. */
  color: string;
  chapter: string;
  /** "Page 5" or "Location 62", as shown below the words. */
  place: string;
  /** Where it comes in the book; only the order of two marks of one book means anything. */
  order: number;
  /** When it was made, in milliseconds; 0 when the file doesn't say. */
  created: number;
  /** "limit": the publisher kept the words back. "short": only their beginning came along. */
  cut: "" | "limit" | "short";
  /** The source's own name for this mark, when it has one that stays the same from export to export. */
  id?: string;
  /** Start and end as the source counts them (Kindle locations), for telling repeats apart. */
  range?: [number, number];
  /** The words just before and after, when the source gives them. */
  prefix?: string;
  suffix?: string;
  /** The tags the person gave it in the other app. */
  tags?: string[];
}

export interface BookIn {
  title: string;
  author: string;
  source: Source;
  marks: Mark[];
  /** A link back to the book in the reader it came from, when the address is known. */
  url: string;
  lang?: string;
  /** What this is when the title can't say: a web page's address, a paper's own name in Zotero. */
  key?: string;
}

/** A word saved on the reader for learning. */
export interface SavedWord { word: string; book: string; created: number }

/** A file or an entry that couldn't be read, with what it said so it can be seen. */
export interface Skipped { why: string; shown: string }

export interface Read {
  books: BookIn[];
  words: SavedWord[];
  skipped: Skipped[];
  /** Calm messages about a file as a whole: "newer than Paperdesk knows", "this is a list of saved links". */
  notes: string[];
}

export const emptyRead = (): Read => ({ books: [], words: [], skipped: [], notes: [] });

/** The most one file may give, so that a broken or hostile file can't fill the device. */
export const MOST_MARKS = 60_000;
/** The longest one quote or note is kept. */
export const MOST_TEXT = 20_000;
