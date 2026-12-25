// The contents of an item: its headings in order, with where each part begins and ends. Worked out once for a text,
// so the list of a long book opens quickly and costs nothing while the page scrolls.
import { fold, searchWords } from "../../lib/search";
import { firstWhere } from "../../lib/values";
import type { KitApi } from "../kit";

export interface Entry {
  title: string;
  /** 1: a section or chapter. 2: a smaller heading inside one. */
  level: 1 | 2;
  start: number;
  end: number;
  /** The heading; null for what comes before the first one. */
  el: HTMLElement | null;
}
type Found = Omit<Entry, "end">;

/** From this many entries on the list gets a field to find one, and smaller headings show only for the chapter you are in. */
export const LONG = 25;

/** Headings in any order become entries with an end. Headings without words (a picture, a stray tag) are left out: what is under them belongs to the part before. */
export function toEntries(found: Found[], length: number): Entry[] {
  const list = found.map((f) => ({ ...f, title: f.title.replace(/\s+/g, " ").trim(), end: length })).filter((f) => f.title && f.start >= 0).sort((a, b) => a.start - b.start || a.level - b.level);
  // Many texts have a heading called Introduction after a few lines of their own.
  const taken = list.some((f) => f.el && fold(f.title) === "introduction");
  // A chapter ends at the next chapter, a smaller part at the next heading of either kind.
  let chapter = length, any = length;
  for (const e of [...list].reverse()) {
    e.end = e.level === 1 ? chapter : any;
    any = e.start;
    if (e.level === 1) chapter = e.start;
    if (!e.el && taken) e.title = "Beginning";
  }
  return list;
}

const made = new WeakMap<KitApi, { text: string; entries: Entry[] }>();
/** The contents of the item on screen (listed again only when its text changed). */
export function outlineOf(api: KitApi): Entry[] {
  const text = api.text(), old = made.get(api);
  if (old && old.text === text) return old.entries;
  const sections = api.sections(), found: Found[] = sections.map((s) => ({ title: s.title, level: 1, start: s.start, el: s.el }));
  // The sections are the h2s, or the h3s in a text that has only those.
  if (sections.some((s) => s.el?.tagName === "H2")) {
    for (const el of api.root.querySelectorAll<HTMLElement>("h3")) found.push({ title: el.textContent || "", level: 2, start: api.offsetOf(el, 0), el });
  }
  const entries = toEntries(found, text.length);
  made.set(api, { text, entries });
  return entries;
}

export const hasHeadings = (entries: Entry[]) => entries.some((e) => e.el);

/** The entry a place in the text belongs to: the last one that begins at or before it. */
export const indexAt = (entries: Entry[], offset: number) => Math.max(0, firstWhere(0, entries.length, (i) => entries[i].start > offset) - 1);

/** The chapter that entry `i` is part of (itself, when it is one). */
export function chapterOf(entries: Entry[], i: number): number {
  while (i > 0 && entries[i].level === 2) i--;
  return i;
}

/** Which entries to show, by their place in the list. A short list shows everything, a long one the chapters and what is inside the one you are in; looking for words goes through all of them. */
export function toShow(entries: Entry[], here: number, query = ""): number[] {
  const all = entries.map((_, i) => i), words = searchWords(query);
  if (words.length) return all.filter((i) => { const t = fold(entries[i].title); return words.every((w) => t.includes(w)); });
  if (entries.length <= LONG) return all;
  const mine = entries[chapterOf(entries, here)];
  return all.filter((i) => entries[i].level === 1 || (entries[i].start >= mine.start && entries[i].start < mine.end));
}

/** Minutes for a part, at the pace the whole item is counted at. By letters: counting the words of every chapter of a long book would take a moment each time. 0 when it is only a heading. */
export function minutesIn(e: Pick<Entry, "title" | "start" | "end">, length: number, totalMinutes: number): number {
  const own = e.end - e.start;
  return length && own > e.title.length + 40 ? Math.max(1, Math.round((own / length) * totalMinutes)) : 0;
}

/** "4 min", "1 h 35 min". */
export function inMinutes(n: number): string {
  const h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${n} min`;
}

/** How many of these places (in reading order) are in each part. */
export function countIn(entries: Entry[], places: number[]): number[] {
  const upTo = (at: number) => firstWhere(0, places.length, (i) => places[i] >= at);
  return entries.map((e) => upTo(e.end) - upTo(e.start));
}
