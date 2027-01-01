// Telling what is the same: one book from two files, and one highlight seen again in a later export.
import { same } from "./text";
import type { BookIn, Mark } from "./types";

/** A mark as it was brought in: `hl` is the highlight made for it, `was` the notes it had before this one. */
export type Stored = Mark & { hl?: string; was?: string[] };

/** Words that name an edition, and those that only belong to it when they stand before one. */
const EDITION = /(?:(?:first|second|third|fourth|fifth|new|revised|expanded|updated|enriched|special|definitive|critical|complete|fully|collector s|anniversary|modern|library|penguin|collins|barnes noble|clothbound|hardcover|english|german|french|spanish|italian|deutsche|kindle|oxford|world s|vintage|everyman s|wordsworth|signet|bantam|dover|norton|and) )*\b(?:editions?|classics?|unabridged|annotated|illustrated|deluxe|reprint|ausgabe)\b/g;
/** A bracket or subtitle without the words about the edition: what is left may still say which volume it is. */
function volume(part: string): string {
  if (/^(?:a |an )?(?:novel|memoir|roman)$/.test(part)) return "";
  if (/\d/.test(part)) return part;
  const left = part.replace(EDITION, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:the|an?|and|with|complete) ?)*$/.test(left) ? "" : left;
}
/** "Fellowship of the Ring, The" and "The Fellowship of the Ring" are one title. */
const bare = (title: string) => same(title.replace(/,\s*(?:the|an?)\s*$/i, "")).replace(/^(?:the|an?) (?=.)/, "");

/**
 * "short|family|full": the title before any subtitle or bracket, the writer's family name, and the whole title
 * with what tells one volume of a series from another.
 */
export function bookKey(title: string, author: string): string {
  const extras: string[] = [];
  const main = title.replace(/\s*[([（]([^)\]）]*)[)\]）]\s*/g, (_, inside: string) => { extras.push(inside); return " "; }).trim();
  const [head, ...subtitles] = main.split(/\s*[:;：]\s+|\s[–—-]\s/);
  const first = author.split(/\s*(?:;|&|\band\b)\s*/)[0];
  const family = first.includes(",") ? first.split(",")[0] : first.trim().split(/\s+/).pop() ?? "";
  const short = bare(head) || same(title);
  const full = [short, ...[...subtitles, ...extras].map((x) => volume(same(x))).filter(Boolean)].join(" ");
  return `${short}|${same(family)}|${full}`;
}

/** What a book is known by: its own name where it has one, else its title and writer. */
export const keyOf = (b: Pick<BookIn, "title" | "author" | "key">): string => (b.key ? `@${b.key}` : bookKey(b.title, b.author));

const sameWriter = (a: string, b: string) => !a || !b || a === b;

/** The same whole title, and the same writer or one of the two not saying. A key saved long ago has no whole title. */
export function sameBook(a: string, b: string): boolean {
  if (a.startsWith("@") || b.startsWith("@")) return a === b;
  const [ta, aa, fa] = a.split("|"), [tb, ab, fb] = b.split("|");
  return ta === tb && sameWriter(aa, ab) && (!fa || !fb || fa === fb);
}

/** Perhaps the same book: one title is bare and the other says more. Only the person can tell. */
export function alike(a: string, b: string): boolean {
  if (a.startsWith("@") || b.startsWith("@")) return false;
  const [ta, aa, fa] = a.split("|"), [tb, ab, fb] = b.split("|");
  return ta === tb && sameWriter(aa, ab) && !!fa && !!fb && fa !== fb && (fa === ta || fb === tb);
}

const overlap = (a: Mark, b: Mark) => !!a.range && !!b.range && a.range[0] <= b.range[1] && b.range[0] <= a.range[1];
/** Two places agree when neither says otherwise ("Page 5" against "Location 62" says nothing). */
const placed = (a: Mark, b: Mark) => {
  if (a.range && b.range) return overlap(a, b);
  return !a.place || !b.place || a.place.split(" ")[0] !== b.place.split(" ")[0] || a.place === b.place;
};
const within = (a: string, b: string) => !!a && !!b && (a.includes(b) || b.includes(a));

/** Marks looked up by their words and by where they start, so that 20,000 of them are matched at once. */
function finder() {
  const byId = new Map<string, Stored>(), byWords = new Map<string, Stored[]>(), byPlace = new Map<string, Stored[]>();
  const words = (m: Mark) => `${m.kind}|${same(m.text || m.note)}`;
  const spot = (m: Mark) => (m.range ? `@${m.range[0]}` : m.place);
  const add = <K,>(map: Map<K, Stored[]>, key: K, m: Stored) => { const l = map.get(key); if (l) l.push(m); else map.set(key, [m]); };
  return {
    add(m: Stored) {
      if (m.id) byId.set(m.id, m);
      if (m.text || m.note) add(byWords, words(m), m);
      if (spot(m)) add(byPlace, spot(m), m);
    },
    find(m: Mark, taken: Set<Stored>): Stored | undefined {
      const byName = m.id ? byId.get(m.id) : undefined;
      if (byName) return byName;
      const free = (k: Stored) => !taken.has(k) && k.kind === m.kind && !(m.id && k.id);
      const exact = byWords.get(words(m))?.find((k) => free(k) && placed(k, m) && (!!m.text || same(k.note) === same(m.note)));
      if (exact) return exact;
      const mine = same(m.text);
      return byPlace.get(spot(m))?.find((k) => free(k) && (m.cut || k.cut ? !m.text || !k.text || within(mine, same(k.text.replace(/(\.\.\.|…)$/, ""))) || within(same(m.text.replace(/(\.\.\.|…)$/, "")), same(k.text)) : within(mine, same(k.text))));
    },
  };
}

export interface Merged {
  marks: Stored[];
  added: Stored[];
  /** Marks whose words are now longer or whole. */
  grown: Stored[];
  /** Marks that have a note now and had none, or another one. */
  noted: Stored[];
}

const noteOf = (note: string) => same(note) || note.trim();
/** A note that wasn't seen before: not the one known, not an earlier part of it, not one it replaced. */
const newNote = (old: Stored, note: string) => !!note && !noteOf(old.note).startsWith(noteOf(note)) && !old.was?.includes(noteOf(note));

/** What is already known, with what a later file adds. Nothing known is dropped or overwritten with less. */
export function mergeMarks(known: Stored[], incoming: Mark[]): Merged {
  const marks = known.map((m) => ({ ...m }));
  const out: Merged = { marks, added: [], grown: [], noted: [] };
  const index = finder(), taken = new Set<Stored>();
  marks.forEach(index.add);
  for (const m of incoming) {
    if (m.kind === "bookmark") continue;
    const old = index.find(m, taken);
    if (!old) {
      const fresh: Stored = { ...m };
      marks.push(fresh);
      out.added.push(fresh);
      index.add(fresh);
      taken.add(fresh);
      continue;
    }
    taken.add(old);
    const whole = m.text && !m.cut && (old.cut || !old.text);
    const longer = m.text && !m.cut && !old.cut && m.text.length > old.text.length && same(m.text).includes(same(old.text));
    if (whole || longer) {
      old.text = m.text;
      old.cut = "";
      out.grown.push(old);
    }
    if (newNote(old, m.note)) {
      if (old.note) old.was = [...(old.was ?? []), noteOf(old.note)];
      old.note = m.note;
      out.noted.push(old);
    }
    if (m.tags?.length) old.tags = [...new Set([...(old.tags ?? []), ...m.tags])];
    old.chapter ||= m.chapter;
    old.place ||= m.place;
    old.color ||= m.color;
    old.created ||= m.created;
    old.range ||= m.range;
    old.id ||= m.id;
  }
  return out;
}

type Remembered = { keys: string[]; marks: Stored[] };
export const isBrought = (v: unknown): v is Remembered => !!v && Array.isArray((v as Remembered).keys) && Array.isArray((v as Remembered).marks);
/** Two devices' memory of one item, as one. */
export const joinBrought = (a: Remembered, b: Remembered): Remembered => ({ ...a, ...b, keys: [...new Set([...a.keys, ...b.keys])], marks: mergeMarks(a.marks, b.marks).marks });

/** Books of the same title and writer become one, their marks joined. */
export function joinBooks(books: BookIn[]): BookIn[] {
  const out: { key: string; book: BookIn }[] = [];
  const byTitle = new Map<string, { key: string; book: BookIn }[]>();
  for (const book of books) {
    const key = keyOf(book), title = key.startsWith("@") ? key : key.split("|")[0];
    const found = byTitle.get(title)?.find((o) => o.book.source === book.source && sameBook(o.key, key));
    if (found) {
      const b = found.book;
      found.book = { ...b, author: b.author || book.author, url: b.url || book.url, marks: mergeMarks(b.marks, book.marks).marks };
    } else {
      const entry = { key, book };
      out.push(entry);
      byTitle.set(title, [...(byTitle.get(title) ?? []), entry]);
    }
  }
  return out.map((o) => o.book);
}
