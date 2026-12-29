import { type ReaderDB, type OutboxEntry, outboxVersion } from "./db";
import { keepRevision } from "./recovery";
import { bumpDocsRev, queue } from "./repo";
import { normalizeRow } from "./normalizeRow";
import { packRow, unpackRow } from "./wire";
import { COLLECTIONS, MAX_BATCH, MAX_PAYLOAD, validItem, validNumber, type Change, type Page, type Receipt, type Write, type SyncRequest } from "./syncProtocol";

export type Transport = (request: SyncRequest) => Promise<unknown>;
const CURSOR = "sync:v1:cursor";
const versionKey = (key: string) => "sync:v1:row:" + key;
// Goes up when highlights gain a field that older code would drop. Older code saves the cursor without
// it, so a missing number means this device's rows may have lost something the server still has.
const FORMAT = 1;
type Cursor = { library: string; after: number; format?: number };
type Version = { rev: number; sending?: string };
const cursor = async (d: ReaderDB): Promise<Cursor> => (await d.meta.get(CURSOR))?.value as Cursor ?? { library: "", after: 0 };
const version = async (d: ReaderDB, key: string): Promise<Version> => (await d.meta.get(versionKey(key)))?.value as Version ?? { rev: 0 };
const tables = (d: ReaderDB) => [d.meta, d.outbox, d.revisions, ...COLLECTIONS.map(name => d[name])];
const invalid = () => new Error("Invalid sync response. Local changes are safe. Check your Paperdesk deployment.");

// Older installations may have rows with no pending write. Enrol every item
// once, in the same transaction as pinning the server's persistent library ID.
async function enroll(d: ReaderDB, library: string) {
  for (const table of COLLECTIONS) {
    const ids = await d[table].toCollection().primaryKeys();
    const existing = new Set(await d.outbox.where("table").equals(table).primaryKeys());
    await d.outbox.bulkPut(ids.filter(id => !existing.has(table + ":" + id)).map(id =>
      ({ key: table + ":" + id, table, id, v: outboxVersion() })));
  }
  await d.meta.put({ key: CURSOR, value: { library, after: 0, format: FORMAT } });
}

// Start reading the library again from the beginning when older code has been at work here. Every row keeps
// its version, so the only effect is that pull() puts back what is missing (see there).
async function repair(d: ReaderDB): Promise<boolean> {
  return d.transaction("rw", d.meta, async () => {
    const { library, format } = await cursor(d);
    if (!library || format === FORMAT) return false;
    await d.meta.put({ key: CURSOR, value: { library, after: 0, format: FORMAT } });
    return true;
  });
}

async function pull(d: ReaderDB, send: Transport) {
  const start = await cursor(d);
  const page = await send({ action: "pull", library: start.library, after: start.after }) as Page;
  if (!page || typeof page.library !== "string" || !page.library || (start.library && start.library !== page.library) ||
      !Array.isArray(page.changes) || page.changes.length > MAX_BATCH || typeof page.more !== "boolean" || (page.more && !page.changes.length)) throw invalid();

  // Never run compression, network or other non-IndexedDB work inside a Dexie transaction.
  let after = start.after;
  const incoming: { change: Change; row: ReturnType<typeof normalizeRow> }[] = [];
  for (const change of page.changes) {
    if (!validItem(change) || !validNumber(change.rev) || change.rev <= after) throw invalid();
    after = change.rev;
    const raw = await unpackRow(change);
    const row = normalizeRow(change.table, raw);
    if ((change.table === "positions" ? row.docId : row.id) !== change.id || !validNumber(raw.updatedAt)) throw invalid();
    incoming.push({ change, row });
  }
  if (start.library && !incoming.length) return { more: false, conflicts: 0 };
  return d.transaction("rw", tables(d), async () => {
    const current = await cursor(d);
    if (current.library !== start.library || current.after !== start.after) return { more: true, conflicts: 0 };
    if (!current.library) await enroll(d, page.library);
    let conflicts = 0, docsChanged = false;
    for (const { change, row } of incoming) {
      const { table, id, rev, v } = change;
      const key = table + ":" + id;
      const base = await version(d, key);
      if (base.rev === rev && table === "highlights" && row.lookup) {
        // The same version we already have, but older code saved it here without its meaning. Add only that,
        // so an edit still waiting to be sent stays exactly as it is.
        const mine = await d.highlights.get(id);
        if (mine && !mine.lookup) await d.highlights.put({ ...mine, lookup: row.lookup });
      }
      if (base.rev >= rev) continue;
      const pending = await d.outbox.get(key);
      const previous = await d[table].get(id);
      // A push may have reached the server even though its response never arrived.
      // Recognize our own write and leave any newer typing queued.
      const ours = pending && (pending.v === v || base.sending === v);
      if (!ours && previous && pending && JSON.stringify(previous) !== JSON.stringify(row)) {
        await keepRevision(d, table, previous, "sync-conflict");
        conflicts++;
        // A conflicting note is also a visible, independent copy on both devices.
        if (table === "notes" && "doc" in previous && !previous.deleted && JSON.stringify(previous.doc) !== JSON.stringify(row.doc)) {
          const copy = { ...previous, id: crypto.randomUUID(), docId: "", title: "Recovered: " + previous.title, updatedAt: Date.now() };
          await d.notes.put(copy);
          await queue(d, "notes", copy.id);
        }
      }
      if (!ours) {
        if (!pending && table === "notes" && previous) await keepRevision(d, table, previous, "edit");
        await d[table].put(row);
        if (table === "docs") docsChanged = true;
      }
      if (pending && (!ours || pending.v === v)) await d.outbox.delete(key);
      await d.meta.put({ key: versionKey(key), value: { rev } });
    }
    if (docsChanged) await bumpDocsRev(d);
    await d.meta.put({ key: CURSOR, value: { ...await cursor(d), library: page.library, after } });
    return { more: page.more, conflicts };
  });
}

// Only acknowledge the exact outbox versions sent. A new keystroke while the
// request is in flight must get its own push even if this one succeeds.
async function push(d: ReaderDB, send: Transport, entries: OutboxEntry[], skipped: Set<string>) {
  const writes: Write[] = [];
  let size = 0;
  for (const { key, table, id, v } of entries) {
    if (table === "settings") continue;
    const snapshot = await d.transaction("r", [d[table], d.meta, d.outbox], async () => {
      if ((await d.outbox.get(key))?.v !== v) return;
      return { row: await d[table].get(id), base: (await version(d, key)).rev };
    });
    if (!snapshot) continue;
    if (!snapshot.row || !validNumber(snapshot.row.updatedAt)) { skipped.add(key); continue; }
    let packed;
    try { packed = await packRow(snapshot.row); }
    catch { skipped.add(key); continue; }
    const write = { ...packed, table, id, v, base: snapshot.base };
    if (!validItem(write)) { skipped.add(key); continue; }
    size += packed.payload.length + 3500;
    if (writes.length && size > MAX_PAYLOAD) break;
    writes.push(write);
  }
  if (!writes.length) return false;
  const library = await d.transaction("rw", d.meta, async () => {
    for (const w of writes) {
      const key = w.table + ":" + w.id;
      const base = await version(d, key);
      if (base.rev === w.base) await d.meta.put({ key: versionKey(key), value: { rev: w.base, sending: w.v } });
    }
    return (await cursor(d)).library;
  });
  const result = await send({ action: "push", library, writes }) as Receipt;
  if (result?.library !== library || !Array.isArray(result.revisions) || result.revisions.length !== writes.length ||
      !result.revisions.every(validNumber)) throw invalid();
  await d.transaction("rw", d.outbox, d.meta, async () => {
    for (const [i, w] of writes.entries()) {
      const rev = result.revisions[i];
      if (!rev) continue; // stale base; next pull resolves this conflict
      const key = w.table + ":" + w.id;
      if ((await version(d, key)).rev > rev) continue;
      await d.meta.put({ key: versionKey(key), value: { rev } });
      if ((await d.outbox.get(key))?.v === w.v) await d.outbox.delete(key);
    }
  });
  return result.revisions.includes(0);
}

export async function synchronize(d: ReaderDB, send: Transport) {
  let conflicts = 0, rejected = 0;
  const skipped = new Set<string>();
  for (;;) {
    const page = await pull(d, send);
    conflicts += page.conflicts;
    if (page.more) continue;
    // Only after a normal pull, so the server has confirmed this is still the same library, and before any push.
    if (await repair(d)) continue;
    const entries = await d.outbox.where("table").anyOf([...COLLECTIONS]).filter(e => !skipped.has(e.key)).limit(MAX_BATCH).toArray();
    if (!entries.length) return { conflicts, skipped: skipped.size };
    const stale = await push(d, send, entries, skipped);
    // A restored or incompatible backend must not cause an unbounded request loop.
    rejected = stale ? rejected + 1 : 0;
    if (rejected >= 3) throw new Error("Sync paused after repeated revision conflicts. Your offline changes are queued.");
  }
}
