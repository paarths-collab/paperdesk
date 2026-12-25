// Several files at once. They are read one after the other and saved straight away. The list lives outside the screen,
// so bringing in a shelf of books goes on while you read, and is still there when you come back.
import { useSyncExternalStore } from "react";
import type { Doc } from "../lib/types";
import { fileKey, findBySource, findDoubles, importFile, moveDocs, removeFile, saveDoc, wasStopped } from "./deps";
import { bringOriginal, draftOf, keepFile, newDocOf, saidDouble, sortingOf } from "./draft-logic";
import { messageFor } from "./errors";
import { toast } from "./toast";

export type RowState = "waiting" | "working" | "added" | "known" | "double" | "failed" | "stopped";
export interface Row {
  id: number;
  file: File;
  state: RowState;
  /** How far it is, or why it couldn't be added. */
  text: string;
  /** Share of the work that is done, 0 to 1. */
  part: number;
  /** The item it became, the one that was already there, or the one it looks like. */
  doc?: Pick<Doc, "id" | "title">;
  /** Add it even if it looks like something in the library. */
  anyway?: boolean;
  /** Worth keeping the original of, and how many pictures are only in it. */
  worth?: boolean;
  left?: number;
}
export interface Queue { rows: Row[]; folder: string; keep: boolean }

let state: Queue = { rows: [], folder: "", keep: true };
let running = false, current: AbortController | null = null, seq = 0;
const watchers = new Set<() => void>();
const set = (change: Partial<Queue>) => { state = { ...state, ...change }; watchers.forEach((f) => f()); };
const edit = (id: number, change: Partial<Row>) => set({ rows: state.rows.map((r) => (r.id === id ? { ...r, ...change } : r)) });

export const queueNow = () => state;
export const useQueue = () => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, queueNow, queueNow);
export const isBusy = (r: Row) => r.state === "waiting" || r.state === "working";

const NO_ROOM = "There was no room to keep the original file too.";
/** All the list needs of an item. The rest would keep a whole shelf of books in memory. */
const light = ({ id, title }: Doc) => ({ id, title });

async function add(row: Row, signal: AbortSignal): Promise<Partial<Row>> {
  const key = await fileKey(row.file), known = await findBySource(key);
  if (known) return { state: "known", doc: light(known), text: (await bringOriginal(known, row.file)) ? "Its original file is now on this device too." : "" };
  const made = await importFile(row.file, (p) => edit(row.id, { text: p.text, part: p.total ? p.done / p.total : 0 }), { signal, key });
  const draft = draftOf(made, row.file), doc = newDocOf(draft, sortingOf(draft));
  const [like] = row.anyway ? [] : await findDoubles(doc, signal);
  if (like) return { state: "double", doc: light(like.doc), text: await saidDouble(like.doc) };
  signal.throwIfAborted();
  const saved = await saveDoc({ ...doc, folderId: state.folder });
  const fits = !made.keepOriginal || !state.keep || (await keepFile(saved.id, row.file));
  return { state: "added", doc: light(saved), worth: made.keepOriginal, left: made.left, text: fits ? "" : NO_ROOM };
}

/** Closing the window now would leave out the files that are still waiting: the browser asks first. */
const holdOn = (e: BeforeUnloadEvent) => e.preventDefault();

async function run() {
  if (running) return;
  running = true;
  window.addEventListener("beforeunload", holdOn);
  for (let row; (row = state.rows.find((r) => r.state === "waiting")); ) {
    current = new AbortController();
    edit(row.id, { state: "working", text: "Opening the file", part: 0 });
    let end: Partial<Row>;
    try { end = await add(row, current.signal); } catch (e) { end = wasStopped(e) ? { state: "stopped", text: "" } : { state: "failed", text: messageFor(e) }; }
    edit(row.id, { part: 0, ...end });
  }
  running = false;
  window.removeEventListener("beforeunload", holdOn);
  // Nobody is looking at the list any more: say that it is done.
  const n = state.rows.filter((r) => r.state === "added").length, open = state.rows.some((r) => r.state === "double" || r.state === "failed");
  if (!watchers.size && n) toast(`${n} file${n === 1 ? "" : "s"} added.${open ? " Some need a look under Add." : ""}`);
}

export function addFiles(files: File[], folder: string): void {
  const busy = state.rows.some(isBusy), rows = files.map((file): Row => ({ id: ++seq, file, state: "waiting", text: "", part: 0 }));
  // A new batch starts a new list; more files while one is being worked through join it.
  set(busy ? { rows: [...state.rows, ...rows] } : { rows, folder });
  void run();
}
/** Stops the one being read and leaves out those that are waiting. What was added stays. */
export function stopFiles(): void {
  set({ rows: state.rows.map((r) => (r.state === "waiting" ? { ...r, state: "stopped" } : r)) });
  current?.abort();
}
/** Has another go at a file, or adds one that looks like something in the library. */
export function retryFile(id: number, anyway = false): void {
  edit(id, { state: "waiting", text: "", doc: undefined, anyway });
  void run();
}
export const clearFiles = () => { if (!state.rows.some(isBusy)) set({ rows: [] }); };

/** Another folder, for those that were added already too. */
export async function setQueueFolder(folder: string): Promise<void> {
  const ids = state.rows.flatMap((r) => (r.state === "added" && r.doc ? [r.doc.id] : []));
  if (ids.length) await moveDocs(ids, folder);
  set({ folder });
}
/** Keep the originals on this device, or not: those that were added already follow. */
export async function setQueueKeep(keep: boolean): Promise<void> {
  set({ keep });
  for (const r of state.rows) {
    if (r.state !== "added" || !r.worth || !r.doc) continue;
    if (keep) edit(r.id, { text: (await keepFile(r.doc.id, r.file)) ? "" : NO_ROOM });
    else { await removeFile(r.doc.id); edit(r.id, { text: "" }); }
  }
}

// ── Files dropped somewhere in the app's window, on their way to the Add screen ──
let handed: File[] = [];
const HANDED = "paperdesk:files";
export function handOver(files: File[]): void { handed = files; window.dispatchEvent(new Event(HANDED)); }
export const takeFiles = (): File[] => { const f = handed; handed = []; return f; };
export function onHanded(f: () => void): () => void { window.addEventListener(HANDED, f); return () => window.removeEventListener(HANDED, f); }

const OURS = /\.(epub|pdf|docx|md|markdown|txt|html?|xhtml)$/i;
/** The files that were dropped, and those inside dropped folders (only kinds that can be read; a folder of books has all sorts of things in it). */
export async function filesIn(data: DataTransfer): Promise<File[]> {
  const entries = [...(data.items ?? [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.() ?? null);
  if (!entries.some((e) => e?.isDirectory)) return [...data.files];
  const plain = [...data.files], out: File[] = [];
  const open = async (e: FileSystemEntry) => {
    if (e.isFile) {
      const file = await new Promise<File | null>((done) => (e as FileSystemFileEntry).file(done, () => done(null)));
      if (file && OURS.test(file.name) && !file.name.startsWith(".")) out.push(file);
      return;
    }
    const reader = (e as FileSystemDirectoryEntry).createReader();
    // A folder is given out in portions, until an empty one.
    for (let some: FileSystemEntry[]; (some = await new Promise((done) => reader.readEntries(done, () => done([])))).length;) for (const x of some.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) await open(x);
  };
  // The list of dropped things is only there until the first pause, so all of it was taken above.
  for (const [i, e] of entries.entries()) { if (e?.isDirectory) await open(e); else if (plain[i]) out.push(plain[i]); }
  return out;
}
