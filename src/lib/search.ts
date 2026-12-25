// Finding words inside a text, whatever the case, accents or kind of quotes. (Across the library: librarySearch.ts.)
import type { Doc } from "./types";

const ACCENTED = /[\u00c0-\u024f\u1e00-\u1eff]/g;
/**
 * Lower case, without accents and with straight quotes, so "cafe" finds "Café" and "don't" finds "don’t".
 * Always exactly as long as the text it came from (a plain toLowerCase turns "İ" into two characters), so a
 * place in one is the same place in the other.
 */
export function fold(s: string): string {
  let low = s.toLowerCase();
  if (low.length !== s.length) low = Array.from(s, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join("");
  return low.replace(ACCENTED, (c) => c.normalize("NFD")[0]).replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, " ");
}

/** The words of a search, folded. Words in "double quotes" stay together. */
export function searchWords(q: string): string[] {
  const out: string[] = [];
  for (const m of fold(q).matchAll(/"([^"]*)"|[^\s"]+/g)) { const w = (m[1] ?? m[0]).replace(/\s+/g, " ").trim(); if (w) out.push(w); }
  return [...new Set(out)];
}

/** Text offsets of one match. */
export type Place = [start: number, end: number];

/** How far apart the words may be and still count as one passage. */
const NEAR = 280;

/**
 * Where the words appear close together in a text that has been through fold(), in reading order, at most `max`
 * places. When they are all in the text but never near each other, the places of the rarest one are given.
 * An empty list means at least one word isn't there at all.
 */
export function findPlaces(folded: string, words: string[], max = 50): Place[] {
  if (!words.length) return [];
  // The word with the fewest matches decides where to look (counting stops once it can't be the rarest).
  let rare = "", fewest = Infinity;
  for (const w of words) {
    let n = 0;
    for (let i = folded.indexOf(w); i !== -1 && n < fewest; i = folded.indexOf(w, i + w.length)) n++;
    if (!n) return [];
    if (n < fewest) { fewest = n; rare = w; }
  }
  const others = words.filter((w) => w !== rare);
  const near: Place[] = [], alone: Place[] = [];
  let free = 0; // the end of the last place, so one passage isn't listed twice
  for (let i = folded.indexOf(rare); i !== -1 && near.length < max; i = folded.indexOf(rare, i + rare.length)) {
    let a = i, b = i + rare.length;
    if (alone.length < max) alone.push([a, b]);
    if (!others.length) { near.push([a, b]); continue; }
    if (i < free) continue;
    const from = Math.max(0, i - NEAR), to = b + NEAR;
    const all = others.every((w) => {
      const before = folded.lastIndexOf(w, i), after = folded.indexOf(w, i);
      const x = before >= from && (after < 0 || i - before < after - i) ? before : after >= 0 && after + w.length <= to ? after : before >= from ? before : -1;
      if (x < 0) return false;
      a = Math.min(a, x); b = Math.max(b, x + w.length);
      return true;
    });
    if (all) { near.push([a, b]); free = b; }
  }
  return near.length ? near : alone;
}

/** The words of a text around one place, cut at spaces, for showing in a list. */
export function around(text: string, [start, end]: Place, before = 60, after = 110): { before: string; match: string; after: string } {
  const a = Math.max(0, start - before), b = Math.min(text.length, end + after);
  let head = text.slice(a, start).replace(/\s+/g, " "), tail = text.slice(end, b).replace(/\s+/g, " ");
  if (a > 0) head = "…" + (/\s/.test(text[a - 1]) ? head : head.replace(/^\S*\s/, ""));
  if (b < text.length) tail = (/\s/.test(text[b]) ? tail : tail.replace(/\s\S*$/, "")) + "…";
  return { before: head, match: text.slice(start, end).replace(/\s+/g, " "), after: tail };
}

/** The words about an item that a search looks at besides its text. */
export const itemWords = (d: Pick<Doc, "title" | "author" | "genre" | "siteName" | "tags" | "summary">) =>
  fold([d.title, d.author, d.genre, d.siteName, ...(d.tags || []), d.summary].join("\n"));
