// Files on their way in. One by itself is shown before it is saved; several are read one after the other and saved
// straight away. Both live outside the screen, so the reading goes on while you are elsewhere, and what isn't saved
// yet is still there when you come back.
import { useSyncExternalStore } from "react";
import type { Doc } from "../lib/types";
import { fileKey, findBySource, findDoubles, importFile, moveDocs, removeFile, saveDoc, wasStopped } from "./deps";
import type { Progress } from "../lib/import";
import { bringOriginal, draftOf, keepFile, newDocOf, pdfAgain, readingTime, saidDouble, sortingOf, type Draft } from "./draft-logic";
import { messageFor } from "./errors";
import type { Status } from "./StatusLine";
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
  doc?: Pick<Doc, "id" | "title" | "lang">;
  /** Add it even if it looks like something in the library. */
  anyway?: boolean;
  /** Worth keeping the original of, and how many pictures are only in it. */
  worth?: boolean;
  left?: number;
}
/** The file that is shown before it is saved: being read (`progress`), ready (`draft`), or how it ended. */
export interface One {
  file: File; progress: Progress | null; draft: Draft | null; status: Status;
  /** How it ended has been on the screen. */
  seen?: boolean;
  /** A text file whose letters had to be guessed: the alphabet it was read with. The person can say another. */
  encoding?: string;
}
export interface Queue { rows: Row[]; folder: string; keep: boolean; one: One | null }

let state: Queue = { rows: [], folder: "", keep: true, one: null };
let running = false, current: AbortController | null = null, seq = 0;
const watchers = new Set<() => void>();
const set = (change: Partial<Queue>) => { state = { ...state, ...change }; watchers.forEach((f) => f()); };
const edit = (id: number, change: Partial<Row>) => set({ rows: state.rows.map((r) => (r.id === id ? { ...r, ...change } : r)) });

export const queueNow = () => state;
export const useQueue = () => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, queueNow, queueNow);
export const isBusy = (r: Row) => r.state === "waiting" || r.state === "working";

const NO_ROOM = "There was no room to keep the original file too.";
/** All the list needs of an item. The rest would keep a whole shelf of books in memory. */
const light = ({ id, title, lang }: Doc) => ({ id, title, lang });

async function add(row: Row, signal: AbortSignal): Promise<Partial<Row>> {
  const have = async (doc: Doc): Promise<Partial<Row>> => ({ state: "known", doc: light(doc), text: (await bringOriginal(doc, row.file)) ? "Its original file is now on this device too." : "" });
  const key = await fileKey(row.file), known = certain(key) ? await findBySource(key) : undefined;
  if (known) return have(known);
  // The file that is shown and waits to be saved, brought again under another date: it would come in twice.
  if (certain(key) && state.one?.draft?.sourceKey === key) {
    set({ rows: state.rows.filter((r) => r.id !== row.id) });
    return {};
  }
  const made = await importFile(row.file, (p) => edit(row.id, { text: p.text, part: p.total ? p.done / p.total : 0 }), { signal, key });
  const again = await pdfAgain(made, row.file);
  if (again.known) return have(again.known);
  const draft = draftOf({ ...made, sourceKey: again.sourceKey }, row.file), doc = newDocOf(draft, sortingOf(draft));
  const like = row.anyway ? undefined : again.like ?? (await findDoubles(doc, signal))[0]?.doc;
  if (like) return { state: "double", doc: light(like), text: await saidDouble(like) };
  signal.throwIfAborted();
  const saved = await saveDoc({ ...doc, folderId: state.folder });
  const fits = !made.keepOriginal || !state.keep || (await keepFile(saved.id, row.file));
  return { state: "added", doc: light(saved), worth: made.keepOriginal, left: made.left, text: fits ? "" : NO_ROOM };
}

/** A key made of the content is the file itself. A name and size only may be: see pdfAgain. */
const certain = (key: string) => key.startsWith("file:");

/** Closing the window now would leave out the files that are still waiting: the browser asks first. */
const holdOn = (e: BeforeUnloadEvent) => e.preventDefault();

async function run() {
  if (running) return;
  running = true;
  window.addEventListener("beforeunload", holdOn);
  for (let row; (row = state.rows.find((r) => r.state === "waiting")); ) {
    // One file at a time: two large ones at once are more than a phone can hold.
    if (state.one?.progress) { await reading; continue; }
    current = new AbortController();
    edit(row.id, { state: "working", text: "Opening the file", part: 0 });
    let end: Partial<Row>;
    try { end = await add(row, current.signal); } catch (e) { end = wasStopped(e) ? { state: "stopped", text: "" } : { state: "failed", text: messageFor(e) }; }
    edit(row.id, { part: 0, ...end });
  }
  running = false;
  if (!state.one?.progress) window.removeEventListener("beforeunload", holdOn);
  // Nobody is looking at the list any more: say that it is done.
  const n = state.rows.filter((r) => r.state === "added").length, open = state.rows.some((r) => r.state === "double" || r.state === "failed");
  if (!watchers.size && n) toast(`${n} file${n === 1 ? "" : "s"} added.${open ? " Some need a look under Add." : ""}`);
}

const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export function addFiles(files: File[], folder: string): void {
  const busy = state.rows.some(isBusy), rows = files.map((file): Row => ({ id: ++seq, file, state: "waiting", text: "", part: 0 }));
  // More files while one is being worked through join the list. A new batch starts afresh, but for those that still
  // wait for an answer: nothing else would say that they aren't in the library.
  const stay = busy ? state.rows : state.rows.filter((r) => (r.state === "double" || r.state === "failed") && !files.some((f) => sameFile(f, r.file)));
  set({ rows: [...stay, ...rows], folder: busy ? state.folder : folder });
  void run();
}

// ── One file, shown before it is saved ──
let reading: Promise<void> = Promise.resolve(), stopOne: AbortController | null = null;
const editOne = (change: Partial<One>) => { if (state.one) set({ one: { ...state.one, ...change } }); };

async function read(file: File, signal: AbortSignal, encoding?: string): Promise<Partial<One>> {
  const have = async (twin: Doc): Promise<Partial<One>> => ({ status: { text: "", twin, more: (await bringOriginal(twin, file)) ? " Its original file is now on this device too." : undefined } });
  const key = await fileKey(file), known = certain(key) ? await findBySource(key).catch(() => undefined) : undefined;
  if (known) return have(known);
  const made = await importFile(file, (p) => { if (!signal.aborted) editOne({ progress: p }); }, { signal, key, encoding });
  const again = await pdfAgain(made, file);
  if (again.known) return have(again.known);
  const status = { text: `Ready to save: ${made.pages ? `${made.pages} page${made.pages === 1 ? "" : "s"}, ` : ""}about ${readingTime(made.result.words)} of reading.` };
  return { status, encoding: made.encoding, draft: { ...draftOf({ ...made, sourceKey: again.sourceKey }, file), like: again.like, forget: dropOne } };
}

export function readOne(file: File, encoding?: string): void {
  stopOne?.abort();
  const stop = (stopOne = new AbortController());
  window.addEventListener("beforeunload", holdOn);
  set({ one: { file, progress: { text: "Opening the file", done: 0, total: 0 }, draft: null, status: null, encoding } });
  reading = (async () => {
    let end: Partial<One>;
    try { end = await read(file, stop.signal, encoding); } catch (e) { end = { status: wasStopped(e) ? null : { text: messageFor(e), err: true } }; }
    if (stopOne !== stop || stop.signal.aborted) return;
    stopOne = null;
    if (!running) window.removeEventListener("beforeunload", holdOn);
    editOne({ ...end, progress: null, seen: false });
    if (!watchers.size && end.draft) toast(`“${end.draft.result.title}” is ready, but not saved yet. You’ll find it under Add.`, true);
  })();
}

export function cancelOne(): void {
  stopOne?.abort();
  stopOne = null;
  reading = Promise.resolve();
  if (!running) window.removeEventListener("beforeunload", holdOn);
  editOne({ progress: null, draft: null, status: { text: "Stopped. Nothing was added." }, seen: false });
}

/** How the file ended is on the screen now. */
export function seeOne(): void {
  if (state.one && !state.one.progress && !state.one.seen) editOne({ seen: true });
}
/** The screen is left: a file that nothing is left to do with is forgotten, once how it ended has been seen. */
export function dropSeen(): void {
  if (state.one && !state.one.progress && !state.one.draft && state.one.seen) set({ one: null });
}

/** It was saved, or thrown away. */
export function dropOne(): void {
  stopOne?.abort();
  stopOne = null;
  reading = Promise.resolve();
  if (!running) window.removeEventListener("beforeunload", holdOn);
  set({ one: null });
}

/** Files that were chosen or dropped: one by itself is shown first, unless something is still on its way. */
export function takeIn(files: File[], folder: string): "one" | "list" | null {
  const { one, rows } = state;
  // The same file again while it is on its way would only come in twice.
  const fresh = one && (one.progress || one.draft) ? files.filter((f) => !sameFile(f, one.file)) : files;
  if (!fresh.length) return null;
  if (fresh.length === 1 && !rows.some(isBusy) && !one?.progress && !one?.draft) { readOne(fresh[0]); return "one"; }
  if (one && !one.progress && !one.draft) set({ one: null });
  addFiles(fresh, folder);
  return "list";
}

/** A dropped folder with nothing in it that can be read. */
export const NOTHING_THERE = "Nothing in this folder can be opened here. Paperdesk reads books and documents, such as EPUB, PDF, Word, Kindle files and saved letters.";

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

const OURS = /\.(eml|epub|pdf|docx|md|markdown|txt|html?|xhtml|mobi|prc|azw[34]?|fb2|fbz|fb2\.zip|rtf|odt|odp|pptx|mht|mhtml|webarchive)$/i;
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
