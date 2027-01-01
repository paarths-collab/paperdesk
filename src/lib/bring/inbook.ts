// When the book itself is in the library too: the highlights can be put into its own text, where its words are found
// without doubt. Each one moves there, so it is there once; it can be moved back at any time.
import { wholeDoc } from "../content";
import { db } from "../db";
import { sanitizeArticle } from "../extract/sanitize";
import { startWork, type Progress } from "../import/steps";
import { docLocks, getDoc, getSettings, listDocs, queue, stamp, write } from "../repo";
import { fold } from "../search";
import { keep } from "../study";
import type { Doc, Highlight } from "../types";
import { inOrder } from "./book";
import { alike, bookKey, sameBook, type Stored } from "./match";
import { moveHighlights, MOVE_TABLES, spotAt, spotsIn, type Spot } from "./move";
import { BRING, broughtOf, keysOf, type Brought } from "./save";
import { same } from "./text";

/** Items that could be the book itself: a book or PDF of the same title and writer, not one made by bringing in. */
export async function booksFor(docId: string): Promise<Doc[]> {
  const record = await broughtOf(docId), item = await db().docs.get(docId);
  if (!record || !item) return [];
  const keys = keysOf(record, item).filter((k) => !k.startsWith("@"));
  return (await ownBooks()).filter((d) => {
    const theirs = bookKey(d.title, d.author);
    return keys.some((k) => sameBook(k, theirs) || alike(k, theirs));
  });
}

/** Every book and PDF in the library that isn't a list of highlights, for choosing by hand. */
export async function ownBooks(): Promise<Doc[]> {
  const rows = await db().kept.filter((k) => k.kind === BRING && !k.deleted).toArray();
  const made = new Set(rows.map((k) => k.docId));
  return (await listDocs()).filter((d) => (d.kind === "book" || d.kind === "pdf") && !made.has(d.id));
}

export interface Placed { found: number; of: number; ids: string[] }

type Spans = [number, number][];
const WORD = /[\p{L}\p{N}]+/gu;
const LETTER = /[\p{L}\p{N}]/u;

/** The book's words, and where its blocks begin and end: a heading and the paragraph under it have no space between. */
interface Body { folded: string; breaks: Set<number> }

/** Every place where these words stand in a row, whatever lies between them. */
function all({ folded, breaks }: Body, words: string[]): Spans {
  if (!words.length) return [];
  const edge = (at: number) => at <= 0 || at >= folded.length || breaks.has(at) || !LETTER.test(folded[at - 1]) || !LETTER.test(folded[at]);
  const found = folded.matchAll(new RegExp(words.join("[^\\p{L}\\p{N}]*?"), "gu"));
  return Array.from(found, (m): [number, number] => [m.index, m.index + m[0].length]).filter(([s, e]) => {
    // Each word is whole: something other than a letter, or a new block, parts it from the next.
    let at = s;
    return edge(s) && edge(e) && words.every((w) => { at = folded.indexOf(w, at); const whole = edge(at) && edge(at + w.length); at += w.length; return whole; });
  });
}

/**
 * A long quote with a word changed or left out: six words in a row say where to look, and the highlight gets the
 * length of the whole quote, if most of its words are there.
 */
function nearly(body: Body, quote: string): Spans {
  const { folded } = body;
  const words = quote.match(WORD) ?? [];
  if (words.length < 8) return [];
  const starts = Array.from(quote.matchAll(WORD), (m) => m.index);
  const out: Spans = [];
  for (const from of [0, words.length - 6, Math.floor((words.length - 6) / 2)]) {
    for (const [at] of all(body, words.slice(from, from + 6)).slice(0, 20)) {
      let start = Math.max(0, at - starts[from]), end = Math.min(folded.length, start + quote.length);
      while (start > 0 && /[\p{L}\p{N}]/u.test(folded[start - 1])) start--;
      while (end < folded.length && /[\p{L}\p{N}]/u.test(folded[end])) end++;
      const there = new Set(folded.slice(start, end).match(WORD));
      if (words.filter((w) => there.has(w)).length >= words.length * 0.8 && !out.some(([s, e]) => s < end && start < e)) out.push([start, end]);
    }
  }
  return out;
}

/** Those whose words around them agree with what the source gave, when it gave any. */
function fitting(folded: string, spots: Spans, m: Stored): Spans {
  const before = same(m.prefix ?? "").slice(-20), after = same(m.suffix ?? "").slice(0, 20);
  if (spots.length < 2 || (!before && !after)) return spots;
  const fit = spots.filter(([s, e]) => same(folded.slice(Math.max(0, s - 60), s)).endsWith(before) && same(folded.slice(e, e + 60)).startsWith(after));
  return fit.length ? fit : spots;
}

/**
 * Where each mark goes, or nowhere. First the ones found in one place only; then, between those on either side of it
 * in reading order, the ones that fit there once.
 */
function place(marks: Stored[], spots: Map<Stored, Spans>, at: Map<Stored, [number, number]>): Map<Stored, [number, number]> {
  const out = new Map<Stored, [number, number]>();
  const put = (m: Stored, spot: [number, number]) => { out.set(m, spot); at.set(m, spot); };
  for (const m of marks) if (spots.get(m)?.length === 1) put(m, spots.get(m)![0]);
  for (let again = true; again;) {
    again = false;
    for (const [i, m] of marks.entries()) {
      const found = spots.get(m);
      if (!found?.length || out.has(m)) continue;
      let low: number | undefined, high: number | undefined;
      for (let k = i - 1; k >= 0 && low === undefined; k--) low = at.get(marks[k])?.[1];
      for (let k = i + 1; k < marks.length && high === undefined; k++) high = at.get(marks[k])?.[0];
      if (low === undefined && high === undefined) continue;
      const between = found.filter(([s]) => s >= (low ?? 0) && s <= (high ?? Infinity));
      if (between.length === 1) { put(m, between[0]); again = true; }
    }
  }
  return out;
}

const BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,blockquote,div,br,td,th,pre,figcaption,dt,dd";
const parsed = (html: string) => new DOMParser().parseFromString(sanitizeArticle(html), "text/html").body;
const bodyText = (html: string) => parsed(html).textContent ?? "";

function breaksOf(body: HTMLElement): Set<number> {
  const out = new Set<number>();
  let at = 0;
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { at += node.textContent!.length; return; }
    const block = node !== body && (node as Element).matches?.(BLOCKS);
    if (block) out.add(at);
    node.childNodes.forEach(walk);
    if (block) out.add(at);
  };
  walk(body);
  return out;
}

/**
 * Of the items these highlights are in, those in Trash, and those that aren't on this device (too long to sync, or
 * still on the way). Nothing is ever removed from the table, so no row never means Trash.
 */
async function notHere(rows: Iterable<Highlight>): Promise<{ trashed: Set<string>; elsewhere: Set<string> }> {
  const ids = [...new Set(Array.from(rows, (h) => h.docId))];
  const docs = await db().docs.bulkGet(ids);
  return { trashed: new Set(ids.filter((_, i) => docs[i]?.deleted)), elsewhere: new Set(ids.filter((_, i) => !docs[i])) };
}

/** The words of an item's page. Call inside a transaction over MOVE_TABLES. */
async function pageText(d: ReturnType<typeof db>, docId: string): Promise<string> {
  const row = await d.docs.get(docId);
  return row ? bodyText((await wholeDoc(d, row)).html) : "";
}

/** Whether putting this list's highlights into a book can hand them to AI: it is on, and the list is kept away. */
export async function keptFromAi(docId: string): Promise<boolean> {
  return (await getSettings()).ai.enabled && !!(await docLocks()).find((d) => d.id === docId)?.noAi;
}

/** Finds each quote in the book and moves its highlight there. Those not found stay in the highlights item. */
export async function putIntoBook(docId: string, bookId: string, onProgress?: (p: Progress) => void): Promise<Placed> {
  const record = await broughtOf(docId), book = await getDoc(bookId);
  if (!record || !book) throw new Error("That book isn’t in your library any more.");
  const rows = new Map((await db().highlights.bulkGet(record.marks.flatMap((m) => (m.hl ? [m.hl] : [])))).flatMap((h) => (h && !h.deleted ? [[h.id, h] as const] : [])));
  const marks = inOrder(record.marks).filter((m) => m.hl && m.text);
  // Highlights the person still has in the list go across, and those whose book is in Trash by now. Those in a book
  // already show where one is.
  const { trashed } = await notHere(rows.values());
  const waiting = marks.filter((m) => { const h = rows.get(m.hl!); return !!h && (h.docId === docId || trashed.has(h.docId)); });
  const page = parsed(book.html), text = page.textContent ?? "";
  const body: Body = { folded: fold(text), breaks: breaksOf(page) };
  const work = startWork(onProgress);
  const exact = new Map<Stored, Spans>(), rough = new Map<Stored, Spans>(), at = new Map<Stored, [number, number]>();
  for (const m of marks) { const h = rows.get(m.hl!); if (h?.docId === bookId) at.set(m, [h.start, h.end]); }
  for (const [i, m] of waiting.entries()) {
    work.say("Looking for your highlights in the book", i, waiting.length);
    await work.step();
    const quote = fold(m.text), words = quote.match(WORD) ?? [];
    const whole = all(body, words);
    if (whole.length) exact.set(m, fitting(body.folded, whole, m));
    else rough.set(m, fitting(body.folded, nearly(body, quote), m));
  }
  const found = place(marks, exact, at);
  for (const [m, spot] of place(marks, rough, at)) found.set(m, spot);

  const there = (await db().highlights.where("docId").equals(bookId).toArray()).filter((h) => !h.deleted && !h.lookup); // a saved word marks nothing
  const moves: [Highlight, Spot][] = [], back: Highlight[] = [];
  for (const m of waiting) {
    const h = rows.get(m.hl!)!, spot = found.get(m);
    // A passage that is marked there already is left alone.
    if (spot && !there.some((t) => t.start < spot[1] && spot[0] < t.end)) {
      moves.push([h, spotAt(text, spot[0], spot[1], m.chapter)]);
      there.push({ ...h, start: spot[0], end: spot[1] });
    } else if (h.docId !== docId) back.push(h);
  }
  const ids = moves.map(([h]) => h.id);
  await write((d) => d.transaction("rw", MOVE_TABLES(d), async () => {
    await moveHighlights(d, moves, bookId);
    // Not found in this book, and the one they were in is in Trash: back to the list, where they can be seen.
    if (!back.length) return;
    const spot = spotsIn(await pageText(d, docId), record.marks, record.source);
    await moveHighlights(d, back.map((h) => [h, spot(h.id)]), docId);
  }));
  if (ids.length) await keep(docId, BRING, "", { ...record, into: { docId: bookId, marks: [...new Set([...(record.into?.marks ?? []), ...ids])] } } satisfies Brought);
  return { found: ids.length, of: waiting.length, ids };
}

/**
 * The highlights of this list that are in a book: the ones moved there, and the copies an older version made (same
 * words, note and date as one that is still in the list).
 */
async function outThere(docId: string, record: Brought): Promise<{ moved: Highlight[]; copies: Highlight[]; rest: number }> {
  const ids = record.marks.flatMap((m) => (m.hl ? [m.hl] : []));
  const rows = (await db().highlights.bulkGet(ids)).filter((h): h is Highlight => !!h && !h.deleted);
  const moved = rows.filter((h) => h.docId !== docId);
  const into = record.into, rest = rows.length - moved.length;
  if (!into) return { moved, copies: [], rest };
  const here = rows.filter((h) => h.docId === docId && into.marks.includes(h.id));
  const copies = (await db().highlights.where("docId").equals(into.docId).toArray()).filter((h) => !h.deleted && !ids.includes(h.id)
    && here.some((o) => o.created === h.created && o.note === h.note && same(o.text) === same(h.text)));
  return { moved, copies, rest: rest - copies.length };
}

export interface InBook {
  /** A book they are in, when one is still in the library. */
  book?: Doc;
  /** How many are in a book, and how many of those in one that is in Trash, or in one that isn't on this device. */
  n: number;
  away: number;
  elsewhere: number;
  /** How many are only in the list. */
  rest: number;
}

/** Where this list's highlights are just now. */
export async function inBook(docId: string): Promise<InBook | null> {
  const record = await broughtOf(docId);
  if (!record) return null;
  const { moved, copies, rest } = await outThere(docId, record);
  const out = [...moved, ...copies];
  if (!out.length) return null;
  const { trashed, elsewhere } = await notHere(out);
  const here = out.find((h) => !trashed.has(h.docId) && !elsewhere.has(h.docId));
  const count = (ids: Set<string>) => out.filter((h) => ids.has(h.docId)).length;
  return { book: here && (await getDoc(here.docId)), n: out.length, away: count(trashed), elsewhere: count(elsewhere), rest };
}

/**
 * Takes them out of the book again: the moved ones go back to the list, old copies are removed. Those in a book that
 * isn't on this device stay in it.
 */
export async function takeOutOfBook(docId: string): Promise<void> {
  const record = await broughtOf(docId);
  if (!record) return;
  const out = await outThere(docId, record);
  const { elsewhere } = await notHere([...out.moved, ...out.copies]);
  const [moved, copies] = [out.moved, out.copies].map((list) => list.filter((h) => !elsewhere.has(h.docId)));
  await write((d) => d.transaction("rw", MOVE_TABLES(d), async () => {
    const spot = spotsIn(await pageText(d, docId), record.marks, record.source);
    await moveHighlights(d, moved.map((h) => [h, spot(h.id)]), docId);
    for (const h of copies) {
      await d.highlights.put({ ...h, deleted: true, updatedAt: stamp(h.updatedAt) });
      await queue(d, "highlights", h.id);
    }
  }));
  if (copies.length === out.copies.length) await keep(docId, BRING, "", { ...record, into: undefined } satisfies Brought);
}
