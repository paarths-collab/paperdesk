// Saving what was brought in: one item per book, a real highlight for each quote, and a record of what came, so
// that the same file next month adds only what is new. What the import did is noted, so that it can be taken back.
import { wholeDoc } from "../content";
import { db } from "../db";
import { guessLanguage } from "../import/language";
import { countWords } from "../extract/text";
import { startWork } from "../import/steps";
import { plainColor } from "../meanings";
import { safetySnapshot } from "../recovery";
import { getSettings, normalizeHighlight, queue, saveDoc, stamp, write } from "../repo";
import { addCards, keep, listCards } from "../study";
import type { Doc, Highlight } from "../types";
import { counted, renderBook, type Anchor } from "./book";
import { highlightId, itemId } from "./ids";
import { alike, bookKey, keyOf, mergeMarks, sameBook, type Merged, type Stored } from "./match";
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
  /** The book in the library the highlights were last put into, and the marks that went there. */
  into?: { docId: string; marks: string[] };
  /** The import that made it was taken back: the same file is new again. */
  undone?: boolean;
}

export const BRING = "bring";
/** On a highlight removed by undoing the import that made its item: it comes back when the item does. */
export const WENT = "wentWithImport";

export interface Plan {
  book: BookIn;
  keys: string[];
  title: string;
  /** The item this book already is, if it was brought in before. */
  known?: { doc: Doc; record: Brought; removed: boolean };
  merged: Merged;
  /** An item that may be this book: only the person can tell. */
  maybe?: { title: string; key: string };
}

interface Kept { docId: string; data: Brought }
export async function records(): Promise<Kept[]> {
  const rows = await db().kept.filter((k) => k.kind === BRING && !k.deleted).toArray();
  return rows.map((k) => ({ docId: k.docId, data: k.data as Brought }));
}

export const broughtOf = async (docId: string): Promise<Brought | undefined> => (await records()).find((r) => r.docId === docId)?.data;

/** A record's keys. One saved long ago says no whole title, so the item's own title speaks for it where it can. */
export function keysOf(record: Brought, doc: Pick<Doc, "title" | "author">): string[] {
  const own = bookKey(doc.title, doc.author).split("|");
  return record.keys.map((k) => (!k.startsWith("@") && k.split("|").length === 2 && k.split("|")[0] === own[0] ? `${k}|${own[2]}` : k));
}

const oldKey = (k: string) => !k.startsWith("@") && k.split("|").length === 2;
/** Most of the file's words are in this record already. */
function holds(record: Brought, book: BookIn): boolean {
  const words = new Set(record.marks.map((m) => same(m.text)));
  const ids = new Set(record.marks.flatMap((m) => (m.id ? [m.id] : [])));
  const marks = book.marks.filter((m) => m.text || m.id);
  return marks.filter((m) => (m.id && ids.has(m.id)) || (m.text && words.has(same(m.text)))).length * 2 > marks.length;
}

function isThis(record: Brought, doc: Doc, book: BookIn, keys: string[]): boolean {
  const theirs = keysOf(record, doc);
  const byTitle = () => theirs.some((k) => keys.some((mine) => sameBook(k, mine)));
  if (book.key) {
    if (theirs.some((k) => k.startsWith("@"))) return theirs.some((k) => keys.includes(k));
    // Saved before pages and papers were told apart by their address: the address or the words say which it was.
    const titled = bookKey(book.title, book.author);
    return (!!book.url && record.url === book.url) || holds(record, book) || (!book.url && !record.url && theirs.some((k) => sameBook(k, titled)));
  }
  // Volumes of a series that an old import joined: still the same item, so that nothing comes in twice.
  return byTitle() || (record.keys.some(oldKey) && theirs.some((k) => keys.some((mine) => k.split("|")[0] === mine.split("|")[0])) && holds(record, book));
}

/** Two web pages with one title are told apart by their site, and by the page when the site is one too. */
function withSite(title: string, book: BookIn, taken: { title: string; url: string }[]): string {
  const twins = taken.filter((t) => same(t.title) === same(title) && t.url !== book.url);
  if (!book.key || !book.url || !twins.length) return title;
  try {
    const u = new URL(book.url), host = u.hostname.replace(/^www\./, "");
    const sameSite = twins.some((t) => t.url.includes(`//${u.hostname}`));
    return `${title} (${sameSite ? `${host}${u.pathname.replace(/\/$/, "")}` : host})`;
  } catch { return title; }
}

/** What saving these books would do. `extra` holds, per book, the keys of books joined into it. */
export async function planBooks(books: BookIn[], extra: string[][] = []): Promise<Plan[]> {
  const all = await records();
  const docs = new Map((await db().docs.bulkGet(all.map((r) => r.docId))).flatMap((d) => (d ? [[d.id, d] as const] : [])));
  const work = startWork();
  const plans: Plan[] = [], byItem = new Map<string, Plan>();
  const taken = all.flatMap((r) => (docs.get(r.docId)?.deleted === false ? [{ title: docs.get(r.docId)!.title, url: r.data.url }] : []));
  for (const [i, book] of books.entries()) {
    await work.step();
    const keys = [...new Set([keyOf(book), ...(extra[i] ?? [])])];
    const ofSource = all.filter((r) => r.data.source === book.source && docs.has(r.docId));
    const found = ofSource.filter((r) => isThis(r.data, docs.get(r.docId)!, book, keys));
    // A copy that is still in the library counts before one in Trash.
    const hit = found.find((r) => !docs.get(r.docId)!.deleted) ?? found[0];
    const known = hit && { doc: docs.get(hit.docId)!, record: hit.data, removed: docs.get(hit.docId)!.deleted };
    // Two names that are one item here: one plan, or the second save would undo the first.
    const other = hit && byItem.get(hit.docId);
    if (other) {
      other.book = { ...other.book, marks: mergeMarks(other.book.marks, book.marks).marks };
      other.keys = [...new Set([...other.keys, ...keys])];
      other.merged = mergeMarks(hit.data.marks, other.book.marks);
      continue;
    }
    const title = known ? known.doc.title : withSite(book.title, book, taken);
    const plan: Plan = { book, keys, title, known, merged: mergeMarks(known?.record.marks ?? [], book.marks) };
    if (!known) {
      taken.push({ title: book.title, url: book.url });
      const near = ofSource.find((r) => !docs.get(r.docId)!.deleted && keysOf(r.data, docs.get(r.docId)!).some((k) => alike(k, keys[0])));
      if (near) plan.maybe = { title: docs.get(near.docId)!.title, key: keysOf(near.data, docs.get(near.docId)!).find((k) => alike(k, keys[0]))! };
    } else byItem.set(hit.docId, plan);
    plans.push(plan);
  }
  return plans;
}

export const changes = (p: Plan): number => p.merged.added.length + p.merged.grown.length + p.merged.noted.length;

/** A highlight as the import wrote it: while it is still like this, nobody has touched it. */
export interface Wrote { note: string; color: string; text: string; tags?: string[] }
type Spot = Pick<Highlight, "start" | "end" | "text" | "prefix" | "suffix">;
/** A highlight that was there before and that the import changed. */
export interface Changed { id: string; before: Spot & { note: string }; after: { text: string; note: string } }

export interface UndoStep {
  docId: string;
  /** Highlights made by this import. */
  added: string[];
  /** The marks as this import left them, to tell its own from what another device brings later. */
  made?: Stored[];
  wrote?: Record<string, Wrote>;
  changed?: Changed[];
  /** For an item that was there before: how it was. `highlights` is how older versions noted the changes. */
  before?: { html: string; text: string; title?: string; record: Brought; removed: boolean; highlights?: Highlight[] };
  /** The text and title as this import left them: undo leaves what has changed since alone. */
  after: string;
  title?: string;
}
/** The last import, for "Undo this import" (kept on this device only). */
export interface Undo { steps: UndoStep[]; words: string[]; cards?: string[]; when?: number }
export const UNDO = "bringUndo";
export const lastImport = async (): Promise<Undo> => ((await db().meta.get(UNDO))?.value as Undo | undefined) ?? { steps: [], words: [] };
export const remember = (value: Undo) => write((d) => d.meta.put({ key: UNDO, value }));

const highlightRow = (docId: string, a: Anchor, plain: string, now: number): Highlight => normalizeHighlight({
  id: a.mark.hl, docId, color: a.mark.color || plain, note: a.mark.note, start: a.start, end: a.end, text: a.text,
  // A date the file doesn't give stays unknown (0): it is never today.
  prefix: a.prefix, suffix: a.suffix, section: a.section, created: a.mark.created, updatedAt: now,
  ...(a.mark.tags?.length ? { tags: a.mark.tags } : {}),
});

const wroteOf = (rows: Highlight[]): Record<string, Wrote> => Object.fromEntries(rows.map((h) => [h.id, { note: h.note, color: h.color, text: h.text, tags: h.tags }]));

/** Writes highlights all at once: thousands of them, one by one, would take minutes. */
async function putHighlights(rows: Highlight[]): Promise<void> {
  if (!rows.length) return;
  await write((d) => d.transaction("rw", d.highlights, d.outbox, async () => {
    await d.highlights.bulkPut(rows);
    await Promise.all(rows.map((h) => queue(d, "highlights", h.id)));
  }));
}

/** Gives new marks the ids of their highlights. An id that was used before stays with what used it. */
async function name(docId: string, marks: Stored[]): Promise<void> {
  const ids = marks.map((m) => highlightId(docId, m));
  const used = new Set((await db().highlights.bulkGet(ids)).flatMap((h) => (h ? [h.id] : [])));
  marks.forEach((m, i) => {
    m.hl = used.has(ids[i]) ? crypto.randomUUID() : ids[i];
    used.add(m.hl);
  });
}

export const summaryOf = (marks: Stored[], source: Source) => `${counted(marks)} from ${SOURCE_NAMES[source]}.`;

/**
 * Whether a summary is still one that an import wrote. Its numbers may be behind what is remembered, when another
 * device has added to that since.
 */
export const importWrote = (summary: string, source: Source): boolean =>
  /^(?:Nothing marked|[\d,]+ (?:highlight|note)s?(?: and [\d,]+ notes?)?) from /.test(summary) && summary.endsWith(` from ${SOURCE_NAMES[source]}.`);

/** A turn for the page between the heavier steps of a book with thousands of marks. */
const breathe = () => new Promise<void>((done) => setTimeout(done));

async function addItem(p: Plan, plain: string): Promise<UndoStep> {
  const { source, url, author } = p.book, now = Date.now();
  const marks = p.merged.marks;
  const page = renderBook(marks, source, url);
  await breathe();
  const made = itemId(source, p.keys[0]);
  // A removed copy without a record of its own comes back under its old name, so the id is the saved one.
  const { id } = await saveDoc({
    ...((await db().docs.get(made)) ? {} : { id: made }),
    kind: "book", title: p.title.trim() || p.book.title, author, siteName: SOURCE_NAMES[source], url, sourceKey: `highlights:${source}:${p.keys[0]}`,
    html: page.html, text: page.text, words: countWords(page.text), leadImage: "", published: "", summary: summaryOf(marks, source),
    genre: "General", tags: [], userSet: {}, previewOnly: false, extractor: source, lang: p.book.lang || guessLanguage(marks.map((m) => m.text).join(" ")),
  });
  await breathe();
  await name(id, page.anchors.map((a) => a.mark));
  const rows = page.anchors.map((a) => highlightRow(id, a, plain, now));
  await breathe();
  await putHighlights(rows);
  await keep(id, BRING, "", { source, url, keys: p.keys, marks } satisfies Brought);
  return { docId: id, added: rows.map((h) => h.id), made: marks, wrote: wroteOf(rows), after: page.html };
}

/** Highlights that left with the item when its import was undone come back with it. */
async function revive(docId: string): Promise<Highlight[]> {
  const gone = (await db().highlights.where("docId").equals(docId).toArray()).filter((h) => h.deleted && (h as unknown as Record<string, unknown>)[WENT]);
  const rows = gone.map((h) => {
    const row = { ...h, deleted: false, updatedAt: stamp(h.updatedAt) };
    delete (row as unknown as Record<string, unknown>)[WENT];
    return row;
  });
  await putHighlights(rows);
  return rows;
}

async function updateItem(p: Plan, plain: string): Promise<UndoStep> {
  const { doc, record: kept, removed } = p.known!, now = Date.now();
  const { undone: _, ...record } = kept;
  const marks = p.merged.marks, added = new Set(p.merged.added);
  // A mark that had no words until now gets its highlight with them.
  for (const m of p.merged.grown) if (m.text && !m.hl) added.add(m);
  const back = removed ? await revive(doc.id) : [];
  await name(doc.id, [...added].filter((m) => m.text));
  const url = record.url || p.book.url;
  const page = renderBook(marks, record.source, url);
  const fresh = page.anchors.filter((a) => added.has(a.mark)).map((a) => highlightRow(doc.id, a, plain, now));
  const changed: Changed[] = [];
  const step: UndoStep = { docId: doc.id, added: [...back, ...fresh].map((h) => h.id), made: marks, wrote: wroteOf([...back, ...fresh]), changed, after: page.html };

  await write((d) => d.transaction("rw", [...PAGE_TABLES(d), d.kept], async () => {
    const row = (await d.docs.get(doc.id))!;
    const was = await wholeDoc(d, row);
    step.before = { html: was.html, text: was.text, title: row.title, record: kept, removed };
    const old = new Map((await d.highlights.where("docId").equals(doc.id).toArray()).map((h) => [h.id, h]));
    const patch: Partial<Doc> = importWrote(was.summary, record.source) ? { summary: summaryOf(marks, record.source) } : {};
    step.title = p.title.trim() || row.title;
    await rewritePage(d, row, page.html, page.text, { ...patch, title: step.title });
    // Longer words reach only highlights the person has left as they were; a new note never replaces their own.
    const known = new Map(record.marks.flatMap((m) => (m.hl ? [[m.hl, m] as const] : [])));
    const at = new Map(page.anchors.flatMap((a) => (a.mark.hl ? [[a.mark.hl, a] as const] : [])));
    for (const m of marks) {
      const then = m.hl ? known.get(m.hl) : undefined;
      const h = then && (await d.highlights.get(m.hl!));
      if (!then || !h || h.deleted) continue;
      const a = at.get(h.id);
      // One that was put into the book keeps the book's words; a note still reaches it there.
      const text = !!a && h.docId === doc.id && h.text === then.text && a.text !== then.text;
      const note = m.note === then.note || h.note.includes(m.note) ? h.note : h.note === then.note || !h.note ? m.note : `${h.note}\n${m.note}`;
      if (!text && note === h.note) continue;
      const next = normalizeHighlight({ ...h, ...(text ? { start: a!.start, end: a!.end, text: a!.text, prefix: a!.prefix, suffix: a!.suffix } : {}), note, updatedAt: stamp(h.updatedAt) });
      const { start, end, text: words, prefix, suffix, note: mine } = old.get(h.id) ?? h;
      changed.push({ id: h.id, before: { start, end, text: words, prefix, suffix, note: mine }, after: { text: next.text, note: next.note } });
      await d.highlights.put(next);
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
  const settings = await getSettings();
  // A colour the file doesn't give means nothing, so it gets one that stands for nothing, where there is one.
  const plain = plainColor(settings.meanings, settings.colors) ?? "yellow";
  const out: Saved = { docIds: [], highlights: 0, warning };
  const steps: UndoStep[] = [];
  try {
    for (const [i, p] of work.entries()) {
      onBook?.(i);
      const step = p.known ? await updateItem(p, plain) : await addItem(p, plain);
      steps.push(step);
      out.docIds.push(step.docId);
      out.highlights += step.added.length;
      await breathe();
    }
  } finally {
    // Also when it stopped halfway: what did arrive can still be taken back.
    await remember({ steps, words: [], when: Date.now() });
  }
  return out;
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
