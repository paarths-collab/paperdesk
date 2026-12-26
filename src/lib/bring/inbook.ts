// When the book itself is in the library too: the highlights can be put into its own text, where its words are found.
import { db } from "../db";
import { sanitizeArticle } from "../extract/sanitize";
import { startWork, type Progress } from "../import/steps";
import { findQuote } from "../quotes";
import { getDoc, listDocs, listHighlights, normalizeHighlight, queue, stamp, write } from "../repo";
import { keep } from "../study";
import type { Doc, Highlight } from "../types";
import { bookKey, sameBook } from "./match";
import { BRING, broughtOf, type Brought } from "./save";

/** Items that could be the book itself: a book or PDF of the same title and writer, not one made by bringing in. */
export async function booksFor(docId: string): Promise<Doc[]> {
  const record = await broughtOf(docId);
  if (!record) return [];
  return (await ownBooks()).filter((d) => record.keys.some((k) => sameBook(k, bookKey(d.title, d.author))));
}

/** Every book and PDF in the library that isn't a list of highlights, for choosing by hand. */
export async function ownBooks(): Promise<Doc[]> {
  const rows = await db().kept.filter((k) => k.kind === BRING && !k.deleted).toArray();
  const made = new Set(rows.map((k) => k.docId));
  return (await listDocs()).filter((d) => (d.kind === "book" || d.kind === "pdf") && !made.has(d.id));
}

export interface Placed { found: number; of: number; ids: string[] }

/** How far around the last one found is looked in first: highlights come in reading order. */
const WINDOW = 60_000;

/** Finds each quote in the book and highlights it there. Those not found stay in the highlights item. */
export async function putIntoBook(docId: string, bookId: string, onProgress?: (p: Progress) => void): Promise<Placed> {
  const record = await broughtOf(docId), book = await getDoc(bookId);
  if (!record || !book) throw new Error("That book isn’t in your library any more.");
  const before = record.into?.docId === bookId ? record.into.marks : [];
  const done = new Set(before);
  const mine = new Map((await listHighlights(docId)).map((h) => [h.id, h]));
  // Only highlights the person still has here go across.
  const marks = record.marks.filter((m) => m.hl && mine.has(m.hl) && !done.has(m.hl));
  const text = new DOMParser().parseFromString(sanitizeArticle(book.html), "text/html").body.textContent ?? "";
  const there = await listHighlights(bookId);
  const work = startWork(onProgress);
  const rows: Highlight[] = [], ids: string[] = [];
  let at = 0;
  for (const [i, m] of marks.entries()) {
    work.say("Looking for your highlights in the book", i, marks.length);
    await work.step();
    const from = Math.max(0, at - 2000);
    const near = findQuote(text.slice(from, from + WINDOW), m.text, at - from);
    const found = near ? ([near[0] + from, near[1] + from] as const) : findQuote(text, m.text, at);
    if (!found) continue;
    const [start, end] = found;
    at = end;
    done.add(m.hl!);
    if (there.some((h) => h.start < end && start < h.end)) continue;
    const h = mine.get(m.hl!)!;
    const row = normalizeHighlight({ ...h, id: crypto.randomUUID(), docId: bookId, start, end, text: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32), section: m.chapter, updatedAt: Date.now() });
    rows.push(row);
    ids.push(row.id);
  }
  if (rows.length) {
    await write((d) => d.transaction("rw", d.highlights, d.outbox, async () => {
      await d.highlights.bulkPut(rows);
      await Promise.all(rows.map((h) => queue(d, "highlights", h.id)));
    }));
  }
  await keep(docId, BRING, "", { ...record, into: { docId: bookId, marks: [...done] } } satisfies Brought);
  return { found: done.size - before.length, of: marks.length, ids };
}

/** Takes out what was just put into the book. */
export async function takeOutOfBook(docId: string, ids: string[]): Promise<void> {
  await write((d) => d.transaction("rw", d.highlights, d.outbox, async () => {
    for (const h of await d.highlights.bulkGet(ids)) {
      if (!h || h.deleted) continue;
      await d.highlights.put({ ...h, deleted: true, updatedAt: stamp(h.updatedAt) });
      await queue(d, "highlights", h.id);
    }
  }));
  const record = await broughtOf(docId);
  if (record?.into) await keep(docId, BRING, "", { ...record, into: undefined } satisfies Brought);
}
