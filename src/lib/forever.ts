// Deleting for good. The words, the files and every earlier copy go from this device; what stays is a marker that
// tells the other devices to do the same. One step for the library itself, so it happens whole or not at all.
// The rule: only what the person chose is erased. This device leaves one marker for each row it holds and counted;
// another device erases the rows it gets a marker for, and nothing because of an item's marker.
import { db, mapStorageError, notifyLocalWrite, withRoom, assertCurrentVersion, type ReaderDB, type SyncTable } from "./db";
import { isGone } from "./gone";
import { grantKey } from "./hermesGrants";
import { experimentPrefix } from "./experiments";
import { goalOutcomeKey } from "./goalOutcome";
import { normalizeRow } from "./normalizeRow";
import { bumpDocsRev, queue } from "./repo";
import { forgetUnsaved, keptIds, readUnsaved } from "./unsavedNotes";
import type { TrashTable } from "./trash";

export interface Target { table: TrashTable; id: string }

/** The tables whose rows belong to one item. */
const OF_ITEM = ["highlights", "notes", "cards", "tasks", "bookmarks", "kept"] as const;
/** What a highlight's colour made of it: these ids go with the highlight. */
const MADE = [["cards", "card"], ["cards", "word"], ["tasks", "task"]] as const;

export const eraseTables = (d: ReaderDB) =>
  [d.docs, d.contents, d.notes, d.highlights, d.cards, d.tasks, d.bookmarks, d.positions, d.sessions, d.kept, d.files, d.revisions, d.dictations, d.outbox, d.meta];

const rows = (d: ReaderDB, table: SyncTable) => d[table] as unknown as { get(id: string): Promise<any>; put(row: unknown): Promise<unknown> };

// Said outright as well: a field a marker didn't mention would be filled in again from what an older version holds.
const UNSAID: Partial<Record<SyncTable, object>> = {
  docs: { goal: "", lang: "", aiSummary: "" },
  highlights: { section: "", words: "", tags: [] },
  positions: { by: "", other: null, restart: false },
};

/**
 * The marker: the row with every field empty. Its id and the time are all it says. A lock against AI stays:
 * words copied into the person's own notes are still held back by it. `of` is the item a row was erased along
 * with: another device weighs that against what it knows of the row and the item.
 */
export function markerOf(table: SyncTable, id: string, updatedAt: number, noAi?: unknown, of?: unknown) {
  const key = table === "positions" ? { docId: id } : { id };
  return { ...normalizeRow(table, { ...key, updatedAt }), ...UNSAID[table], deleted: true, gone: true, updatedAt, ...(noAi ? { noAi: true } : {}), ...(typeof of === "string" && of ? { of } : {}) };
}

/** What this device holds of a row beside the row itself: its earlier versions and what was dictated into it. */
export async function forgetEarlier(d: ReaderDB, table: SyncTable, id: string): Promise<void> {
  await d.revisions.where("[table+rowId]").equals([table, id]).delete();
  if (table === "notes") await d.dictations.where("noteId").equals(id).delete();
}

/** Puts a marker in a row's place, forgets its earlier versions and sends the marker. `of`: the item it goes along with. */
async function blank(d: ReaderDB, table: SyncTable, id: string, of?: string): Promise<void> {
  const old = await rows(d, table).get(id);
  await forgetEarlier(d, table, id);
  if (!old || isGone(old)) return;
  await rows(d, table).put(markerOf(table, id, Math.max(Date.now(), (old.updatedAt || 0) + 1), old.noAi, of));
  await queue(d, table, id);
}

/** What the map of ideas worked out from the item's words. */
async function forgetIdeas(d: ReaderDB, docId: string): Promise<void> {
  const holding = await d.kept.filter((k) => k.kind === "concepts" && !k.docId && k.key.startsWith("index:") && !!(k.data as Record<string, unknown> | null)?.[docId]).toArray();
  for (const row of holding) {
    const { [docId]: _, ...data } = row.data as Record<string, unknown>;
    await d.kept.put({ ...row, data, updatedAt: Math.max(Date.now(), row.updatedAt + 1) });
    await queue(d, "kept", row.id);
  }
}

/** A letter that waited to be let in was held whole under its sender, not under the item it became. */
async function forgetWaiting(d: ReaderDB, docId: string): Promise<void> {
  const rows = await d.kept.filter((k) => k.kind === "mail-waiting" && (k.data as { doc?: { id?: string } } | null)?.doc?.id === docId).primaryKeys();
  for (const id of rows) await blank(d, "kept", id as string);
}

/** What a followed source left on this device about the item: its text, and its line in the list, which stays put aside. */
async function forgetFeedItem(d: ReaderDB, docId: string): Promise<void> {
  await d.meta.delete(`loose:${docId}`);
  for (const row of await d.meta.where("key").startsWith("feed:").toArray()) {
    const state = row.value as { items?: { docId: string; key: string }[] };
    const mine = new Set(state.items?.filter((i) => i.docId === docId).map((i) => i.key));
    if (!mine.size) continue;
    const items = state.items!.map((i) => (mine.has(i.key) ? { ...i, title: "", summary: "", authors: [], hidden: true, saved: false } : i));
    await d.meta.put({ key: row.key, value: { ...state, items } });
    const textKey = `feedhtml:${row.key.slice("feed:".length)}`;
    const texts = (await d.meta.get(textKey))?.value as Record<string, string> | undefined;
    if (texts) await d.meta.put({ key: textKey, value: Object.fromEntries(Object.entries(texts).filter(([k]) => !mine.has(k))) });
  }
}

/** What this device made or was given for an item that isn't a row of its own: its text, files and what was worked out. */
export async function forgetItem(d: ReaderDB, docId: string): Promise<void> {
  await d.meta.delete(grantKey(docId));
  await d.meta.delete(goalOutcomeKey(docId));
  await d.meta.where("key").startsWith(experimentPrefix(docId)).delete();
  await d.contents.delete(docId);
  await d.files.delete(docId);
  // Under names of their own: sound made for it, a recording added to it, photos and what was read off its pages.
  for (const kind of ["sound", "audio", "ocr"]) await d.files.where("docId").startsWith(`${kind}:${docId}:`).delete();
  await forgetFeedItem(d, docId);
  await forgetIdeas(d, docId);
}

/**
 * Every row that belongs to an item, but not the item's own, and not the person's notes on it: a note that isn't
 * in Trash itself stays. `seen`: what was counted when the question was asked; anything that arrived since stays.
 */
async function eraseBelongings(d: ReaderDB, docId: string, seen?: Set<string>): Promise<void> {
  const notes = new Set((await d.notes.where("docId").equals(docId).toArray()).filter((n) => !n.deleted).map((n) => n.id));
  for (const table of OF_ITEM) {
    for (const id of await d[table].where("docId").equals(docId).primaryKeys() as string[]) {
      if (seen && (COUNTED as readonly string[]).includes(table) && !seen.has(`${table}:${id}`)) continue;
      if (table !== "notes" || !notes.has(id)) await blank(d, table, id, docId);
    }
  }
  if (await d.positions.get(docId)) await blank(d, "positions", docId, docId);
  // The minutes read still count; which item they were is forgotten.
  for (const s of await d.sessions.where("docId").equals(docId).toArray()) {
    await d.sessions.put({ ...s, docId: "", of: docId, updatedAt: Math.max(Date.now(), s.updatedAt + 1) } as typeof s);
    await queue(d, "sessions", s.id);
  }
  await forgetWaiting(d, docId);
  await forgetItem(d, docId);
}

async function erase(d: ReaderDB, { table, id }: Target, seen?: Set<string>): Promise<void> {
  if (table === "docs") await eraseBelongings(d, id, seen);
  if (table === "highlights") {
    for (const [t, kind] of MADE) if ((await rows(d, t).get(`${id}:${kind}`))?.deleted) await blank(d, t, `${id}:${kind}`);
  }
  await blank(d, table, id);
}

/** What is still in Trash of these is deleted for good. */
export async function deleteForGood(targets: Target[]): Promise<void> {
  const d = db(); assertCurrentVersion(d);
  const seen = counted.get(targets), docs = new Set<string>();
  try {
    await withRoom(d, () => d.transaction("rw", eraseTables(d), async () => {
      for (const target of targets) {
        if (!(await rows(d, target.table).get(target.id))?.deleted) continue;
        if (target.table === "docs") docs.add(target.id);
        await erase(d, target, seen);
      }
      await bumpDocsRev(d);
    }));
  } catch (e) { throw mapStorageError(e); }
  notifyLocalWrite();
  await forgetLeftOvers(d, docs);
  await clearCopies();
}

/** The copies outside the library's own rows: the snapshots on this device, the kept pictures and this browser's storage. */
export async function clearCopies(): Promise<void> {
  const { stripSnapshots } = await import("./recovery");
  const docs = await stripSnapshots();
  if (typeof caches !== "undefined") await (await import("./pictures")).removePictures(docs, true);
}

/**
 * A reading goal, words that couldn't be saved and words typed in a sheet, of what the person just deleted here.
 * Only here: on another device these are words nobody chose.
 */
async function forgetLeftOvers(d: ReaderDB, docs: Set<string>): Promise<void> {
  if (typeof localStorage === "undefined") return;
  const erased = new Set(docs);
  for (const row of await d.highlights.filter((h) => isGone(h)).primaryKeys()) erased.add(row);
  const notes = await d.notes.toArray(), live = new Set(notes.filter((n) => !n.deleted).map((n) => n.id));
  for (const note of notes) if (isGone(note)) erased.add(note.id);
  for (const id of keptIds()) if (erased.has(id) || (!live.has(id) && erased.has(readUnsaved(id)?.docId ?? ""))) forgetUnsaved(id);
  for (const key of Object.keys(localStorage)) {
    // The names are made of ids: `reader:typed:<item>:card:<highlight>`. An item that only lost its own text keeps none.
    const parts = /^reader:(goal|typed):(.*)$/.exec(key)?.[2].split(":");
    if (parts?.some((part) => erased.has(part))) localStorage.removeItem(key);
  }
}

export interface Loss { names: string[]; items: number; highlights: number; /** Saved words, which aren't counted with the highlights. */ words?: number; notes: number; cards: number; actions: number; /** The person's notes on these items, which stay. */ stays?: number; /** There are files a backup wouldn't hold. */ files?: boolean }

const nameOf = (row: any) => row.title || row.front || row.text?.slice(0, 80) || "Untitled";

const COUNTED = ["highlights", "notes", "cards", "tasks"] as const;
/** What each question counted, for the answer to it: a row that arrives while it is open was never chosen. */
const counted = new WeakMap<Target[], Set<string>>();

/** What would go, to be named before the question is asked. */
export async function whatGoes(targets: Target[]): Promise<Loss> {
  const d = db();
  const found = { docs: new Set<string>(), highlights: new Set<string>(), notes: new Set<string>(), cards: new Set<string>(), tasks: new Set<string>() };
  const names: string[] = [], stays = new Set<string>();
  let files = false;
  for (const { table, id } of targets) {
    const row = await rows(d, table).get(id);
    if (!row?.deleted) continue;
    names.push(nameOf(row));
    found[table].add(id);
    if (table === "docs") {
      for (const t of ["highlights", "notes", "cards", "tasks"] as const) {
        for (const x of await d[t].where("docId").equals(id).toArray()) {
          if (isGone(x)) continue;
          if (t === "notes" && !x.deleted) stays.add(x.id);
          else found[t].add(x.id);
        }
      }
      files ||= !!(await d.files.where("docId").equals(id).count())
        || !!(await d.files.where("docId").startsWith(`audio:${id}:`).count()) || !!(await d.files.where("docId").startsWith(`ocr:${id}:img:`).count());
    }
    if (table === "highlights") {
      for (const [t, kind] of MADE) if ((await rows(d, t).get(`${id}:${kind}`))?.deleted) found[t].add(`${id}:${kind}`);
    }
  }
  counted.set(targets, new Set(COUNTED.flatMap((t) => [...found[t], ...(t === "notes" ? stays : [])].map((id) => `${t}:${id}`))));
  const words = (await d.highlights.bulkGet([...found.highlights])).filter((h) => h?.lookup).length;
  return { names, items: found.docs.size, highlights: found.highlights.size - words, ...(words ? { words } : {}), notes: found.notes.size, cards: found.cards.size, actions: found.tasks.size, stays: stays.size, files };
}
