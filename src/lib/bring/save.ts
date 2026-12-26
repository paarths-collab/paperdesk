// Saving what was brought in: one item per book, a real highlight for each quote, and a record of what came, so
// that the same file next month adds only what is new. One "Undo" takes the whole import back.
import { wholeDoc } from "../content";
import { db } from "../db";
import { guessLanguage } from "../import/language";
import { countWords } from "../extract/text";
import { startWork } from "../import/steps";
import { safetySnapshot } from "../recovery";
import { normalizeHighlight, queue, removeDoc, saveDoc, stamp, write } from "../repo";
import { addCards, keep, listCards, removeCard, removeKept } from "../study";
import type { Doc, Highlight } from "../types";
import { counted, renderBook, type Anchor } from "./book";
import { bookKey, mergeMarks, sameBook, type Merged, type Stored } from "./match";
import { PAGE_TABLES, rewritePage } from "./page";
import { same } from "./text";
import { SOURCE_NAMES, type BookIn, type SavedWord, type Source } from "./types";

/** What is remembered about an item made here (a synced "kept" row of its own). */
export interface Brought {
  source: Source;
  url: string;
  /** Title and writer as the files name them, so it is found again after being renamed here. */
  keys: string[];
  marks: Stored[];
  /** The book in the library the highlights were put into, and the marks that are in it. */
  into?: { docId: string; marks: string[] };
}

export const BRING = "bring";

export interface Plan {
  book: BookIn;
  keys: string[];
  title: string;
  /** The item this book already is, if it was brought in before. */
  known?: { doc: Doc; record: Brought; removed: boolean };
  merged: Merged;
}

async function records(): Promise<{ docId: string; data: Brought }[]> {
  const rows = await db().kept.filter((k) => k.kind === BRING && !k.deleted).toArray();
  return rows.map((k) => ({ docId: k.docId, data: k.data as Brought }));
}

export const broughtOf = async (docId: string): Promise<Brought | undefined> => (await records()).find((r) => r.docId === docId)?.data;

/** What saving these books would do. `extra` holds, per book, the keys of books joined into it. */
export async function planBooks(books: BookIn[], extra: string[][] = []): Promise<Plan[]> {
  const all = await records();
  const docs = new Map((await db().docs.bulkGet(all.map((r) => r.docId))).flatMap((d) => (d ? [[d.id, d] as const] : [])));
  const work = startWork();
  const plans: Plan[] = [];
  for (const [i, book] of books.entries()) {
    await work.step();
    const keys = [bookKey(book.title, book.author), ...(extra[i] ?? [])];
    const found = all.filter((r) => r.data.source === book.source && docs.has(r.docId) && r.data.keys.some((k) => keys.some((mine) => sameBook(k, mine))));
    // A copy that is still in the library counts before one in Trash.
    const hit = found.find((r) => !docs.get(r.docId)!.deleted) ?? found[0];
    const known = hit && { doc: docs.get(hit.docId)!, record: hit.data, removed: docs.get(hit.docId)!.deleted };
    plans.push({ book, keys, title: known ? known.doc.title : book.title, known, merged: mergeMarks(known?.record.marks ?? [], book.marks) });
  }
  return plans;
}

export const changes = (p: Plan): number => p.merged.added.length + p.merged.grown.length + p.merged.noted.length;

interface UndoStep {
  docId: string;
  /** Highlights made by this import. */
  added: string[];
  /** For an item that was there before: how it was. Without it the item is new and goes to Trash. */
  before?: { html: string; text: string; record: Brought; removed: boolean; highlights: Highlight[] };
  /** The text as this import left it: undo leaves a text that has changed since alone. */
  after: string;
}
/** The last import, for "Undo this import" (kept on this device only). */
interface Undo { steps: UndoStep[]; words: string[] }
const UNDO = "bringUndo";
const lastImport = async (): Promise<Undo> => ((await db().meta.get(UNDO))?.value as Undo | undefined) ?? { steps: [], words: [] };
const remember = (value: Undo) => write((d) => d.meta.put({ key: UNDO, value }));

const highlightRow = (docId: string, a: Anchor, now: number): Highlight => normalizeHighlight({
  id: a.mark.hl, docId, color: a.mark.color || "yellow", note: a.mark.note, start: a.start, end: a.end, text: a.text,
  prefix: a.prefix, suffix: a.suffix, section: a.section, created: a.mark.created || now, updatedAt: now,
});

/** Writes highlights all at once: thousands of them, one by one, would take minutes. */
async function putHighlights(rows: Highlight[]): Promise<void> {
  if (!rows.length) return;
  await write((d) => d.transaction("rw", d.highlights, d.outbox, async () => {
    await d.highlights.bulkPut(rows);
    await Promise.all(rows.map((h) => queue(d, "highlights", h.id)));
  }));
}

const summaryOf = (marks: Stored[], source: Source) => `${counted(marks)} from ${SOURCE_NAMES[source]}.`;

/** A turn for the page between the heavier steps of a book with thousands of marks. */
const breathe = () => new Promise<void>((done) => setTimeout(done));

async function addItem(p: Plan): Promise<UndoStep> {
  const { source, url, author } = p.book, now = Date.now();
  const marks = p.merged.marks;
  for (const m of marks) if (m.text) m.hl = crypto.randomUUID();
  const page = renderBook(marks, source, url);
  await breathe();
  // A removed copy without a record of its own comes back under its old name, so the id is the saved one.
  const { id } = await saveDoc({
    kind: "book", title: p.title.trim() || p.book.title, author, siteName: SOURCE_NAMES[source], url, sourceKey: `highlights:${source}:${p.keys[0]}`,
    html: page.html, text: page.text, words: countWords(page.text), leadImage: "", published: "", summary: summaryOf(marks, source),
    genre: "General", tags: [], userSet: {}, previewOnly: false, extractor: source, lang: p.book.lang || guessLanguage(marks.map((m) => m.text).join(" ")),
  });
  await breathe();
  const rows = page.anchors.map((a) => highlightRow(id, a, now));
  await breathe();
  await putHighlights(rows);
  await keep(id, BRING, "", { source, url, keys: p.keys, marks } satisfies Brought);
  return { docId: id, added: rows.map((h) => h.id), after: page.html };
}

async function updateItem(p: Plan): Promise<UndoStep> {
  const { doc, record, removed } = p.known!, now = Date.now();
  const marks = p.merged.marks, added = new Set(p.merged.added);
  for (const m of p.merged.added) if (m.text) m.hl = crypto.randomUUID();
  // A mark that had no words until now gets its highlight with them.
  for (const m of p.merged.grown) if (m.text && !m.hl) { m.hl = crypto.randomUUID(); added.add(m); }
  const url = record.url || p.book.url;
  const page = renderBook(marks, record.source, url);
  const fresh = page.anchors.filter((a) => added.has(a.mark)).map((a) => highlightRow(doc.id, a, now));
  const step: UndoStep = { docId: doc.id, added: fresh.map((h) => h.id), after: page.html };

  await write((d) => d.transaction("rw", [...PAGE_TABLES(d), d.kept], async () => {
    const row = (await d.docs.get(doc.id))!;
    const was = await wholeDoc(d, row);
    step.before = { html: was.html, text: was.text, record, removed, highlights: (await d.highlights.where("docId").equals(doc.id).toArray()).filter((h) => !h.deleted) };
    const patch: Partial<Doc> = was.summary === summaryOf(record.marks, record.source) ? { summary: summaryOf(marks, record.source) } : {};
    await rewritePage(d, row, page.html, page.text, { ...patch, title: p.title.trim() || row.title });
    // Longer words and new notes reach only highlights the person has left as they were.
    const byId = new Map(record.marks.flatMap((m) => (m.hl ? [[m.hl, m] as const] : [])));
    for (const a of page.anchors) {
      const old = a.mark.hl ? byId.get(a.mark.hl) : undefined;
      const h = old && (await d.highlights.get(a.mark.hl!));
      if (!old || !h || h.deleted) continue;
      const text = h.text === old.text && a.text !== old.text;
      const note = !h.note && !!a.mark.note && !old.note;
      if (!text && !note) continue;
      await d.highlights.put(normalizeHighlight({ ...h, ...(text ? { start: a.start, end: a.end, text: a.text, prefix: a.prefix, suffix: a.suffix } : {}), note: note ? a.mark.note : h.note, updatedAt: stamp(h.updatedAt) }));
      await queue(d, "highlights", h.id);
    }
  }));
  await putHighlights(fresh);
  await keep(doc.id, BRING, "", { ...record, url, keys: [...new Set([...record.keys, ...p.keys])], marks } satisfies Brought);
  return step;
}

export interface Saved {
  docIds: string[];
  highlights: number;
  /** Set when the safety copy before changing items could not be made. */
  warning?: string;
}

/** Saves the chosen books. Those with nothing new are left alone. */
export async function saveBooks(plans: Plan[], onBook?: (done: number) => void): Promise<Saved> {
  const work = plans.filter((p) => !p.known || p.known.removed || changes(p));
  const warning = work.some((p) => p.known) ? (await safetySnapshot()).warning : undefined;
  const out: Saved = { docIds: [], highlights: 0, warning };
  const steps: UndoStep[] = [];
  try {
    for (const [i, p] of work.entries()) {
      onBook?.(i);
      const step = p.known ? await updateItem(p) : await addItem(p);
      steps.push(step);
      out.docIds.push(step.docId);
      out.highlights += step.added.length;
      await breathe();
    }
  } finally {
    // Also when it stopped halfway: what did arrive can still be taken back.
    await remember({ steps, words: [] });
  }
  return out;
}

export const canUndo = async (): Promise<boolean> => { const u = await lastImport(); return u.steps.length + u.words.length > 0; };

/** Takes the last import back: new items go to Trash, changed ones are as before, cards made from it go too. */
export async function undoImport(): Promise<void> {
  const { steps, words } = await lastImport();
  for (const id of words) await removeCard(id);
  const cards = await listCards();
  for (const step of steps) {
    const added = new Set(step.added);
    await write((d) => d.transaction("rw", [...PAGE_TABLES(d), d.kept], async () => {
      for (const h of await d.highlights.bulkGet(step.added)) {
        if (!h || h.deleted) continue;
        await d.highlights.put({ ...h, deleted: true, updatedAt: stamp(h.updatedAt) });
        await queue(d, "highlights", h.id);
      }
      const row = await d.docs.get(step.docId);
      if (!step.before || !row) return;
      const { before } = step;
      if ((await wholeDoc(d, row)).html === step.after) await rewritePage(d, row, before.html, before.text);
      for (const old of before.highlights) {
        const h = await d.highlights.get(old.id);
        if (!h || h.deleted || (h.text === old.text && h.note === old.note)) continue;
        await d.highlights.put(normalizeHighlight({ ...h, start: old.start, end: old.end, text: old.text, prefix: old.prefix, suffix: old.suffix, note: old.note, updatedAt: stamp(h.updatedAt) }));
        await queue(d, "highlights", h.id);
      }
    }));
    if (step.before) await keep(step.docId, BRING, "", step.before.record);
    else await removeKept(`${step.docId}:${BRING}:`);
    if (!step.before || step.before.removed) await removeDoc(step.docId);
    for (const c of cards) if (c.highlightId && added.has(c.highlightId)) await removeCard(c.id);
  }
  await write((d) => d.meta.delete(UNDO));
}

/** Saved words become word cards; a word that has a card already is left out. Call after saveBooks, which starts the undo. */
export async function saveWords(words: SavedWord[]): Promise<number> {
  const have = new Set((await listCards()).filter((c) => c.kind === "word").map((c) => same(c.front)));
  const fresh = words.filter((w) => !have.has(same(w.word)) && !!have.add(same(w.word)));
  if (fresh.length) {
    const cards = await addCards(fresh.map((w) => ({ kind: "word", front: w.word, back: "", context: w.book ? `From “${w.book}”.` : "", source: "auto" })));
    await remember({ ...(await lastImport()), words: cards.map((c) => c.id) });
  }
  return fresh.length;
}
