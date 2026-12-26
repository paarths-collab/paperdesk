import { type ReaderDB, type OutboxEntry, outboxVersion } from "./db";
import { keepRevision } from "./recovery";
import { isGone } from "./gone";
import { clearCopies, eraseBelongings, eraseTables, markerOf } from "./forever";
import { bumpDocsRev, queue, shareOwnDaily, showReading, usualShared, withReading } from "./repo";
import { APART_FROM, lightDoc, putDoc, wholeDoc } from "./content";
import { normalizeRow } from "./normalizeRow";
import { shows } from "./clashes";
import { hashes, identical, joinRows, keepUnsaid, sameRow, type Hashes } from "./joinRows";
import { packRow, TooLarge, unpackRow } from "./wire";
import { BASE_COLLECTIONS, COLLECTIONS, MAX_BATCH, MAX_PAYLOAD, tablesIn, validItem, validNumber, type Change, type Collection, type Page, type Receipt, type Write, type SyncRequest } from "./syncProtocol";
import type { Doc } from "./types";

export type Transport = (request: SyncRequest) => Promise<unknown>;
const CURSOR = "sync:v1:cursor";
const versionKey = (key: string) => "sync:v1:row:" + key;
/**
 * How far this device has read. `has` lists the tables it has read up to `after`; a cursor from an older
 * version has no list and means the first five. When the server starts keeping more tables, `catchUp` reads
 * just those from the beginning, and then they join the list. `all` says that this version has read the whole
 * library from the start (false while it is at it).
 */
type Cursor = { library: string; after: number; has?: Collection[]; catchUp?: { tables: Collection[]; after: number }; all?: boolean };
/** What is known about one row: the server's revision, the push on its way, and a hash of each field the server has. */
type Version = { rev: number; sending?: string; base?: Hashes };
/** Rows too long to sync, by outbox key, with the version that was tried. They are tried again once they change. */
const TOO_LONG = "sync:v1:long";
const tooLong = async (d: ReaderDB): Promise<Record<string, string>> => (await d.meta.get(TOO_LONG))?.value as Record<string, string> ?? {};
const cursor = async (d: ReaderDB): Promise<Cursor> => {
  const c = (await d.meta.get(CURSOR))?.value as Cursor ?? { library: "", after: 0 };
  // A cursor from the former version, which dropped fields it didn't know ('Kept away from AI' among them):
  // everything is read once more from the start, page by page, to fill those in.
  return c.library && c.all === undefined ? { library: c.library, after: 0, has: c.has, all: false } : c;
};
/** Whether this device has read the whole library from the server with this version. */
export const readAll = async (d: ReaderDB): Promise<boolean> => (await cursor(d)).all === true;
const hasTables = (c: Cursor): Collection[] => c.has ?? [...BASE_COLLECTIONS];
const version = async (d: ReaderDB, key: string): Promise<Version> => (await d.meta.get(versionKey(key)))?.value as Version ?? { rev: 0 };
/** Items brought in from another reader whose memory of the import was just joined from two devices. */
const JOINED = "syncJoinedImports";
const joinedImports = async (d: ReaderDB): Promise<string[]> => ((await d.meta.get(JOINED))?.value as string[] | undefined) ?? [];

const tables = (d: ReaderDB) => [...new Set([d.meta, d.outbox, d.revisions, ...eraseTables(d), ...COLLECTIONS.map(name => d[name])])];
const invalid = () => new Error("Invalid sync response. Local changes are safe. Check your Paperdesk deployment.");

// Older installations may have rows with no pending write. Enrol every item
// once, in the same transaction as pinning the server's persistent library ID.
async function enroll(d: ReaderDB) {
  for (const table of COLLECTIONS) {
    const ids = await d[table].toCollection().primaryKeys();
    const existing = new Set(await d.outbox.where("table").equals(table).primaryKeys());
    await d.outbox.bulkPut(ids.filter(id => !existing.has(table + ":" + id)).map(id =>
      ({ key: table + ":" + id, table, id, v: outboxVersion() })));
  }
}

/** Where to read from next, after a page. */
function advance(start: Cursor, page: Page, after: number): Cursor {
  const keeps = tablesIn(page.collections);
  const { library } = page, had = hasTables(start);
  if (start.catchUp) {
    const { tables } = start.catchUp;
    // The server went back to an older version: leave the rest for when it keeps these tables again.
    if (!tables.every(t => keeps.includes(t))) return { library, after: start.after, has: had };
    return page.more ? { ...start, has: had, catchUp: { tables, after } } : { library, after: start.after, has: [...had, ...tables] };
  }
  const has = start.library ? had : keeps;
  const missing = page.more ? [] : keeps.filter(t => !has.includes(t));
  return { library, after, has, ...(missing.length ? { catchUp: { tables: missing, after: 0 } } : {}) };
}

/** A shared setting nobody has agreed on yet started as the usual one: that tells which device changed which entry. */
const usualBase = (table: Collection, row: any): Hashes | undefined =>
  table === "kept" && row.kind === "settings" ? hashes(table, { ...row, data: usualShared(row.key) }) : undefined;

async function pull(d: ReaderDB, send: Transport) {
  const start = await cursor(d);
  const page = await send({
    action: "pull", library: start.library, after: start.catchUp ? start.catchUp.after : start.after,
    collections: start.catchUp ? start.catchUp.tables : start.library ? hasTables(start) : [...COLLECTIONS],
  }) as Page;
  if (!page || typeof page.library !== "string" || !page.library || (start.library && start.library !== page.library) ||
      !Array.isArray(page.changes) || page.changes.length > MAX_BATCH || typeof page.more !== "boolean" || (page.more && !page.changes.length)) throw invalid();

  // Never run compression, network or other non-IndexedDB work inside a Dexie transaction.
  let after = start.catchUp ? start.catchUp.after : start.after;
  const incoming: { change: Change; raw: object; row: ReturnType<typeof normalizeRow>; has?: Hashes }[] = [];
  for (const change of page.changes) {
    if (!validItem(change) || !validNumber(change.rev) || change.rev <= after) throw invalid();
    after = change.rev;
    const raw = await unpackRow(change);
    // A marker stays as empty as it came: filling in the usual fields would make a row of it again.
    const row = isGone(raw) ? markerOf(change.table, change.id, raw.updatedAt, (raw as { noAi?: boolean }).noAi) : normalizeRow(change.table, raw);
    if ((change.table === "positions" ? (raw as { docId?: string }).docId : (raw as { id?: string }).id) !== change.id || !validNumber(raw.updatedAt)) throw invalid();
    if (change.table === "docs") delete row.apart; // only this device's own rows point to a text kept apart
    incoming.push({ change, raw, row, has: change.table === "positions" ? undefined : hashes(change.table, row) });
  }
  const moved = advance(start, page, after);
  const more = page.more || !!moved.catchUp;
  const next = { ...moved, all: start.all || !more };
  if (start.library && !incoming.length && JSON.stringify(next) === JSON.stringify(start)) return { more: false, conflicts: 0 };
  return d.transaction("rw", tables(d), async () => {
    const current = await cursor(d);
    if (JSON.stringify(current) !== JSON.stringify(start)) return { more: true, conflicts: 0 };
    if (!current.library) await enroll(d);
    let conflicts = 0, docsChanged = false;
    for (const { change, raw, row, has } of incoming) {
      const { table, id, rev, v } = change;
      const key = table + ":" + id;
      const base = await version(d, key);
      if (base.rev >= rev) {
        if (start.all === false && base.rev === rev && table !== "positions" && await fill(d, table, id, row, has!, base) && table === "docs") docsChanged = true;
        continue;
      }
      const pending = await d.outbox.get(key);
      const stored = await d[table].get(id);
      // A push may have reached the server even though its response never arrived.
      // Recognize our own write and leave any newer typing queued.
      const ours = pending && (pending.v === v || base.sending === v);
      await d.meta.put({ key: versionKey(key), value: { rev, base: has } });
      if (ours) {
        if (pending.v === v) await d.outbox.delete(key);
        continue;
      }
      // Deleted for good wins over anything written meanwhile, here or there.
      if (isGone(row)) {
        const title = table === "docs" && stored ? await lostWith(d, id, !!pending) : "";
        if (title) await d.meta.put({ key: LOST, value: [...await lostNames(d), title] });
        if (table === "docs") { await eraseBelongings(d, id); docsChanged = true; }
        await d.revisions.where("[table+rowId]").equals([table, id]).delete();
        await (d[table] as { put(row: unknown): Promise<unknown> }).put(row);
        await d.outbox.delete(key);
        await d.meta.put({ key: ERASED, value: true });
        continue;
      }
      if (isGone(stored) && pending) { await queue(d, table, id); continue; }
      const itemId = (row as { docId?: string }).docId;
      if (itemId && table !== "docs") await d.meta.put({ key: ARRIVED, value: [...new Set([...await arrivedFor(d), itemId])] });
      if (table === "positions") {
        // The later place counts, and what was collected on both sides is kept.
        const joined = stored && pending ? joinRows(table, stored as typeof row, row).row : row;
        await d.positions.put(joined);
        await showReading(d, joined);
        if (pending && identical(joined, row)) await d.outbox.delete(key);
        continue;
      }
      const previous = table === "docs" && stored && pending ? await wholeDoc(d, stored as Doc) : stored;
      let joined = row;
      if (isGone(previous)) {
        // Brought back from a backup on another device: nothing here to weigh it against.
      } else if (previous && pending) {
        const mine = normalizeRow(table, previous);
        const result = joinRows(table, mine, row, { base: base.base ?? usualBase(table, row), raw });
        joined = result.row;
        if (table === "kept" && (joined as { kind?: string }).kind === "bring") await d.meta.put({ key: JOINED, value: [...await joinedImports(d), (joined as { docId: string }).docId] });
        if (result.lost === "theirs") await keepRevision(d, table, row, "sync-conflict", result.dropped);
        if (result.lost === "mine") {
          // The same long text on both sides needn't be stored again with the earlier version.
          const same = table === "docs" && mine.html === row.html && mine.text === row.text && row.html.length + row.text.length >= APART_FROM;
          await keepRevision(d, table, same ? lightDoc(previous as Doc) : previous, "sync-conflict", result.dropped);
          // A conflicting note is also a visible, independent copy on both devices.
          if (table === "notes" && !mine.deleted && result.dropped.includes("doc")) {
            const copy = { ...mine, id: crypto.randomUUID(), docId: "", title: "Recovered: " + mine.title, updatedAt: Date.now() };
            await d.notes.put(copy);
            await queue(d, "notes", copy.id);
          }
        }
        // Only what Recovery can show is announced as kept there.
        if (result.lost && shows(table, result.lost === "mine" ? mine : row, joined)) conflicts++;
      } else if (previous) {
        joined = keepUnsaid(table, row, previous, raw);
        if (table === "notes") await keepRevision(d, table, previous, "edit");
      }
      if (table === "docs") {
        await putDoc(d, withReading(joined, await d.positions.get(id)));
        docsChanged = true;
      } else await (d[table] as { put(row: unknown): Promise<unknown> }).put(joined);
      // What the server doesn't have yet goes back to it, as a new write of this device.
      if (!sameRow(table, joined, row)) await queue(d, table, id);
      else if (pending) await d.outbox.delete(key);
    }
    if (docsChanged) await bumpDocsRev(d);
    await d.meta.put({ key: CURSOR, value: next });
    return { more, conflicts };
  });
}

/** Set while there is something to tidy after a pull: markers that came, items that rows came for, names to tell. */
const ERASED = "syncErased", ARRIVED = "syncArrivedFor", LOST = "syncLost";
const lostNames = async (d: ReaderDB): Promise<string[]> => ((await d.meta.get(LOST))?.value as string[] | undefined) ?? [];
const arrivedFor = async (d: ReaderDB): Promise<string[]> => ((await d.meta.get(ARRIVED))?.value as string[] | undefined) ?? [];

/** The title of an item about to be erased, when this device had changes to it that no other device has seen. */
async function lostWith(d: ReaderDB, docId: string, pending: boolean): Promise<string> {
  const doc = await d.docs.get(docId);
  if (!doc || isGone(doc)) return "";
  let waiting = pending;
  for (const table of ["highlights", "notes", "cards", "tasks", "bookmarks"] as const) {
    if (waiting) break;
    const keys = (await d[table].where("docId").equals(docId).primaryKeys()).map((id) => `${table}:${id}`);
    waiting = (await d.outbox.bulkGet(keys)).some(Boolean);
  }
  return waiting ? doc.title || "Untitled" : "";
}

/**
 * Once everything has arrived: a third device may have sent words for an item before it heard that the item was
 * deleted for good. (Not page by page: an item brought back from a backup may come after its highlights.)
 */
async function sweep(d: ReaderDB) {
  const ids = await arrivedFor(d);
  if (!ids.length) return;
  await d.transaction("rw", tables(d), async () => {
    for (const id of ids) if (isGone(await d.docs.get(id))) { await eraseBelongings(d, id); await d.meta.put({ key: ERASED, value: true }); }
    await d.meta.delete(ARRIVED);
  });
}

/**
 * A row this device had already seen, read again: only what the stored row says nothing about is taken from the
 * server's. Nothing else changes and nothing is sent. Says whether the row changed.
 */
async function fill(d: ReaderDB, table: Collection, id: string, row: any, has: Hashes, base: Version) {
  const stored = await d[table].get(id) as any;
  if (!stored) return false;
  const filled = keepUnsaid(table, stored, row, stored) as any;
  // Tags given to a highlight before what the server has was known join the server's, they don't replace them.
  if (table === "highlights" && !base.base && row.tags && await d.outbox.get(table + ":" + id))
    filled.tags = [...new Set([...row.tags, ...(filled.tags ?? [])])];
  await d.meta.put({ key: versionKey(table + ":" + id), value: { ...base, base: base.base ?? has } });
  if (identical(filled, stored)) return false;
  await (d[table] as { put(row: unknown): Promise<unknown> }).put(filled);
  return true;
}

// Only acknowledge the exact outbox versions sent. A new keystroke while the
// request is in flight must get its own push even if this one succeeds.
async function push(d: ReaderDB, send: Transport, entries: OutboxEntry[], skipped: Set<string>) {
  const writes: Write[] = [], sent: (Hashes | undefined)[] = [], long: Record<string, string> = {};
  let size = 0;
  for (const { key, table, id, v } of entries) {
    if (table === "settings") continue;
    const snapshot = await d.transaction("r", [d[table], d.contents, d.meta, d.outbox], async () => {
      if ((await d.outbox.get(key))?.v !== v) return;
      const row = await d[table].get(id);
      return { row: row && table === "docs" ? await wholeDoc(d, row as Doc) : row, base: (await version(d, key)).rev };
    });
    if (!snapshot) continue;
    if (!snapshot.row || !validNumber(snapshot.row.updatedAt)) { skipped.add(key); continue; }
    let packed;
    try { packed = await packRow(snapshot.row); }
    catch (e) {
      if (e instanceof TooLarge) long[key] = v; else skipped.add(key);
      continue;
    }
    const write = { ...packed, table, id, v, base: snapshot.base };
    if (packed.payload.length > MAX_PAYLOAD) { long[key] = v; continue; }
    if (!validItem(write)) { skipped.add(key); continue; }
    size += packed.payload.length + 3500;
    if (writes.length && size > MAX_PAYLOAD) break;
    writes.push(write);
    sent.push(table === "positions" ? undefined : hashes(table, normalizeRow(table, snapshot.row)));
  }
  if (Object.keys(long).length) await d.transaction("rw", d.meta, async () => d.meta.put({ key: TOO_LONG, value: { ...await tooLong(d), ...long } }));
  if (!writes.length) return false;
  const library = await d.transaction("rw", d.meta, async () => {
    for (const w of writes) {
      const key = w.table + ":" + w.id;
      const base = await version(d, key);
      if (base.rev === w.base) await d.meta.put({ key: versionKey(key), value: { rev: w.base, sending: w.v, base: base.base } });
    }
    return (await cursor(d)).library;
  });
  const result = await send({ action: "push", library, writes }) as Receipt;
  if (result?.library !== library || !Array.isArray(result.revisions) || result.revisions.length !== writes.length ||
      !result.revisions.every(validNumber)) throw invalid();
  await d.transaction("rw", d.outbox, d.meta, async () => {
    const long = await tooLong(d);
    let shorter = false;
    for (const [i, w] of writes.entries()) {
      const rev = result.revisions[i];
      if (!rev) continue; // stale base; next pull resolves this conflict
      const key = w.table + ":" + w.id;
      if (long[key]) { delete long[key]; shorter = true; }
      if ((await version(d, key)).rev > rev) continue;
      await d.meta.put({ key: versionKey(key), value: { rev, base: sent[i] } });
      if ((await d.outbox.get(key))?.v === w.v) await d.outbox.delete(key);
    }
    if (shorter) await d.meta.put({ key: TOO_LONG, value: long });
  });
  return result.revisions.includes(0);
}

/** The rows that are too long to sync and are still waiting on this device. */
export async function waitingTooLong(d: ReaderDB): Promise<OutboxEntry[]> {
  const keys = Object.keys(await tooLong(d));
  return (await d.outbox.bulkGet(keys)).filter((e): e is OutboxEntry => !!e);
}
/** Forgets the rows that no longer wait to be sent. */
const forgetSent = (d: ReaderDB) => d.transaction("rw", d.outbox, d.meta, async () => {
  const long = await tooLong(d), keys = Object.keys(long), waiting = await d.outbox.bulkGet(keys);
  const gone = keys.filter((_, i) => !waiting[i]);
  for (const key of gone) delete long[key];
  if (gone.length) await d.meta.put({ key: TOO_LONG, value: long });
});

export async function synchronize(d: ReaderDB, send: Transport) {
  let conflicts = 0, rejected = 0;
  const skipped = new Set<string>();
  await forgetSent(d);
  for (;;) {
    const page = await pull(d, send);
    conflicts += page.conflicts;
    if (page.more) continue;
    // Once everything has arrived: a page may still lack words that the other device brought in.
    await sweep(d);
    if ((await d.meta.get(ERASED))?.value) { await clearCopies(); await d.meta.delete(ERASED); }
    const joined = await joinedImports(d);
    if (joined.length) {
      await (await import("./bring/mend")).mendPages(d, [...new Set(joined)]);
      await d.meta.delete(JOINED);
    }
    await shareOwnDaily(d);
    // Rows of a table the server doesn't keep yet wait in the outbox until it does.
    const keeps = hasTables(await cursor(d));
    const long = await tooLong(d);
    const entries = await d.outbox.where("table").anyOf(keeps).filter(e => !skipped.has(e.key) && long[e.key] !== e.v).limit(MAX_BATCH).toArray();
    if (!entries.length) {
      const lost = await lostNames(d);
      if (lost.length) await d.meta.delete(LOST);
      return { conflicts, skipped: skipped.size, ...(lost.length ? { lost } : {}) };
    }
    const stale = await push(d, send, entries, skipped);
    // A restored or incompatible backend must not cause an unbounded request loop.
    rejected = stale ? rejected + 1 : 0;
    if (rejected >= 3) throw new Error("Sync paused after repeated revision conflicts. Your offline changes are queued.");
  }
}
