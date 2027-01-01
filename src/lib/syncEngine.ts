import { clearGrants, edition, grantKey } from "./hermesGrants";
import { type ReaderDB, type OutboxEntry, outboxVersion } from "./db";
import { keepRevision } from "./recovery";
import { isGone } from "./gone";
import { clearCopies, eraseTables, forgetEarlier, forgetItem, markerOf } from "./forever";
import { bumpDocsRev, EMPTY_NOTE_DOC, queue, shareOwnDaily, showReading, usualShared, withReading } from "./repo";
import { APART_FROM, lightDoc, putDoc, wholeDoc } from "./content";
import { normalizeRow } from "./normalizeRow";
import { shows } from "./clashes";
import { hashes, identical, joinRows, keepUnsaid, sameRow, type Hashes } from "./joinRows";
import { packRow, TooLarge, unpackRow } from "./wire";
import { BASE_COLLECTIONS, COLLECTIONS, MAX_BATCH, MAX_PAYLOAD, tablesIn, validItem, validNumber, type Change, type Collection, type Page, type Receipt, type Write, type SyncRequest } from "./syncProtocol";
import type { Doc, Note } from "./types";

export type Transport = (request: SyncRequest) => Promise<unknown>;
const CURSOR = "sync:v1:cursor";
const versionKey = (key: string) => "sync:v1:row:" + key;
/**
 * How far this device has read. `has` lists the tables it has read up to `after`; a cursor from an older
 * version has no list and means the first five. When the server starts keeping more tables, `catchUp` reads
 * just those from the beginning, and then they join the list. `all` says that this version has read the whole
 * library from the start (false while it is at it). A cursor without `all` is read again from the start, which
 * also brings back the meaning of a saved word that a version without that field dropped (see fill). `was`
 * is where such a cursor had got to (never stored as it is).
 */
type Cursor = { library: string; after: number; has?: Collection[]; catchUp?: { tables: Collection[]; after: number }; all?: boolean; was?: number };
/** What is known about one row: the server's revision, the push on its way, and a hash of each field the server has. */
type Version = { rev: number; sending?: string; base?: Hashes };
/** Rows too long to sync, by outbox key, with the version that was tried. They are tried again once they change. */
const TOO_LONG = "sync:v1:long";
const tooLong = async (d: ReaderDB): Promise<Record<string, string>> => (await d.meta.get(TOO_LONG))?.value as Record<string, string> ?? {};
const cursor = async (d: ReaderDB): Promise<Cursor> => {
  const c = (await d.meta.get(CURSOR))?.value as Cursor ?? { library: "", after: 0 };
  // A cursor from the former version, which dropped fields it didn't know ('Kept away from AI' among them):
  // everything is read once more from the start, page by page, to fill those in.
  return c.library && c.all === undefined ? { library: c.library, after: 0, has: c.has, all: false, ...(c.after ? { was: c.after } : {}) } : c;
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
  // A device starting to read everything again: asked from where it had got to, a server that holds an older copy
  // than the device has seen refuses, before anything here is touched.
  if (start.was) await send({ action: "pull", library: start.library, after: start.was, collections: hasTables(start) });

  // Never run compression, network or other non-IndexedDB work inside a Dexie transaction.
  let after = start.catchUp ? start.catchUp.after : start.after;
  const incoming: { change: Change; raw: object; row: ReturnType<typeof normalizeRow>; has?: Hashes }[] = [];
  for (const change of page.changes) {
    if (!validItem(change) || !validNumber(change.rev) || change.rev <= after) throw invalid();
    after = change.rev;
    const raw = await unpackRow(change);
    // A marker stays as empty as it came: filling in the usual fields would make a row of it again.
    const left = raw as { noAi?: boolean; of?: string };
    const row = isGone(raw) ? markerOf(change.table, change.id, raw.updatedAt, left.noAi, left.of) : normalizeRow(change.table, raw);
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
    let conflicts = 0, docsChanged = false, reread = false;
    const after: After = await meta<After>(d, AFTER) ?? { items: [], held: [] };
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
      // What was set aside for this row is out of date now.
      after.held = after.held.filter((h) => h.table !== table || h.id !== id);
      // A push may have reached the server even though its response never arrived.
      // Recognize our own write and leave any newer typing queued.
      const ours = pending && (pending.v === v || base.sending === v);
      await d.meta.put({ key: versionKey(key), value: { rev, base: has } });
      if (ours) {
        if (pending.v === v) await d.outbox.delete(key);
        continue;
      }
      // A privacy change or removal received here must not let an earlier
      // permission spring back to life when the lock or trash is later undone.
      if (table === "docs" && (row.noAi || row.deleted)) await d.meta.delete(grantKey(id));
      if (table === "kept" && id === "library:settings:privacy" && (row.deleted || row.data?.share === "passage"))
        await clearGrants(d);
      const of = (row as { of?: unknown }).of as string | undefined;
      const item = (x: unknown): string => (table === "positions" ? id : (x as { docId?: string } | undefined)?.docId ?? "");
      // An older version can bring a marker back to life as an empty row. It stays a marker.
      if (!isGone(row) && blankLife(table, row) && (isGone(stored) || (raw as { gone?: unknown }).gone)) {
        const old = stored as { updatedAt: number; noAi?: boolean; of?: string } | undefined;
        await put(d, table, markerOf(table, id, Math.max(Date.now(), row.updatedAt + 1), old?.noAi, old?.of));
        await queue(d, table, id);
        continue;
      }
      // Erased along with an item: if the item was brought back, the row stays. That is known once everything has arrived.
      if (of && (isGone(row) || table === "sessions") && stored && !isGone(stored)) {
        // Moved to another item here, and nobody has heard: the live row beats the marker.
        if (isGone(row) && pending && item(stored) !== of) { await queue(d, table, id); continue; }
        after.held.push({ table, id, of, row, base: base.base });
        continue;
      }
      if (isGone(row)) {
        // A restore, or work on the item, that the deleting device hadn't seen: that wins.
        if (stored && !(stored as { deleted?: boolean }).deleted && pending && await changedHere(d, table, stored, base, row.updatedAt, table !== "docs")) {
          await queue(d, table, id);
          await tell(d, KEPT, await nameOf(d, table, stored));
          continue;
        }
        if (stored && pending && !isGone(stored)) await rescue(d, table, stored, base.base);
        if (table === "docs") { after.items.push(id); docsChanged = true; }
        await rescueLosers(d, table, id);
        await forgetEarlier(d, table, id);
        await put(d, table, row);
        await d.outbox.delete(key);
        await d.meta.put({ key: ERASED, value: true });
        continue;
      }
      const gone = !!item(row) && isGone(await d.docs.get(item(row)));
      if (isGone(stored) && pending) {
        const live = !(row as { deleted?: boolean }).deleted;
        // The item was restored or changed elsewhere after it was trashed here: it stays, with what belongs to it.
        if (live && table === "docs") { await withdraw(d, id); reread = true; }
        // Moved to another item by someone who hadn't heard: it was never part of what was chosen.
        const from = (stored as { of?: string }).of, moved = !!from && item(row) !== from;
        if (!live || (table !== "docs" && gone && !moved)) {
          await rescue(d, table, row, base.base);
          await queue(d, table, id);
          continue;
        }
        if (table === "docs" || table === "notes" || table === "highlights") await tell(d, KEPT, await nameOf(d, table, row));
        await d.outbox.delete(key);
      }
      if (table === "positions") {
        // The later place counts, and what was collected on both sides is kept.
        const joined = stored && pending && !isGone(stored) ? joinRows(table, stored as typeof row, row).row : row;
        await d.positions.put(joined);
        await showReading(d, joined);
        if (pending && identical(joined, row)) await d.outbox.delete(key);
        continue;
      }
      const previous = table === "docs" && stored && pending ? await wholeDoc(d, stored as Doc) : stored;
      let joined = row;
      if (isGone(previous)) {
        // Brought back from a backup on another device: nothing here to weigh it against.
      } else if (previous && pending && !isGone(stored)) {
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
        // Invalidate even if a different edit later restores the original text.
        // Hash a large book only for items that were granted permission.
        const grant = await d.meta.get(grantKey(id));
        if (grant && (grant.value as { edition?: string } | undefined)?.edition !== edition(joined))
          await d.meta.delete(grant.key);
        await putDoc(d, withReading(joined, await d.positions.get(id)));
        docsChanged = true;
      } else await (d[table] as { put(row: unknown): Promise<unknown> }).put(joined);
      // What the server doesn't have yet goes back to it, as a new write of this device.
      if (!sameRow(table, joined, row)) await queue(d, table, id);
      else if (pending) await d.outbox.delete(key);
    }
    if (docsChanged) await bumpDocsRev(d);
    await d.meta.put({ key: AFTER, value: after });
    // What was taken back is read again from the start: rows already seen are passed over.
    await d.meta.put({ key: CURSOR, value: reread ? { library: next.library, after: 0, has: next.has, all: false } : next });
    return { more: more || reread, conflicts };
  });
}

/** Set while there are copies to clear, items and rows to decide on once a pull is complete, and names to tell. */
const ERASED = "syncErased", AFTER = "syncAfter", KEPT = "syncKept", RECOVERED = "syncRecovered";
/** `items`: erased for good elsewhere. `held`: markers for rows that went along with one, with what was last agreed. */
interface After { items: string[]; held: { table: Collection; id: string; of: string; row: object; base?: Hashes }[] }
const meta = async <T>(d: ReaderDB, key: string): Promise<T | undefined> => (await d.meta.get(key))?.value as T | undefined;
const tell = async (d: ReaderDB, key: string, name: string) => d.meta.put({ key, value: [...new Set([...await meta<string[]>(d, key) ?? [], name])] });
const put = (d: ReaderDB, table: Collection, row: unknown) => (d[table] as { put(row: unknown): Promise<unknown> }).put(row);

/** What to call a row when telling about it: the item's title where there is one. */
async function nameOf(d: ReaderDB, table: Collection, row: any): Promise<string> {
  const title = table === "docs" || table === "notes" ? row.title : (await d.docs.get(row.docId ?? ""))?.title;
  return title || row.text?.slice(0, 60) || "Untitled";
}

/**
 * Whether this device changed a row in a way no other device has seen. `restore`: only counts bringing it back
 * from Trash. With nothing to compare with, the later of the two times decides.
 */
async function changedHere(d: ReaderDB, table: Collection, stored: any, base: Version, theirs: number, restore = false): Promise<boolean> {
  if (table === "positions") return false;
  if (!base.base) return !restore && stored.updatedAt > theirs;
  const mine = hashes(table, normalizeRow(table, table === "docs" ? await wholeDoc(d, stored as Doc) : stored));
  const back = !stored.deleted && base.base.deleted === hashes(table, { deleted: true }).deleted;
  return back || (!restore && Object.keys(mine).some((k) => mine[k] !== base.base![k]));
}

/** An older version's empty row where a marker was: it says nothing, and it isn't removed. */
function blankLife(table: Collection, row: any): boolean {
  if (row.deleted) return false;
  if (table === "docs") return !row.title && !row.html && !row.text && !row.url;
  if (table === "notes") return !row.title && !row.text && JSON.stringify(row.doc) === JSON.stringify(EMPTY_NOTE_DOC);
  if (table === "highlights") return !row.text && !row.note;
  if (table === "cards") return !row.front && !row.back;
  return table === "tasks" && !row.text;
}

/** The fields a person writes in. */
const WORDS: Partial<Record<Collection, string[]>> = { notes: ["title", "text", "doc"], highlights: ["note"], bookmarks: ["note"], cards: ["front", "back"], tasks: ["text"], kept: ["data"] };
/** What the person wrote on a row, or "" when there is nothing of theirs to lose. */
function ownWords(table: Collection, row: any): string {
  if (table === "notes" || table === "tasks") return row.text ?? "";
  if (table === "highlights" || table === "bookmarks") return row.note ?? "";
  // A card made from a highlight starts with the passage: only an answer makes it the person's.
  if (table === "cards") return row.highlightId && !row.back?.trim() ? "" : [row.front, row.back].filter(Boolean).join("\n");
  return table === "kept" && String(row.kind).startsWith("recall") ? String(row.data?.text ?? "") : "";
}

/**
 * Words written here that the device which deleted their row or item can't have seen: they are kept as a note of
 * their own, under an id that every device makes alike. `base` is what this device and the server last agreed on:
 * words that haven't changed since were seen, unless the row has since gone to another item.
 */
async function rescue(d: ReaderDB, table: Collection, row: any, base?: Hashes): Promise<void> {
  const own = ownWords(table, row);
  // Also from Trash: throwing something away is not asking for it to be erased.
  if (!own.trim()) return;
  if (base) {
    const now = hashes(table, normalizeRow(table, row));
    if (![...WORDS[table]!, "docId"].some((k) => now[k] !== base[k])) return;
  }
  const quoted = table === "highlights" ? row.words ?? row.text : table === "bookmarks" ? row.snippet : "";
  const text = quoted ? `“${quoted}”\n${own}` : own;
  // The words are part of the id: words written after an earlier rescue get a note of their own.
  const id = `recovered:${row.id}:${hashes("notes", { text }).text}`;
  if (await d.notes.get(id)) return;
  const content = text.split("\n").filter(Boolean).map((t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] }));
  const title = `Recovered: ${row.title || own.trim().split("\n")[0].slice(0, 60)}`, now = Date.now();
  // It stays with its item's id, so that "kept away from AI" still covers it.
  await d.notes.put(normalizeRow("notes", { id, title, doc: table === "notes" ? row.doc : { type: "doc", content }, text, docId: row.docId ?? "", tags: row.tags ?? [], quotes: row.quotes ?? [], created: now, updatedAt: now }) as Note);
  await queue(d, "notes", id);
  await tell(d, RECOVERED, title);
}

/**
 * Before a row's earlier versions go: words that lost a clash here are in them and nowhere else. A note already has its copy.
 * `unsaid`: an older version wrote them without saying which side lost, so each may hold the only copy.
 */
async function rescueLosers(d: ReaderDB, table: Collection, id: string, unsaid = false) {
  if (table === "notes") return;
  for (const r of await d.revisions.where("[table+rowId]").equals([table, id]).toArray()) {
    if (r.reason === "sync-conflict" && (r.won ? r.won.some((field) => WORDS[table]?.includes(field.split(".")[0])) : unsaid)) await rescue(d, table, r.row);
  }
}

/**
 * The item's markers that haven't been sent are taken back, with the versions read for them, so that the server's
 * rows are taken again. Minutes read go back to the item.
 */
async function withdraw(d: ReaderDB, docId: string): Promise<void> {
  for (const table of ["highlights", "notes", "cards", "tasks", "bookmarks", "kept", "positions", "sessions"] as const) {
    for (const entry of await d.outbox.where("table").equals(table).toArray()) {
      const row = await d[table].get(entry.id) as any;
      if (row?.of !== docId) continue;
      if (table === "sessions") { delete row.of; await d.sessions.put({ ...row, docId }); continue; }
      await d[table].delete(entry.id);
      await d.outbox.delete(entry.key);
      await d.meta.delete(versionKey(entry.key));
    }
  }
}

/**
 * Once everything has arrived (not page by page: a restored item may come later). A row with a marker of its own
 * goes, unless its item is in the library again. An item's marker erases no row: what else this device has on it
 * stays, unseen, and words never sent are kept in sight.
 */
async function sweep(d: ReaderDB) {
  const after = await meta<After>(d, AFTER);
  if (!after || !(after.items.length || after.held.length)) return;
  await d.transaction("rw", tables(d), async () => {
    for (const { table, id, of, row, base } of after.held) {
      const mine = await d[table].get(id) as any;
      if (!mine || isGone(mine)) continue;
      if ((await d.docs.get(of))?.deleted === false) { await queue(d, table, id); continue; }
      const key = table + ":" + id;
      if (await d.outbox.get(key)) await rescue(d, table, mine, base);
      await rescueLosers(d, table, id);
      await forgetEarlier(d, table, id);
      await put(d, table, row);
      await d.outbox.delete(key);
      await d.meta.put({ key: ERASED, value: true });
    }
    for (const id of new Set(after.items)) {
      if (!isGone(await d.docs.get(id))) continue;
      for (const table of ["highlights", "cards", "tasks", "bookmarks", "kept"] as const) {
        for (const row of await d[table].where("docId").equals(id).toArray()) {
          const key = table + ":" + row.id;
          if (!isGone(row) && await d.outbox.get(key)) await rescue(d, table, row, (await version(d, key)).base);
        }
      }
      await forgetItem(d, id);
      await d.meta.put({ key: ERASED, value: true });
    }
    await d.meta.delete(AFTER);
  });
}

/**
 * A row this device had already seen, read again: only what the stored row says nothing about is taken from the
 * server's. Nothing else changes and nothing is sent. Says whether the row changed.
 */
async function fill(d: ReaderDB, table: Collection, id: string, row: any, has: Hashes, base: Version) {
  const stored = await d[table].get(id) as any;
  // A marker is as empty as it is meant to be: an older row must not put anything back in it.
  if (!stored || isGone(stored)) return false;
  const filled = keepUnsaid(table, stored, row, stored) as any;
  // Tags given to a highlight before what the server has was known join the server's, they don't replace them.
  if (table === "highlights" && !base.base && row.tags && await d.outbox.get(table + ":" + id))
    filled.tags = [...new Set([...row.tags, ...(filled.tags ?? [])])];
  await d.meta.put({ key: versionKey(table + ":" + id), value: { ...base, base: base.base ?? has } });
  if (identical(filled, stored)) return false;
  // An older version blanked a row that was deleted for good but kept what it held in its earlier versions.
  if (isGone(filled)) {
    await rescueLosers(d, table, id, true);
    await forgetEarlier(d, table, id);
    await d.meta.put({ key: ERASED, value: true });
  }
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
    // Items go before what belongs to them (the order of COLLECTIONS), so that no device meets the one without the other.
    const entries: OutboxEntry[] = [];
    for (const table of COLLECTIONS.filter((t) => keeps.includes(t))) {
      if (entries.length >= MAX_BATCH) break;
      entries.push(...await d.outbox.where("table").equals(table).filter(e => !skipped.has(e.key) && long[e.key] !== e.v).limit(MAX_BATCH - entries.length).toArray());
    }
    if (!entries.length) {
      const kept = await meta<string[]>(d, KEPT), recovered = await meta<string[]>(d, RECOVERED);
      await d.meta.bulkDelete([KEPT, RECOVERED]);
      return { conflicts, skipped: skipped.size, ...(kept ? { kept } : {}), ...(recovered ? { recovered } : {}) };
    }
    const stale = await push(d, send, entries, skipped);
    // A restored or incompatible backend must not cause an unbounded request loop.
    rejected = stale ? rejected + 1 : 0;
    if (rejected >= 3) throw new Error("Sync paused after repeated revision conflicts. Your offline changes are queued.");
  }
}
