// Taking the last import back. Only what the import made and nobody has touched since goes: a highlight, note, tag
// or card that was changed or added later stays, with what it hangs on.
import { wholeDoc } from "../content";
import { db } from "../db";
import { normalizeHighlight, queue, quotedHighlightIds, removeDoc, stamp, write } from "../repo";
import { allTasks, keep, listCards, removeCard } from "../study";
import type { Card, Doc, Highlight } from "../types";
import { renderBook } from "./book";
import type { Stored } from "./match";
import { MADE } from "./ids";
import { words } from "./mend";
import { moveHighlights, MOVE_TABLES, spotsIn } from "./move";
import { PAGE_TABLES, rewritePage } from "./page";
import { BRING, broughtOf, lastImport, summaryOf, UNDO, WENT, type Brought, type UndoStep, type Wrote } from "./save";
import { same } from "./text";

/** A card as it was made: by us, never answered, paused or written in. */
const untouched = (c: Card) => c.source === "auto" && !c.reviews && !c.suspended && c.updatedAt - c.created < 2000;

/** What "Undo" would take away, or null when there is nothing to take back. */
export async function lastImportSaid(): Promise<{ titles: string[]; highlights: number; words: number; when: number } | null> {
  const { steps, words, when = 0 } = await lastImport();
  if (!steps.length && !words.length) return null;
  const docs = await db().docs.bulkGet(steps.map((s) => s.docId));
  return { titles: docs.flatMap((d) => (d ? [d.title] : [])), highlights: steps.reduce((n, s) => n + s.added.length, 0), words: words.length, when };
}

export interface Undone {
  /** Highlights and word cards that stayed because something was done with them since. */
  highlights: number;
  words: number;
  /** Notes changed since, which stayed as they are. */
  notes: number;
  /** Items that stayed in the library for what was added to them. */
  items: string[];
}

const changedSince = (h: Highlight, w: Wrote | undefined, here: boolean): boolean => !!w && (
  h.note !== w.note || h.color !== w.color || (here && h.text !== w.text) || (h.tags ?? []).join("\n") !== (w.tags ?? []).join("\n"));

/** What the import wrote on each highlight it made. Older versions didn't note it, but the record says it. */
function written(step: UndoStep, record: Brought | undefined): Record<string, Wrote> {
  if (step.wrote) return step.wrote;
  return Object.fromEntries((record?.marks ?? []).flatMap((m) => (m.hl ? [[m.hl, { note: m.note, color: m.color || "yellow", text: m.text }]] : [])));
}

/** How older versions noted what was changed. Their notes can't be told from the person's, so none are put back. */
function changedBefore(step: UndoStep, record: Brought | undefined) {
  if (step.changed) return step.changed;
  const now = new Map((record?.marks ?? []).map((m) => [m.hl, m.text]));
  return (step.before?.highlights ?? []).flatMap((h) => {
    const text = now.get(h.id);
    return text && text !== h.text ? [{ id: h.id, before: h, after: { text, note: h.note } }] : [];
  });
}

/**
 * What is remembered of an item once this import is taken back: all that another device has brought since stays, and
 * what this import added or changed is as it was before, unless its highlight stays.
 */
function remembered(now: Stored[], step: UndoStep, then: Stored[], stays: Set<string>, gone: Set<string>): Stored[] {
  const name = (m: Stored) => m.hl ?? JSON.stringify([m.kind, m.text, m.note, m.place, m.range]);
  // What the import left begins with what was there before, in the same order.
  const made = new Map((step.made ?? []).map((m, i) => [name(m), { left: m, before: then[i] }]));
  return now.flatMap((m) => {
    const known = made.get(name(m));
    if (!known) return gone.has(m.hl!) ? [] : [m];
    const { left, before } = known;
    if (!before) return stays.has(m.hl!) ? [m] : [];
    // Words that had been kept back, and have a highlight now that something was done with.
    if (!before.hl && stays.has(m.hl!)) return [m];
    const asLeft = m.text === left.text && m.note === left.note;
    return [asLeft || (!before.hl && gone.has(m.hl!)) ? before : m];
  });
}

async function undoStep(step: UndoStep, mine: Set<string>, when: number, out: Undone): Promise<void> {
  const [cards, tasks, quoted, record] = [await listCards(), await allTasks(), await quotedHighlightIds(), await broughtOf(step.docId)];
  const wrote = written(step, record), changed = changedBefore(step, record);
  const then = step.before?.record;
  const gone = new Set<string>();
  let marks = record?.marks ?? [], remove = false, inTrash = false;
  const asBefore = () => !!then && JSON.stringify(marks) === JSON.stringify(then.marks);

  await write((d) => d.transaction("rw", [...new Set([...PAGE_TABLES(d), ...MOVE_TABLES(d), d.kept, d.notes])], async () => {
    const row = await d.docs.get(step.docId);
    const rows = (await d.highlights.bulkGet(step.added)).filter((h): h is Highlight => !!h && !h.deleted);
    const earlier = new Set((then?.marks ?? []).map((m) => m.hl)), added = new Set(step.added);
    const own = (await d.highlights.where("docId").equals(step.docId).toArray()).filter((h) => !h.deleted && !added.has(h.id) && !earlier.has(h.id));
    const made = new Map<string, Card[]>(), acted = new Set(tasks.map((t) => t.highlightId));
    for (const c of cards) { const l = made.get(c.highlightId); if (l) l.push(c); else made.set(c.highlightId, [c]); }
    const stays = new Set(rows.filter((h) => {
      const here = h.docId === step.docId;
      const hanging = made.get(h.id) ?? [];
      return changedSince(h, wrote[h.id], here) || quoted.has(h.id) || acted.has(h.id)
        || hanging.some((c) => !mine.has(c.id) || !untouched(c))
        // A highlight of the person's own on the same words hangs on them.
        || (here && own.some((o) => o.start < h.end && h.start < o.end));
    }).map((h) => h.id));
    out.highlights += stays.size;
    const goes = rows.filter((h) => !stays.has(h.id));
    for (const h of goes) gone.add(h.id);
    inTrash = !!row?.deleted;

    // A new item goes to Trash whole when nothing of the person's is on it. One brought back from Trash goes back,
    // unless something came to it since: from the person, or from another device.
    const back = !!step.before?.removed;
    const theirs = back && !!step.made && remembered(marks, step, [], stays, gone).length > 0;
    const stayed = !!row && !row.deleted && (back ? theirs || stays.size > 0 || own.some((h) => h.id.startsWith(MADE) || h.created > when)
      : !step.before && (stays.size > 0 || own.length > 0 || !!row.tags?.length
      || (await d.notes.where("docId").equals(step.docId).toArray()).some((n) => !n.deleted)
      || cards.some((c) => c.docId === step.docId && !gone.has(c.highlightId))
      || tasks.some((t) => t.docId === step.docId)
      || (await d.bookmarks.where("docId").equals(step.docId).toArray()).some((b) => !b.deleted)));
    if (stayed) out.items.push(row!.title);
    remove = !stayed && (!step.before || back);
    // What was in Trash before isn't in an item that stays.
    marks = remembered(marks, step, stayed ? [] : then?.marks ?? [], stays, gone);

    // Taken out of the text first, so that the item in Trash is as it was, and comes back whole.
    const inABook = remove && record ? goes.filter((h) => h.docId !== step.docId) : [];
    const moved = new Map<string, Highlight>();
    if (inABook.length) {
      const spot = spotsIn(await wholeText(d, step.docId), record!.marks, record!.source);
      for (const h of await moveHighlights(d, inABook.map((h) => [h, spot(h.id)]), step.docId)) moved.set(h.id, h);
    }
    for (const h of goes) {
      const back = moved.get(h.id) ?? h;
      // What was part of the item before it was removed, or is all of a new one, comes back with it.
      await d.highlights.put({ ...back, deleted: true, updatedAt: stamp(back.updatedAt), ...(remove && (!step.before || earlier.has(h.id)) ? { [WENT]: true } : {}) });
      await queue(d, "highlights", h.id);
    }
    if (!row) return;

    const notes = new Set<string>();
    for (const c of changed) {
      const h = await d.highlights.get(c.id);
      if (!h || h.deleted) continue;
      const text = h.docId === step.docId && h.text === c.after.text && c.before.text !== c.after.text;
      const note = h.note === c.after.note && c.before.note !== c.after.note;
      if (h.note !== c.after.note && h.note !== c.before.note) notes.add(h.id);
      if (!text && !note) continue;
      const { start, end, text: words, prefix, suffix } = c.before;
      await d.highlights.put(normalizeHighlight({ ...h, ...(text ? { start, end, text: words, prefix, suffix } : {}), note: note ? c.before.note : h.note, updatedAt: stamp(h.updatedAt) }));
      await queue(d, "highlights", h.id);
    }
    out.notes += notes.size;

    // The page and what is remembered about it: as before, with what stayed.
    if (!record || (remove && !step.before)) return;
    const was = (await wholeDoc(d, row)).html;
    // A page that sync has made again from all that is remembered is still the import's to take back.
    if (was !== step.after && words(was) !== words(renderBook(record.marks, record.source, record.url).html)) return;
    const page = step.before && asBefore() ? step.before : renderBook(marks, record.source, record.url);
    const now = await d.docs.get(step.docId) as Doc;
    const patch: Partial<Doc> = {
      ...(now.summary === summaryOf(record.marks, record.source) ? { summary: summaryOf(marks, record.source) } : {}),
      ...(step.before?.title && now.title === step.title ? { title: step.before.title } : {}),
    };
    await rewritePage(d, now, page.html, page.text, patch);
  }));

  if (record) {
    const next: Brought = remove && !step.before ? { ...record, undone: true }
      : asBefore() ? then! : { ...record, marks };
    await keep(step.docId, BRING, "", next);
  }
  // Writing on a page takes it out of Trash: what was there, or is to go there, goes (back).
  if (remove || inTrash) await removeDoc(step.docId);
  for (const c of cards) if (mine.has(c.id) && gone.has(c.highlightId)) await removeCard(c.id);
}

const wholeText = async (d: ReturnType<typeof db>, docId: string): Promise<string> => {
  const row = await d.docs.get(docId);
  return row ? new DOMParser().parseFromString((await wholeDoc(d, row)).html, "text/html").body.textContent ?? "" : "";
};

/** Takes the last import back. Says what stayed. */
export async function undoImport(): Promise<Undone> {
  const { steps, words, cards: made = [], when = 0 } = await lastImport();
  const out: Undone = { highlights: 0, words: 0, notes: 0, items: [] };
  const cards = await listCards();
  for (const id of words) {
    const c = cards.find((x) => x.id === id);
    if (c && untouched(c)) await removeCard(id);
    else if (c) out.words++;
  }
  for (const step of steps) await undoStep(step, new Set(made), when, out);
  await write((d) => d.meta.delete(UNDO));
  return out;
}
