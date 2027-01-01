// Doubles: the same thing in the library twice. A file or address that is already there is found by its key. Others
// only look alike: the same title and author, or nearly the same words. This file only finds and tells; what happens to
// them is up to the person. Whole books are never read for it, the beginnings and the sizes are enough.
import { isGone } from "./gone";
import { db } from "./db";
import { sourceKeyForUrl } from "./extract/url";
import { startWork, type Progress, type Work } from "./import/steps";
import { getArticleNote, listHighlights, listWords } from "./repo";
import { listCards, listTasks } from "./study";
import type { Doc } from "./types";

/** What two items are compared by. One that isn't saved yet has no id. */
export type Item = Pick<Doc, "title" | "author" | "siteName" | "url" | "sourceKey" | "kind" | "text" | "words"> & Partial<Pick<Doc, "id" | "apart" | "updatedAt" | "deleted">>;
/** The same file or address, the same title and author, or nearly the same text. */
export type Why = "same" | "title" | "text";

// ── Titles and names ──
const plain = (s: string) => s.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC").toLowerCase().replace(/['’ʼ]/g, "").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/&/g, " and ");
const wordsIn = (s: string) => plain(s).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const COUNTED = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const PART = /^(part|pt|volume|vol|book|bk|chapter|ch|number|no|episode|ep|issue|season|teil|band|tome|partie|parte|tomo|भाग|खंड|खण्ड)$/;
const ARTICLE = /^(the|a|an|der|die|das|ein|eine|le|la|les|un|une|el|los|las|una|il|lo)$/;

/** "Part Two", "Vol. II" and "2" are all written as "2". */
const counted = (words: string[]) => words.flatMap((w, i) => {
  const figure = (x = "") => (/^\d/.test(x) ? x : String(Math.max(0, COUNTED.indexOf(x), ROMAN.indexOf(x)) || ""));
  if (PART.test(w) && figure(words[i + 1])) return [];
  return (PART.test(words[i - 1] ?? "") && figure(w)) || w;
});
const numbersIn = (words: string[]) => words.flatMap((w) => /^v?(\d+)/.exec(w)?.[1] ?? []);
/** The words that tell a title from others: without "The" at the start, or at the end as in "Hobbit, The". */
const telling = (words: string[]) => (words.length > 1 && ARTICLE.test(words[0]) ? words.slice(1) : words.length > 1 && ARTICLE.test(words[words.length - 1]) ? words.slice(0, -1) : words);

interface Title { whole: string; main: string; numbers: string[] }
function titleOf(title: string, site: string): Title {
  // The site's name after the title, and what stands in brackets ("Penguin Classics", "2nd edition"), don't make another item.
  const parts = title.split(/\s+[|·–—-]\s+/), named = parts.length > 1 && !!site && wordsIn(parts[parts.length - 1]).join("") === wordsIn(site).join("");
  const kept = named ? title.slice(0, title.lastIndexOf(parts[parts.length - 1])) : title, bare = kept.replace(/[([][^()[\]]*[)\]]/g, " ");
  const all = counted(wordsIn(kept)), words = telling(counted(wordsIn(bare))), main = telling(counted(wordsIn(bare.split(/[:;]|,\s+or,?\s|\s[|–—-]\s/i)[0])));
  const whole = (words.length ? words : all).join(" ");
  return { whole, main: main.join("").length > 2 ? main.join(" ") : whole, numbers: numbersIn(all) };
}
/** Part 1 and part 2, the 10th and the 11th edition: whatever else they share, they aren't the same. */
const otherNumber = (a: Title, b: Title) => a.numbers.some((n) => !b.numbers.includes(n)) && b.numbers.some((n) => !a.numbers.includes(n));

const TITLES = /^(by|and|und|et|y|with|dr|mr|mrs|ms|prof|professor|sir|jr|sr|phd|md|editor|ed|author|\d+)$/;
const namesIn = (author: string) => wordsIn(author.replace(/[([][^()[\]]*[)\]]/g, " ")).filter((w) => !TITLES.test(w));
/** "Austen, Jane", "J. Austen" and "Jane Austen" are one. Null when one of the two isn't known. */
function sameAuthor(a: string[], b: string[]): boolean | null {
  if (!a.length || !b.length) return null;
  const [few, many] = a.length > b.length ? [b, a] : [a, b];
  const fits = (x: string, y: string) => x === y || ((x.length === 1 || y.length === 1) && x[0] === y[0]);
  return few.every((x) => many.some((y) => fits(x, y))) && few.some((x) => x.length > 1 && many.includes(x));
}

// ── Texts ──
/** The start of a text that is compared, and the part of it that rows of long items still have. */
const SAMPLE = 8000, HEAD = 600;
/** How many runs of words stand for a text, and how many words are in one. */
const MARKS = 64, RUN = 4;
/** Words, and single characters in writing without spaces. */
const TOKENS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]|[\p{L}\p{M}\p{N}]+/gu;

/** A small mark of a text: each run of four words gives a number, and the lowest ones are kept. Texts that share most runs share most of these. */
function markOf(text: string): Uint32Array {
  const words = text.toLowerCase().match(TOKENS) ?? [], hashes = words.map((w) => { let h = 0x811c9dc5; for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 0x01000193); return h; });
  const runs = new Set<number>();
  for (let i = 0; i + RUN <= hashes.length; i++) {
    let h = 0;
    for (let k = 0; k < RUN; k++) h = Math.imul(h ^ hashes[i + k], 0x9e3779b1) ^ (h >>> 15);
    runs.add(h >>> 0);
  }
  return Uint32Array.from(runs).sort().slice(0, MARKS);
}
/** How much two texts share, from 0 to 1. */
function shared(a: Uint32Array, b: Uint32Array): number {
  let i = 0, j = 0, both = 0, seen = 0;
  while (seen < MARKS && (i < a.length || j < b.length)) {
    const x = a[i] ?? Infinity, y = b[j] ?? Infinity;
    if (x === y) both++;
    if (x <= y) i++;
    if (y <= x) j++;
    seen++;
  }
  return seen ? both / seen : 0;
}

// ── Comparing ──
/** What is remembered of an item for comparing: small, however long its text is. */
interface Shape { id: string; at: number; gone: boolean; keys: string[]; title: Title; author: string[]; site: string; summary: boolean; words: number; long: boolean; head: Uint32Array; start: Uint32Array }

const keyOf = (url: string) => { try { return url ? sourceKeyForUrl(url) : ""; } catch { return ""; } };
const LONG = 100_000;
function shapeOf(d: Item): Shape {
  const file = /^(file|pdf):/.test(d.sourceKey), address = keyOf(d.url), site = address ? address.slice(4).split("/")[0] : file || d.siteName === "Pasted" ? "" : d.siteName;
  // Longer than what a row holds, so that a new book and one in the library are compared in the same way.
  const long = !!d.apart || d.text.length > LONG;
  return {
    id: d.id ?? "", at: d.updatedAt ?? 0, gone: !!d.deleted, keys: [...new Set([d.sourceKey, address])].filter(Boolean), title: titleOf(d.title, d.siteName), author: namesIn(d.author), site: wordsIn(site).join(" "),
    summary: d.kind === "web-summary", words: d.words, long, head: markOf(d.text.slice(0, HEAD)), start: long ? new Uint32Array() : markOf(d.text.slice(0, SAMPLE)),
  };
}
/** Words up to which the start says enough about the whole. */
const SHORT = 4000;
const close = (a: Shape, b: Shape, by: number) => Math.min(a.words, b.words) >= Math.max(a.words, b.words, 1) * (1 - by);

function sameName(a: Shape, b: Shape): boolean {
  const author = sameAuthor(a.author, b.author), one = a.title, two = b.title;
  if (author === false || !one.whole || !two.whole) return false;
  if (one.whole === two.whole) return !!author || (!!a.site && a.site === b.site) || close(a, b, 0.15);
  // "Frankenstein" and "Frankenstein; Or, The Modern Prometheus".
  return !!author && (one.main === two.whole || two.main === one.whole) && close(a, b, 0.2);
}

function compare(a: Shape, b: Shape): Why | null {
  if (a.summary !== b.summary) return null; // an AI summary of a page isn't the page
  if (a.keys.some((k) => b.keys.includes(k))) return "same";
  if (otherNumber(a.title, b.title)) return null;
  const heads = shared(a.head, b.head);
  // Of long texts only the first lines are at hand, and those differ between editions: the title decides, or first lines and size together.
  if (a.long || b.long) return sameName(a, b) ? "title" : heads >= 0.6 && close(a, b, 0.02) && a.title.whole.split(" ").some((w) => w.length > 3 && b.title.whole.includes(w)) ? "text" : null;
  const alike = Math.max(heads, shared(a.start, b.start)), short = Math.min(a.words, b.words) < SHORT;
  // The same title over other words is another issue of the same column. A longer work may only begin with another preface.
  if (sameName(a, b) && (alike >= 0.15 || (!short && sameAuthor(a.author, b.author)))) return "title";
  return shared(a.start, b.start) >= 0.5 && close(a, b, 0.2) && Math.min(a.words, b.words) >= 20 ? "text" : null;
}

// ── The library ──
/** What is known of each item, kept until it changes: looking again costs almost nothing. */
const known = new Map<string, Shape>();
let knownIn = "";
async function shapes(work: Work): Promise<Shape[]> {
  const d = db(), now = new Map<string, number>();
  if (knownIn !== d.name) { known.clear(); knownIn = d.name; }
  await d.docs.orderBy("updatedAt").eachKey((at, c) => { now.set(String(c.primaryKey), Number(at)); });
  for (const id of known.keys()) if (!now.has(id)) known.delete(id);
  const changed = [...now].filter(([id, at]) => known.get(id)?.at !== at).map(([id]) => id);
  for (let i = 0; i < changed.length; i += 20) {
    work.say(`${i + 1} of ${changed.length}`, i, changed.length);
    for (const row of await d.docs.bulkGet(changed.slice(i, i + 20))) { if (isGone(row)) known.delete(row!.id); else if (row) known.set(row.id, shapeOf(row)); await work.step(); }
  }
  return [...known.values()].filter((s) => !s.gone);
}
const rowsOf = async (ids: string[]) => (await db().docs.bulkGet(ids)).filter((d): d is Doc => !!d && !d.deleted);

export interface Double { doc: Doc; why: Why }
const ORDER: Why[] = ["same", "title", "text"];

/** What in the library looks like this item, the surest first. Long items come without their text. */
export async function findDoubles(item: Item, signal?: AbortSignal): Promise<Double[]> {
  const me = shapeOf(item), found = new Map<string, Why>();
  for (const s of await shapes(startWork(undefined, signal))) { const why = s.id !== item.id && compare(me, s); if (why) found.set(s.id, why); }
  return (await rowsOf([...found.keys()])).map((doc) => ({ doc, why: found.get(doc.id)! })).sort((a, b) => ORDER.indexOf(a.why) - ORDER.indexOf(b.why) || b.doc.addedAt - a.doc.addedAt);
}

export interface Group { docs: Doc[]; why: Why }
/** The name of a pair, whichever comes first. */
export const pairKey = (a: string, b: string) => [a, b].sort().join(" ");

/** All likely doubles in the library, in groups. `not` holds the pairs the person said are two different things. */
export async function findGroups(not: Set<string>, { onProgress, signal }: { onProgress?: (p: Progress) => void; signal?: AbortSignal } = {}): Promise<Group[]> {
  const work = startWork(onProgress, signal), list = await shapes(work), places = new Map<string, number[]>();
  // Only items that have something in common are compared: a key, a title, or runs of words.
  list.forEach((s, i) => {
    for (const k of new Set([...s.keys, `t ${s.title.whole}`, `t ${s.title.main}`, ...[...(s.long ? s.head : s.start)].slice(0, 24).map((h) => `r ${h}`)])) { const at = places.get(k); if (at) at.push(i); else places.set(k, [i]); }
  });
  // Each item points to another one of its group; the one at the end of that line stands for the group.
  const tried = new Set<string>(), next = list.map((_, i) => i), whys = new Map<number, Why>();
  const top = (i: number): number => (next[i] === i ? i : (next[i] = top(next[i])));
  for (const at of places.values()) {
    // Something that many items share (an empty title, a newsletter's greeting) says nothing.
    if (at.length < 2 || at.length > 30) continue;
    for (let x = 0; x < at.length; x++) for (let y = x + 1; y < at.length; y++) {
      const a = list[at[x]], b = list[at[y]], pair = pairKey(a.id, b.id);
      if (tried.has(pair)) continue;
      tried.add(pair);
      const why = not.has(pair) ? null : compare(a, b);
      if (!why) continue;
      const one = top(at[x]), two = top(at[y]), was = [whys.get(one), whys.get(two), why].filter((w) => w !== undefined);
      next[one] = two;
      whys.set(two, ORDER[Math.max(...was.map((w) => ORDER.indexOf(w)))]);
    }
    await work.step();
  }
  const groups = new Map<number, string[]>();
  list.forEach((s, i) => { const t = top(i); if (whys.has(t)) groups.set(t, [...(groups.get(t) ?? []), s.id]); });
  const out: Group[] = [];
  for (const [t, ids] of groups) { const docs = await rowsOf(ids); if (docs.length > 1) out.push({ docs, why: whys.get(t)! }); }
  return out.sort((a, b) => Math.max(...b.docs.map((d) => d.addedAt)) - Math.max(...a.docs.map((d) => d.addedAt)));
}

// ── What each one has ──
/** What a person did with an item. */
export interface Traces { highlights: number; words?: number; notes: number; cards: number; tasks: number }
export async function tracesOf(id: string): Promise<Traces> {
  const [marks, words, pad, cards, tasks] = await Promise.all([listHighlights(id), listWords(id), getArticleNote(id), listCards(id), listTasks(id)]);
  return { highlights: marks.length, ...(words.length ? { words: words.length } : {}), notes: [...marks, ...words].filter((h) => h.note).length + (pad?.text.trim() ? 1 : 0), cards: cards.length, tasks: tasks.length };
}
/** "3 highlights, 1 note", or "". */
export const saidTraces = (t: Traces) => ([[t.highlights, "highlight"], [t.words ?? 0, "saved word"], [t.notes, "note"], [t.cards, "flashcard"], [t.tasks, "action"]] as const).filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`).join(", ");
export const saidProgress = (d: Pick<Doc, "progress" | "done">) => (d.done ? "finished" : d.progress >= 0.01 ? `${Math.round(d.progress * 100)}% read` : "");
