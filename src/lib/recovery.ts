import Dexie from "dexie";
import { assertCurrentVersion, db, isQuotaError, keepReserve, mapStorageError, openUserDB, readStoredSession, onLocalWrite, STUDY_TABLES, withRoom, type ReaderDB, type Revision, type SyncTable } from "./db";
import { putDoc, wholeDoc } from "./content";
import { isGone } from "./gone";
import { keepUnsaid } from "./joinRows";
import type { Doc } from "./types";

/** `dropped` names what of this row was lost in a clash between devices (see joinRows); a shared setting's entries as "data.yellow". */
export async function keepRevision(d: ReaderDB, table: SyncTable, row: Record<string, any>, reason: Revision["reason"], dropped?: string[]): Promise<void> {
  const rowId = table === "positions" ? row.docId : table === "settings" ? "me" : row.id;
  if (!rowId) return;
  const existing = await d.revisions.where("[table+rowId]").equals([table, rowId]).sortBy("savedAt");
  if (reason === "edit" && existing.length && Date.now() - existing.at(-1)!.savedAt < 60_000) return;
  await d.revisions.put({ id: crypto.randomUUID(), table, rowId, savedAt: Date.now(), reason, row: structuredClone(row), ...(dropped ? { won: dropped.some((k) => k.startsWith("data.")) ? ["data", ...dropped] : dropped } : {}) });
  // What lost in a clash between devices is kept longer than the everyday versions of a note.
  const older = [...existing.filter((r) => r.reason !== "sync-conflict"), ...existing.filter((r) => r.reason === "sync-conflict")];
  if (existing.length >= 25) await d.revisions.bulkDelete(older.slice(0, existing.length - 24).map((r) => r.id));
}

export async function listRevisions(table?: SyncTable, rowId?: string): Promise<Revision[]> {
  const rows = table && rowId ? await db().revisions.where("[table+rowId]").equals([table, rowId]).toArray() : await db().revisions.toArray();
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}

export async function restoreRevision(id: string): Promise<void> {
  const d = db(); assertCurrentVersion(d);
  const revision = await d.revisions.get(id);
  if (!revision) throw new Error("That version isn't available on this device.");
  const { normalizeRow } = await import("./normalizeRow");
  const { queue, bumpDocsRev } = await import("./repo");
  const table = d[revision.table] as any;
  try {
    await withRoom(d, () => d.transaction("rw", [table, d.contents, d.revisions, d.outbox, d.meta], async () => {
      const current = await table.get(revision.rowId);
      let row = normalizeRow(revision.table, { ...revision.row, deleted: false, updatedAt: Math.max(Date.now(), (current?.updatedAt || 0) + 1) });
      // A version from the former app says nothing of some things, the lock among them: they stay as they are now.
      // A place is taken whole: how far today's reading got says nothing about the old spot.
      if (current && revision.table !== "positions") row = keepUnsaid(revision.table, row, current, revision.row);
      // An earlier version without its long text goes with the text that is still here; one that brings its own replaces it.
      if (current) await keepRevision(d, revision.table, revision.table === "docs" && !row.apart ? await wholeDoc(d, current) : current, "restore");
      if (revision.table === "docs") await putDoc(d, row);
      else await table.put(row);
      await queue(d, revision.table, revision.rowId);
      if (revision.table === "docs") await bumpDocsRev(d);
    }));
  } catch (e) { throw mapStorageError(e); }
  const { notifyLocalWrite } = await import("./db"); notifyLocalWrite();
}

// ── Snapshots ─────────────────────────────────────────────────────────────────
const MB = 1024 * 1024;
const SNAPSHOT_TOTAL_BYTES = 96 * MB;
const SNAPSHOT_COPIES = 5;
const HOUR = 3_600_000;

/** What createRecoverySnapshot did. `warning` is set only when the library was left without a fresh snapshot it should have had. */
export interface SnapshotResult { saved: boolean; skipped?: "recent" | "unchanged"; warning?: string }

/** The library's content as one hash, without the export time and the checksum that depends on it. */
async function contentHash(json: string): Promise<string> {
  const content = json.replace(/"exportedAt":\d+,?/, "").replace(/,"integrity":\{[^}]*\}\}$/, "}");
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)))].map((n) => n.toString(16).padStart(2, "0")).join("");
}

/**
 * Which existing snapshots to keep next to a new one (the new one is always kept): the newest of them (so a
 * burst of snapshots can't push out the last distinct states), then those closest to 1 hour, 6 hours and
 * 1 day old, so five copies cover a day rather than the last half hour. Stays under the total size limit.
 */
export function pickSnapshots(existing: { id: string; createdAt: number; size: number }[], now: number, newSize: number): Set<string> {
  const sorted = [...existing].sort((a, b) => b.createdAt - a.createdAt);
  const keep = new Set<string>(); let total = newSize;
  const take = (s: { id: string; size: number }) => { keep.add(s.id); total += s.size; };
  if (sorted[0]) take(sorted[0]);
  const older = sorted.slice(1);
  for (const age of [HOUR, 6 * HOUR, 24 * HOUR]) {
    if (keep.size >= SNAPSHOT_COPIES - 1) break;
    let best: (typeof older)[number] | undefined;
    for (const s of older) if (!keep.has(s.id) && (!best || Math.abs(now - s.createdAt - age) < Math.abs(now - best.createdAt - age))) best = s;
    if (best && total + best.size <= SNAPSHOT_TOTAL_BYTES) take(best);
  }
  return keep;
}

/** A copy holds no item texts (they stand in the items anyway), so it stays small and is made for any library. */
async function takeSnapshot(force: boolean): Promise<SnapshotResult> {
  const d = db(); assertCurrentVersion(d);
  const last = await d.snapshots.orderBy("createdAt").last();
  if (!force && last && Date.now() - last.createdAt < 5 * 60_000) return { saved: false, skipped: "recent" };
  const { exportCopy } = await import("./exporter");
  const { json, size } = await exportCopy();
  await new Promise((r) => setTimeout(r)); // hashing the copy is a turn of its own too
  const hash = await contentHash(json);
  // Nothing changed since the latest snapshot (forced or not): another copy would only push an older one out.
  if (last && (last.hash ?? await contentHash(last.json)) === hash) return { saved: false, skipped: "unchanged" };
  const existing: { id: string; createdAt: number; size: number }[] = [];
  await d.snapshots.each((x) => { existing.push({ id: x.id, createdAt: x.createdAt, size: x.size ?? x.json.length }); });
  const now = Date.now();
  const keep = pickSnapshots(existing, now, size);
  const remove = existing.filter((x) => !keep.has(x.id)).map((x) => x.id);
  try {
    await d.transaction("rw", d.snapshots, async () => {
      await d.snapshots.bulkDelete(remove);
      await d.snapshots.put({ id: crypto.randomUUID(), createdAt: now, json, hash, size });
    });
  } catch (e) { throw mapStorageError(e); }
  return { saved: true };
}

/** Why the last try to copy the library failed ("" when it didn't), for Recovery to say. */
let problem = "";
const watching = new Set<() => void>();
export const snapshotProblem = () => problem;
export const onSnapshotProblem = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };
function noteProblem(e?: unknown) {
  const next = !e ? "" : isQuotaError(e) || (e as { code?: unknown }).code === "quota" ? "this device’s storage is full" : e instanceof Error && e.message ? e.message : "something went wrong";
  if (next === problem) return;
  problem = next;
  watching.forEach((f) => f());
}

// Snapshots run one at a time (startup, the timer, an import and a restore can overlap).
let snapshotQueue: Promise<unknown> = Promise.resolve();
/**
 * Saves a snapshot of the whole library and says what happened. Not forced: skipped when the last one is
 * under five minutes old. Skipped either way when nothing changed since the last one. Throws for real failures
 * (a full disk is a ReaderError("quota")).
 */
export function snapshotLibrary(force = false): Promise<SnapshotResult> {
  const run = snapshotQueue.then(async () => {
    try {
      const r = await takeSnapshot(force);
      if (r.skipped !== "recent") { noteProblem(); await keepReserve(); }
      return r;
    } catch (e) { noteProblem(e); throw e; }
  });
  snapshotQueue = run.catch(() => {});
  return run;
}

/**
 * Takes out of every snapshot what has since been deleted for good. Says which items those are. It waits its turn
 * behind a snapshot that is being made.
 */
export function stripSnapshots(): Promise<string[]> {
  const run = snapshotQueue.then(async () => {
    const d = db(), gone: Record<string, Set<string>> = {};
    for (const t of ["docs", "highlights", "notes", "positions", "cards", "tasks", "bookmarks", "kept"] as const) {
      const ids = gone[t] = new Set<string>();
      await (d[t] as unknown as { each(f: (row: any) => void): Promise<void> }).each((row) => { if (isGone(row)) ids.add(t === "positions" ? row.docId : row.id); });
    }
    const docs = [...gone.docs];
    if (!Object.values(gone).some((s) => s.size)) return docs;
    // An older version of the app keeps the words as an earlier version when the marker arrives.
    await d.revisions.filter((r) => !!gone[r.table]?.has(r.rowId) || (r.table !== "notes" && gone.docs.has(r.row.docId))).delete();
    const { checksum } = await import("./exporter");
    for (const id of await d.snapshots.toCollection().primaryKeys()) {
      const snapshot = await d.snapshots.get(id);
      if (!snapshot) continue;
      let data: any, changed = false;
      try { data = JSON.parse(snapshot.json); } catch { continue; }
      for (const [list, rows] of Object.entries(data)) {
        if (!Array.isArray(rows)) continue;
        const kept = rows.filter((r: any) => !gone[list]?.has(list === "positions" ? r.docId : r.id) && !(r.docId && list !== "sessions" && list !== "notes" && gone.docs.has(r.docId)));
        const next = list === "sessions" ? kept.map((r: any) => (gone.docs.has(r.docId) ? { ...r, docId: "" } : r)) : kept;
        if (next.length === rows.length && next.every((r, i) => r === rows[i])) continue;
        data[list] = next;
        changed = true;
      }
      if (!changed) continue;
      const { integrity, ...content } = data;
      const json = JSON.stringify(integrity ? { ...content, integrity: { ...integrity, checksum: await checksum(content) } } : content);
      await d.snapshots.put({ id: snapshot.id, createdAt: snapshot.createdAt, json, size: new TextEncoder().encode(json).length });
    }
    return docs;
  });
  snapshotQueue = run.catch(() => {});
  return run;
}

/** snapshotLibrary without the result, for callers that only wait for it. */
export async function createRecoverySnapshot(force = false): Promise<void> { await snapshotLibrary(force); }

/** The snapshot taken before something risky (import, merge). Never throws: a failure comes back as `warning`. */
export async function safetySnapshot(): Promise<SnapshotResult> {
  try {
    return await snapshotLibrary(true);
  } catch (e) {
    return { saved: false, warning: `A safety snapshot couldn't be saved (${e instanceof Error ? e.message : "unknown error"}). Carrying on without one; keep an exported backup file.` };
  }
}

/**
 * Makes the library what it was in a snapshot (item texts excepted: a copy has none, so an item keeps the text it has). The library as it is now is saved as a snapshot first (if that
 * can't be done, nothing is changed). Everything happens in one step: items go back to how they were, notes
 * that get replaced keep their current text in version history, and anything added since moves to Trash.
 * Settings and your reading history stay as they are.
 */
export async function restoreSnapshot(id: string): Promise<{ restored: number; trashed: number }> {
  const d = db(); assertCurrentVersion(d);
  const snapshot = await d.snapshots.get(id);
  if (!snapshot) throw new Error("That snapshot isn't available any more.");
  const { checkBackup } = await import("./exporter");
  let data: any;
  try { data = JSON.parse(snapshot.json); } catch { throw new Error("That snapshot is damaged. Your library has not been changed."); }
  await checkBackup(data);
  const safety = await safetySnapshot();
  if (safety.warning) throw new Error(`Your library as it is now couldn’t be saved first (${problem || "something went wrong"}), so nothing was changed.`);
  const { normalizeRow } = await import("./normalizeRow");
  const { queue, bumpDocsRev } = await import("./repo");
  const content = (row: any) => JSON.stringify({ ...row, updatedAt: 0 });
  let restored = 0, trashed = 0;
  try {
    await d.transaction("rw", [d.docs, d.contents, d.folders, d.notes, d.highlights, d.positions, d.revisions, d.outbox, d.meta, ...STUDY_TABLES.map((t) => d[t])], async () => {
      // A snapshot from before flashcards and actions says nothing about them, so it leaves them alone.
      const learning = (["cards", "tasks", "bookmarks", "feeds", "presets"] as const).filter((t) => Array.isArray(data[t]));
      for (const table of ["folders", "docs", "notes", "highlights", "positions", ...learning] as const) {
        const target = d[table] as any; const key = table === "positions" ? "docId" : "id";
        const counted = table === "docs" || table === "notes" || table === "highlights";
        const wanted = new Map<string, any>((data[table] || []).map((raw: any) => { const row = normalizeRow(table, raw); return [row[key], { row, raw }]; }));
        const write = async (row: any, current: any) => {
          if (current && table === "notes" && !current.deleted) await keepRevision(d, "notes", current, "restore");
          const next = { ...row, updatedAt: Math.max(Date.now(), (current?.updatedAt || 0) + 1) };
          if (table === "docs") await putDoc(d, next);
          else await target.put(next);
          await queue(d, table, row[key]);
        };
        for (let [rowId, { row, raw }] of wanted) {
          const stored = await target.get(rowId);
          if (isGone(stored)) continue; // deleted for good since the copy was made
          const current = table === "docs" && stored && !row.apart ? await wholeDoc(d, stored) : stored;
          // What a copy from the former app doesn't mention, the lock among it, stays as it is now. Not in a
          // place: today's progress would then stand beside the old spot.
          if (current && table !== "positions") row = keepUnsaid(table, row, current, raw);
          if (row.apart) Object.assign(row, { html: (current as Doc)?.html ?? "", text: (current as Doc)?.text ?? row.text, apart: (current as Doc)?.apart });
          if (current && content(normalizeRow(table, current)) === content(row)) continue;
          await write(row, current);
          if (counted && !row.deleted) restored++;
        }
        if (table === "positions") continue;
        for (const rowId of await target.toCollection().primaryKeys()) {
          if (wanted.has(rowId)) continue;
          const current = await target.get(rowId);
          if (current.deleted) continue;
          await write({ ...current, deleted: true }, current);
          if (counted) trashed++;
        }
      }
      await bumpDocsRev(d);
    });
  } catch (e) { throw mapStorageError(e); }
  const { notifyLocalWrite } = await import("./db"); notifyLocalWrite();
  return { restored, trashed };
}

/**
 * Copy only the previously selected library, retaining the original database untouched. A safety snapshot of
 * the current library comes first; if that can't be taken the copy still goes ahead and `warning` says so.
 */
export async function migratePreviousLibrary(): Promise<{ warning?: string } | void> {
  const previous = readStoredSession(); if (!previous) return;
  const d = db(); const marker = `migrated-library:${previous.userId}`;
  if ((await d.meta.get(marker))?.value) return;
  const name = `reader-${previous.userId}`;
  if (!await Dexie.exists(name)) return;
  const old = openUserDB(previous.userId);
  try {
    const { readLibrary } = await import("./exporter");
    const { docs, notes, highlights, folders, positions, settings, study } = await readLibrary(old);
    const snap = await safetySnapshot();
    const { mergeRows } = await import("./repo");
    await mergeRows({ docs, notes, highlights, folders, positions, settings: settings || null, ...study });
    await d.meta.put({ key: marker, value: true });
    return snap.warning ? { warning: snap.warning } : undefined;
  } finally { old.close(); }
}

/**
 * Asks the browser once (ever, per library) to keep this library when storage runs low. Never throws.
 * Some browsers ask the person, so it isn't repeated on every load; Settings still has a button for it.
 */
export async function requestPersistentStorage(): Promise<boolean | undefined> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage || typeof storage.persist !== "function") return undefined;
    if (typeof storage.persisted === "function" && await storage.persisted()) return true;
    const d = db();
    if ((await d.meta.get("persist-requested"))?.value) return undefined;
    await d.meta.put({ key: "persist-requested", value: Date.now() }).catch(() => {});
    return await storage.persist();
  } catch { return undefined; }
}

let started = false;
/** Automatic snapshots: shortly after a change, every five minutes, and at startup. Failures are reported once, not on every try. */
export function startRecovery(onError: (message: string) => void) {
  if (started) return; started = true;
  let timer: ReturnType<typeof setTimeout>; let running: Promise<void> | null = null; let lastFailure = 0; let reported = false;
  void keepReserve();
  const report = (message: string) => { if (reported) return; reported = true; try { onError(message); } catch { /* the toast must never break recovery */ } };
  const snapshot = () => {
    const now = Date.now();
    if (running || (lastFailure && now - lastFailure < 5 * 60_000)) return;
    running = snapshotLibrary().then(() => { lastFailure = 0; reported = false; }, () => { lastFailure = Date.now(); report("An automatic recovery snapshot couldn't be saved. Export a backup file from Settings."); }).finally(() => { running = null; });
  };
  onLocalWrite(() => { clearTimeout(timer); timer = setTimeout(snapshot, 2500); });
  setInterval(snapshot, 5 * 60_000);
  snapshot();
}
