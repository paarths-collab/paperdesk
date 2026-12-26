// Telling what is the same: one book from two files, and one highlight seen again in a later export.
import { same } from "./text";
import type { BookIn, Mark } from "./types";

/** A mark as it was brought in: `hl` is the highlight made for it. */
export type Stored = Mark & { hl?: string };

/** Title without its subtitle and bracketed extras, and the writer's family name. */
export function bookKey(title: string, author: string): string {
  const bare = title.replace(/\s*[([（][^)\]）]*[)\]）]\s*/g, " ").split(/\s*[:;：]\s+|\s[–—-]\s/)[0];
  const first = author.split(/\s*(?:;|&|\band\b)\s*/)[0];
  const family = first.includes(",") ? first.split(",")[0] : first.trim().split(/\s+/).pop() ?? "";
  return `${same(bare) || same(title)}|${same(family)}`;
}

/** The same title, and the same writer or one of the two not saying. */
export function sameBook(a: string, b: string): boolean {
  const [ta, aa] = a.split("|"), [tb, ab] = b.split("|");
  return ta === tb && (!aa || !ab || aa === ab);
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
  /** Marks that have a note now and had none. */
  noted: Stored[];
}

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
    if (m.note && !old.note && m.kind === "highlight") { old.note = m.note; out.noted.push(old); }
    old.chapter ||= m.chapter;
    old.place ||= m.place;
    old.color ||= m.color;
    old.created ||= m.created;
    old.range ||= m.range;
    old.id ||= m.id;
  }
  return out;
}

/** Books of the same title and writer become one, their marks joined. */
export function joinBooks(books: BookIn[]): BookIn[] {
  const out: { key: string; book: BookIn }[] = [];
  const byTitle = new Map<string, { key: string; book: BookIn }[]>();
  for (const book of books) {
    const key = bookKey(book.title, book.author), title = key.split("|")[0];
    const found = byTitle.get(title)?.find((o) => sameBook(o.key, key));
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
