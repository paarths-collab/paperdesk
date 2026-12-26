// What the readers of reading lists hand on, whichever service the file came from.
export type ListSource = "browser" | "pocket" | "instapaper" | "raindrop" | "omnivore" | "reader" | "goodreads" | "papers";
export const LIST_NAMES: Record<ListSource, string> = {
  browser: "Bookmarks", pocket: "Pocket", instapaper: "Instapaper", raindrop: "Raindrop", omnivore: "Omnivore", reader: "Readwise Reader", goodreads: "Goodreads", papers: "Papers",
};

/** A highlight that waits for its text. */
export interface Mark { text: string; note: string; prefix?: string; suffix?: string; created: number }
export interface Paper { doi: string; arxiv: string; year: string; journal: string; abstract: string }

export interface ListItem {
  /** "" only for a paper with no address at all. */
  url: string;
  title: string;
  author: string;
  /** The folders it was in, outermost first. */
  folder: string[];
  tags: string[];
  /** When it was saved there (0 = the file doesn't say). */
  added: number;
  read: boolean;
  favourite: boolean;
  note: string;
  marks: Mark[];
  /** The saved page itself, where the file holds it: nothing needs fetching then. */
  html?: string;
  paper?: Paper;
}

export interface ReadBook {
  title: string;
  author: string;
  /** 1 to 5, or 0 for not rated. */
  rating: number;
  review: string;
  /** "2024-03-07", or "" when not said. */
  dateRead: string;
  /** "read", "to-read", "currently-reading" or one of the person's own. */
  shelf: string;
  shelves: string[];
}

export interface ListRead {
  source: ListSource;
  items: ListItem[];
  books: ReadBook[];
  /** Why something was left out, and how many times. */
  skipped: Map<string, number>;
  notes: string[];
}

export const emptyList = (source: ListSource): ListRead => ({ source, items: [], books: [], skipped: new Map(), notes: [] });
export const skip = (read: ListRead, why: string, n = 1) => { read.skipped.set(why, (read.skipped.get(why) ?? 0) + n); };
