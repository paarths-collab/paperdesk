// Paperdesk opens one personal IndexedDB library, reader-local. Legacy named stores remain readable
// for migration and isolated tests; they never activate an account or sign-in flow.
import Dexie, { type Table } from "dexie";
import type { Bookmark, Card, Doc, Feed, Folder, Highlight, Kept, LocalFile, Note, Position, Preset, Session, Settings, Task } from "./types";
import { ReaderError } from "./types";
import { DEFAULT_COLORS } from "./palette";

/** Learning and habits: flashcards, actions, reading sessions, bookmarks, followed sources, reading presets
 *  and results worth keeping (digests, translations…). */
export type StudyTable = "cards" | "tasks" | "sessions" | "bookmarks" | "feeds" | "presets" | "kept";
export const STUDY_TABLES: StudyTable[] = ["cards", "tasks", "sessions", "bookmarks", "feeds", "presets", "kept"];
/** Versioned local tables. Settings stay device-specific. */
export type SyncTable = "folders" | "docs" | "highlights" | "positions" | "settings" | "notes" | StudyTable;
export const SYNC_TABLES: SyncTable[] = ["folders", "docs", "highlights", "positions", "settings", "notes", ...STUDY_TABLES];

/** A row waiting to be pushed. `v` changes on every write, so a push only clears entries it really sent. */
export interface OutboxEntry {
  key: string; // `${table}:${id}`
  table: SyncTable;
  id: string;
  v: string;
}
export interface MetaRow {
  key: string;
  value: unknown;
}
export type SettingsRow = Settings & { key: "me" };
export interface Revision {
  id: string; table: SyncTable; rowId: string; savedAt: number;
  reason: "edit" | "sync-conflict" | "restore" | "ai";
  row: Record<string, any>;
  /** A clash: the fields of this row that were lost to the other side. */
  won?: string[];
  /** A clash: the parts the person has dealt with on this device. */
  settled?: string[];
}
/** `hash` (content, ignoring the export time) and `size` (bytes) are absent on snapshots made by older versions. */
export interface RecoverySnapshot { id: string; createdAt: number; json: string; hash?: string; size?: number; }
export interface DictationDraft {
  id: string; noteId: string; createdAt: number; audio: Blob; text: string; error: string;
  /** The item it was said about (from the reader), so that keeping that away from AI covers the recording too. */
  docId?: string;
  /** It was made while nothing of that item could be sent: that still holds if the item is gone. */
  held?: boolean;
}

export class ReaderDB extends Dexie {
  docs!: Table<Doc, string>;
  folders!: Table<Folder, string>;
  notes!: Table<Note, string>;
  highlights!: Table<Highlight, string>;
  positions!: Table<Position, string>;
  settings!: Table<SettingsRow, string>;
  outbox!: Table<OutboxEntry, string>;
  meta!: Table<MetaRow, string>;
  revisions!: Table<Revision, string>;
  snapshots!: Table<RecoverySnapshot, string>;
  dictations!: Table<DictationDraft, string>;
  cards!: Table<Card, string>;
  tasks!: Table<Task, string>;
  sessions!: Table<Session, string>;
  bookmarks!: Table<Bookmark, string>;
  feeds!: Table<Feed, string>;
  presets!: Table<Preset, string>;
  kept!: Table<Kept, string>;
  /** Original PDF and EPUB files, on this device only. */
  files!: Table<LocalFile, string>;
  /** The HTML and text of long items, apart from their rows in `docs` (see content.ts). */
  contents!: Table<{ docId: string; html: string; text: string }, string>;
  /** Set when another tab upgraded the database past this tab's code: writes would fail with a VersionError. */
  outdated = false;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      docs: "id, sourceKey, addedAt, updatedAt",
      highlights: "id, docId, updatedAt",
      positions: "docId, updatedAt",
      settings: "key",
      outbox: "key, table",
      meta: "key",
    });
    // Version 2: folders. Existing items start in no folder.
    this.version(2)
      .stores({ folders: "id, parentId, updatedAt" })
      .upgrade((tx) =>
        tx.table("docs").toCollection().modify((d: Doc) => {
          if (typeof d.folderId !== "string") d.folderId = "";
        }),
      );
    // Version 3: standalone notes (the Notes tab). Nothing existing changes.
    this.version(3).stores({ notes: "id, updatedAt" });
    // Version 4: article notepads (a note with a docId), tags and quoted highlights.
    this.version(4)
      .stores({ notes: "id, updatedAt, docId" })
      .upgrade((tx) => tx.table("notes").toCollection().modify((n: any) => { n.docId ??= ""; n.tags ??= []; n.quotes ??= []; }));
    this.version(5).stores({ revisions: "id, [table+rowId], savedAt", snapshots: "id, createdAt" });
    this.version(6).stores({ dictations: "id, noteId, createdAt" });
    // Version 7: flashcards, actions, reading sessions, bookmarks, followed sources, presets, kept results,
    // original files, and the text of long items on its own. Items, highlights and notes stay as they are:
    // a long item saved earlier moves its text over the next time it is changed.
    // Highlight colours gained meanings, and one more place in the menu: someone who never changed the
    // old five gets the six that have a meaning; a list they picked themselves stays as it is.
    this.version(7)
      .stores({
        cards: "id, docId, highlightId, due, updatedAt",
        tasks: "id, docId, highlightId, updatedAt",
        sessions: "id, docId, start, updatedAt",
        bookmarks: "id, docId, updatedAt",
        feeds: "id, url, updatedAt",
        presets: "id, updatedAt",
        kept: "id, docId, updatedAt",
        files: "docId",
        contents: "docId",
      })
      .upgrade((tx) =>
        tx.table("settings").toCollection().modify((x: { colors?: unknown }) => {
          if (JSON.stringify(x.colors) === JSON.stringify(["yellow", "mint", "blue", "pink", "purple"])) x.colors = [...DEFAULT_COLORS];
        }),
      );
    // Something brought back after it was deleted for good (from a backup, or made again) is no longer a marker.
    for (const table of [this.docs, this.highlights, this.notes, this.cards, this.tasks, this.bookmarks, this.kept] as Table<any, string>[]) {
      table.hook("creating", (_key, row) => { if (row.gone && !row.deleted) delete row.gone; });
      table.hook("updating", (changes: any, _key, row) => ("deleted" in changes && !changes.deleted && row.gone ? { gone: undefined } : undefined));
    }
    // Another tab (running newer code) wants to upgrade this database. Dexie's own handler, which runs
    // after this one, closes the connection so the upgrade can go ahead and reopens it on the next
    // read or write, so this tab keeps working. It is still running the old code though, so reload it once.
    this.on("versionchange", (ev) => {
      if (ev.newVersion && ev.newVersion > 0) { this.outdated = true; reloadForUpgrade(); }
    });
  }
}

const RELOAD_KEY = "reader:upgrade-reload";
let reloadPlanned = false;

/**
 * Reloads the page once after another tab upgraded the database, at a moment that can't interrupt
 * anything: straight away when the tab is in the background, otherwise the next time it goes there
 * (screens save their drafts when the tab is hidden, hence the short wait). Never more than once a minute.
 */
export function reloadForUpgrade(): void {
  if (reloadPlanned || typeof document === "undefined" || typeof location === "undefined") return;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < 60_000) return;
  } catch { /* no session storage: carry on */ }
  reloadPlanned = true;
  const go = () => {
    if (document.visibilityState !== "hidden") return;
    document.removeEventListener("visibilitychange", go);
    setTimeout(() => {
      try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* ignore */ }
      location.reload();
    }, 1500);
  };
  document.addEventListener("visibilitychange", go);
  go();
}

// ── Legacy library migration ──────────────────────────────────────────────────
/** Where supabase-js keeps the session (set as `storageKey` in auth.ts). */
export const AUTH_STORAGE_KEY = "reader-auth";

/** The signed-in person saved by supabase-js, read straight from storage (no network), or null. */
export function readStoredSession(): { userId: string; email: string | null } | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    const user = s?.user || s?.currentSession?.user;
    return typeof user?.id === "string" && user.id ? { userId: user.id, email: typeof user.email === "string" ? user.email : null } : null;
  } catch {
    return null;
  }
}

/** The database name for a person: "reader-<userId>", or "reader-local" for local mode / signed out. */
export const dbNameFor = (userId: string | null) => (userId ? `reader-${userId}` : "reader-local");

// Always open the existing local library. Old cloud settings cannot turn login back on.
let userId: string | null = null;
let current: ReaderDB | null = null;
const userListeners = new Set<(id: string | null) => void>();
const writeListeners = new Set<() => void>();

/** The signed-in person's id, or null in local mode / while signed out. */
export const currentUserId = () => userId;

/** The current person's database (opened on first use). */
export function db(): ReaderDB {
  if (!current) current = new ReaderDB(dbNameFor(userId));
  return current;
}

/** Open a legacy or test store. Close it after use. */
export const openUserDB = (id: string | null) => new ReaderDB(dbNameFor(id));

/** Select an isolated legacy/test store. The application always uses reader-local. */
export function setCurrentUser(id: string | null): void {
  if (id === userId) return;
  userId = id;
  const old = current;
  current = null;
  old?.close();
  userListeners.forEach((f) => f(id));
}
export function onUserChange(f: (id: string | null) => void): () => void {
  userListeners.add(f);
  return () => userListeners.delete(f);
}

/** Repo calls this after each write so sync can push soon. */
export function notifyLocalWrite(): void {
  writeListeners.forEach((f) => f());
}
export function onLocalWrite(f: () => void): () => void {
  writeListeners.add(f);
  return () => writeListeners.delete(f);
}

// ── Errors ────────────────────────────────────────────────────────────
export const QUOTA_MESSAGE = "This device’s storage is full. To make room, remove saved pictures in Settings, under Backup and storage, or old voice recordings in Recovery.";

/** True for a full disk, however the browser or Dexie wraps it. */
export function isQuotaError(e: unknown): boolean {
  for (let x: any = e, i = 0; x && i < 4; x = x.inner || x.cause, i++) {
    if (x.name === "QuotaExceededError" || x.code === 22 || /quota/i.test(`${x.name || ""} ${x.message || ""}`)) return true;
  }
  return false;
}
export const OUTDATED_MESSAGE = "Paperdesk was updated in another tab. Reload this tab to keep saving.";
/** Throws a clear error (instead of Dexie's VersionError) once another tab has upgraded the database past this tab's code. */
export function assertCurrentVersion(d: ReaderDB): void {
  if (d.outdated) throw new Error(OUTDATED_MESSAGE);
}

const fullListeners = new Set<() => void>();
/** Runs when something of the library couldn't be saved because the device is full: what can be fetched again may make room. */
export const onStorageFull = (f: () => void) => { fullListeners.add(f); return () => { fullListeners.delete(f); }; };

const tellFull = () => fullListeners.forEach((f) => f());

// ── Room for a full disk ──────────────────────────────────────────────
// Even removing something writes a row. So the library keeps a little room back, and on a full disk gives that up,
// with the oldest copy of itself, so that what the person just did still gets through.
const RESERVE = "room-reserve";
export const RESERVE_BYTES = 1024 * 1024;

/** Puts the reserve aside, if it isn't there. Never throws: with no room for it there is simply none. */
export async function keepReserve(d: ReaderDB = db()): Promise<void> {
  try {
    if (await d.meta.where("key").equals(RESERVE).count()) return;
    const bytes = new Uint8Array(RESERVE_BYTES);
    // Random, so that the browser can't pack it into nearly nothing.
    for (let i = 0; i < bytes.length; i += 65_536) crypto.getRandomValues(bytes.subarray(i, i + 65_536));
    await d.meta.add({ key: RESERVE, value: bytes });
  } catch { /* no room, or another tab was first */ }
}

let making: Promise<boolean> | null = null;
/** Gives up the oldest copy of the library and the reserve. False when there was nothing to give up. */
function makeRoom(d: ReaderDB): Promise<boolean> {
  making ??= (async () => {
    const oldest = (await d.snapshots.orderBy("createdAt").primaryKeys())[0];
    const reserve = await d.meta.where("key").equals(RESERVE).count();
    if (oldest !== undefined) await d.snapshots.delete(oldest);
    if (reserve) await d.meta.delete(RESERVE);
    return oldest !== undefined || reserve > 0;
  })().catch(() => false).finally(() => { making = null; });
  return making;
}

/** Runs a write (one transaction) and, when the disk is full, makes room and tries it once more. */
export async function withRoom<T>(d: ReaderDB, work: () => PromiseLike<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ReaderError || !isQuotaError(e)) throw e;
    tellFull();
    if (!await makeRoom(d)) throw e;
    return await work();
  }
}

/** A full disk becomes ReaderError("quota"); anything else is returned unchanged. */
export function mapStorageError(e: unknown): unknown {
  if (e instanceof ReaderError || !isQuotaError(e)) return e;
  tellFull();
  return new ReaderError("quota", QUOTA_MESSAGE);
}

/** A fresh outbox version. */
export const outboxVersion = () => crypto.randomUUID();
