// Backups and moving data in: a JSON backup of everything, a Markdown file of every highlight and note,
// importing a backup (merge, newer wins), and importing the prototype's export (library.html's
// "Export for the new app" button).
import { isGone } from "./gone";
import { resolve, type IdeaEdit } from "./concepts";
import { passageWords } from "./highlightWords";
import type { Doc, Folder, Highlight, Note, Position, Settings } from "./types";
import { db, STUDY_TABLES, type ReaderDB, type Revision, type StudyTable } from "./db";
import { lightDoc, wholeDoc } from "./content";
import type { StudyRows } from "./studyRows";
import { buildTree, pathLabel } from "./folders";
import { DEFAULT_SETTINGS, mergeRows, mergeSettings, safeColor, type Merged } from "./repo";
import { mdQuote, mdRemark } from "./mdLines";
import { sharedUrl } from "./shareable";
import { docToMarkdown, withNames } from "./notesMarkdown";

/** Learning and habits, each a list of its own; older backups don't have them. */
type StudyLists = { [T in StudyTable]?: StudyRows[T][] };
export interface Backup extends StudyLists {
  app: "paperdesk" | "reader";
  version: 1;
  exportedAt: number;
  docs: Doc[];
  /** Added with folders; older backups don't have it. */
  folders?: Folder[];
  highlights: Highlight[];
  /** Added with the Notes tab; older backups don't have it. */
  notes?: Note[];
  positions: Position[];
  settings: Settings;
  revisions?: Revision[];
  integrity?: { algorithm: "SHA-256"; checksum: string };
}

const hex = async (bytes: BufferSource): Promise<string> => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((n) => n.toString(16).padStart(2, "0")).join("");
export const checksum = (value: unknown) => hex(new TextEncoder().encode(JSON.stringify(value)));

type Table = { toArray(): Promise<unknown[]>; each(f: (row: unknown) => void): Promise<void> };
/** Row by row: taking a whole table in one go stops the page for as long as that takes. */
const oneByOne = async (t: Table): Promise<unknown[]> => { const rows: unknown[] = []; await t.each((row) => { rows.push(row); }); return rows; };

/**
 * Every row of a library as it is at one moment. Items come whole, or with `light` without any of their texts
 * (they stay in the items), read row by row, and without the version history.
 */
export function readLibrary(d: ReaderDB, light = false) {
  const study = STUDY_TABLES.map((t) => d[t]);
  const all = (t: unknown) => (light ? oneByOne(t as Table) : (t as Table).toArray()) as Promise<any[]>;
  return d.transaction("r", [d.docs, d.contents, d.highlights, d.positions, d.settings, d.folders, d.notes, d.revisions, ...study], async () => {
    const rows: Doc[] = [];
    const [, highlights, positions, settings, folders, notes, revisions, ...lists] = await Promise.all([
      // Each text is dropped as soon as its row is read, so they are never all in memory.
      light ? d.docs.each((x) => { rows.push(lightDoc({ ...x, text: x.text || "", apart: undefined })); }) : d.docs.toArray().then((x) => { rows.push(...x); }),
      all(d.highlights), all(d.positions), d.settings.get("me"), all(d.folders), all(d.notes), light ? Promise.resolve([]) : all(d.revisions),
      ...study.map(all),
    ]);
    const docs = light ? rows.map((x) => ({ ...x, text: "" })) : await Promise.all(rows.map((x) => wholeDoc(d, x)));
    return { docs, highlights: highlights as Highlight[], positions: positions as Position[], settings, folders: folders as Folder[], notes: notes as Note[], revisions: revisions as Revision[], study: Object.fromEntries(STUDY_TABLES.map((t, i) => [t, lists[i]])) as StudyLists };
  });
}

async function collect(light: boolean): Promise<Backup> {
  const library = await readLibrary(db(), light);
  // What was deleted for good leaves no trace in a copy: its empty marker stays out.
  const here = <T,>(rows: T[]) => rows.filter((r) => !isGone(r));
  const { settings: rawSettings, revisions } = library;
  const [docs, highlights, positions, folders, notes] = [here(library.docs), here(library.highlights), here(library.positions), library.folders, here(library.notes)];
  const study = Object.fromEntries(Object.entries(library.study).map(([t, rows]) => [t, here(rows as object[])])) as unknown as StudyLists;
  return {
    app: "paperdesk",
    version: 1,
    exportedAt: Date.now(),
    docs: docs.sort((a, b) => Number(a.deleted) - Number(b.deleted) || b.addedAt - a.addedAt),
    folders,
    highlights,
    notes: notes.sort((a, b) => b.updatedAt - a.updatedAt),
    positions,
    settings: mergeSettings(DEFAULT_SETTINGS, rawSettings),
    revisions,
    ...study,
  };
}

/** A larger library comes out in several files: an import reads a file in one piece, and takes no more than 512 MB. */
export const PART_BYTES = 400 * 1024 * 1024;
const breathe = () => new Promise<void>((r) => setTimeout(r));
/** Lets the page answer whenever the work has held it for a moment. */
function turns() {
  let since = performance.now();
  return async () => { if (performance.now() - since < 30) return; await breathe(); since = performance.now(); };
}

/** The lists every part has in full: small, and the other rows lean on them. */
const IN_EVERY_PART = ["folders", "feeds", "presets"];

/** Which item a row goes with ("" for what stands by itself). */
const itemOf = (list: string, row: any): string =>
  list === "docs" ? row.id : list === "positions" ? row.docId : list === "revisions" ? (row.table === "docs" || row.table === "positions" ? row.rowId : row.row?.docId || "") : row.docId || "";

/** A file is put together from pieces of about this many characters: a Blob for every row takes far longer. */
const PIECE = 1024 * 1024;
type Row = { list: string; json: string };
type Piece = Blob | string;
/** The rows of one list in one file: the pieces made so far, and the rows waiting for the next one. */
type Filling = { pieces: Piece[]; waiting: string[]; length: number };

/**
 * A backup as the pieces of one or more files of at most `limit` bytes, each complete by itself: an item goes with
 * its highlights, notes, cards and history. Usually that is one file. Each still needs its integrity section and
 * closing brace. It is put together row by row, never as one long string, unless `piece` says so.
 * (An item that is larger than the limit on its own still gets a part to itself.)
 */
async function partsOf(backup: Backup, limit = Infinity, piece = PIECE): Promise<Piece[][]> {
  const lists = Object.entries(backup).filter(([, v]) => Array.isArray(v)) as [string, unknown[]][];
  const items = new Map<string, { list: string; row: unknown }[]>();
  const every: Row[] = [];
  for (const [list, rows] of lists) {
    for (const [i, row] of rows.entries()) {
      if (IN_EVERY_PART.includes(list)) { every.push({ list, json: JSON.stringify(row) }); continue; }
      const item = itemOf(list, row) || `${list}:${i}`;
      const group = items.get(item);
      if (group) group.push({ list, row }); else items.set(item, [{ list, row }]);
    }
  }
  const encoder = new TextEncoder();
  // Only a limit needs sizes: encoding every row a second time would be work for nothing.
  const sizeOf = (rows: Row[]) => (limit === Infinity ? 0 : rows.reduce((sum, r) => sum + encoder.encode(r.json).length + 1, 0));
  const close = (f: Filling) => {
    if (!f.waiting.length) return;
    const text = `${f.pieces.length ? "," : ""}${f.waiting.join(",")}`;
    f.pieces.push(piece === Infinity ? text : new Blob([text]));
    f.waiting = []; f.length = 0;
  };
  const add = (part: Map<string, Filling>, rows: Row[]) => {
    for (const r of rows) {
      const f = part.get(r.list)!;
      f.waiting.push(r.json);
      if ((f.length += r.json.length) >= piece) close(f);
    }
  };
  const start = () => {
    const part = new Map<string, Filling>(lists.map(([list]) => [list, { pieces: [], waiting: [], length: 0 }]));
    add(part, every);
    return part;
  };
  const base = sizeOf(every) + 1024;
  const parts = [start()];
  let size = base, holds = false;
  const turn = turns();
  for (const group of items.values()) {
    const rows: Row[] = [];
    for (const { list, row } of group) { rows.push({ list, json: JSON.stringify(row) }); await turn(); }
    const n = sizeOf(rows);
    if (size + n > limit && holds) { parts.push(start()); size = base; }
    add(parts.at(-1)!, rows);
    size += n; holds = true;
  }
  await breathe();
  return parts.map((part) => {
    // The same characters as JSON.stringify of the whole backup, which is what the checksum is checked against.
    const pieces: Piece[] = ["{"];
    for (const [key, value] of Object.entries(backup)) {
      if (value === undefined) continue;
      pieces.push(`${pieces.length > 1 ? "," : ""}${JSON.stringify(key)}:`);
      const f = part.get(key);
      if (!f) { pieces.push(JSON.stringify(value)); continue; }
      close(f);
      pieces.push("[");
      for (const p of f.pieces) pieces.push(p);
      pieces.push("]");
    }
    return pieces;
  });
}

/** What ends a file, after the last list: the checksum of everything before it (with the brace it then lacks). */
const seal = async (bytes: BufferSource) => `,"integrity":${JSON.stringify({ algorithm: "SHA-256", checksum: await hex(bytes) })}}`;

async function filesOf(backup: Backup, limit = Infinity): Promise<Blob[]> {
  const files: Blob[] = [];
  for (const pieces of await partsOf(backup, limit)) {
    files.push(new Blob([...pieces, await seal(await new Blob([...pieces, "}"]).arrayBuffer())], { type: "application/json" }));
  }
  return files;
}

/**
 * Library content, complete Trash rows and local history as a consistent JSON file.
 * Credentials, raw voice recordings and the original PDF and EPUB files are excluded.
 */
export async function exportAll(): Promise<Blob> {
  return (await filesOf(await collect(false)))[0];
}

/**
 * The same for the copies kept on this device: without the texts of items, which are still here, and without
 * the version history. That is small, so it is one string, which is far quicker than going through a file.
 */
export async function exportCopy(): Promise<{ json: string; size: number }> {
  const [pieces] = await partsOf(await collect(true), Infinity, Infinity);
  // Each step over the whole string has a turn to itself, so that together they never hold the page.
  await breathe();
  const body = pieces.join("");
  await breathe();
  const bytes = new TextEncoder().encode(`${body}}`);
  const end = await seal(bytes);
  return { json: body + end, size: bytes.length - 1 + end.length };
}

/** The same, to take elsewhere: one file, or several when the library is too large for one that could be brought back. */
export async function exportFiles(limit = PART_BYTES): Promise<Blob[]> {
  return filesOf(await collect(false), limit);
}

/** A copy kept on this device as a backup file: the texts of its items put back in, and the version history. */
export async function snapshotFiles(json: string, limit = PART_BYTES): Promise<Blob[]> {
  const { integrity: _, ...backup } = JSON.parse(json) as Backup;
  const d = db();
  const docs: Doc[] = [];
  for (const row of backup.docs) {
    // A copy from before texts were left out has them: then it keeps its own.
    const stored = row.apart ? await d.docs.get(row.id) : undefined;
    docs.push(await wholeDoc(d, stored ? { ...row, html: stored.html, text: stored.text, apart: stored.apart } : row));
  }
  const revisions = backup.revisions?.length ? backup.revisions : await d.revisions.toArray();
  return filesOf({ ...backup, docs, revisions }, limit);
}

/** Every highlight and its note, grouped by article (the most recently highlighted first), then the notes written in the Notes tab. */
export async function exportNotesMarkdown(): Promise<Blob> {
  const d = db();
  const [docs, highlights, folders, allNotes, kept] = await Promise.all([d.docs.toArray(), d.highlights.toArray(), d.folders.toArray(), d.notes.toArray(), d.kept.toArray()]);
  // The ideas the person renamed or joined, by the key a link holds.
  const edits = new Map(kept.filter((k) => !k.deleted && !k.docId && k.kind === "concepts" && k.key.startsWith("edit:")).map((k) => [k.key.slice(5), k.data as IdeaEdit]));
  const ideas = [...edits.keys()].flatMap((key) => { const name = edits.get(resolve(key, edits))?.name; return name ? [[`idea:${key}`, name] as const] : []; });
  const tree = buildTree(folders);
  const byId = new Map(docs.map((x) => [x.id, x]));
  const groups = new Map<string, Highlight[]>();
  for (const h of highlights) if (!h.deleted) groups.set(h.docId, [...(groups.get(h.docId) || []), h]);
  const order = [...groups.entries()].sort((a, b) => Math.max(...b[1].map((h) => h.created)) - Math.max(...a[1].map((h) => h.created)));
  const out = ["# Highlights and notes", "", `Exported from Paperdesk on ${new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}.`, ""];
  for (const [docId, hs] of order) {
    const doc = byId.get(docId);
    out.push(`## ${doc?.title?.trim() || "Untitled"}${doc?.deleted ? " (removed from the library)" : ""}`, "");
    const meta = [doc?.author, doc?.siteName, doc && sharedUrl(doc) ? `<${doc.url}>` : ""].filter(Boolean).join(" · ");
    if (meta) out.push(meta, "");
    const where = doc?.folderId ? pathLabel(tree, doc.folderId) : "";
    if (where) out.push(`Folder: ${where}`, "");
    for (const h of hs.sort((a, b) => a.start - b.start)) {
      if (h.section) out.push(`*${h.section}*`, "");
      out.push(mdQuote(passageWords(h) || ""), "");
      // A saved word is kept in this copy with what it means.
      if (h.lookup?.meaning.trim()) out.push(`**Meaning:** ${mdRemark(h.lookup.meaning)}`, "");
      if (h.note.trim()) out.push(`**Note:** ${mdRemark(h.note)}`, "");
    }
  }
  if (!order.length) out.push("No highlights yet.", "");
  const notes = allNotes.filter((x) => !x.deleted).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  if (notes.length) {
    const names = new Map([...docs.map((x) => [`item:${x.id}`, x.title] as const), ...allNotes.map((x) => [`note:${x.id}`, x.title] as const), ...ideas]);
    out.push("---", "", "# Notes", "");
    for (const x of notes) {
      const edited = new Date(x.updatedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
      // The note's own headings sit under its title.
      const body = docToMarkdown(withNames(x.doc, names), { shiftHeadings: 2 }).trim();
      out.push(`## ${x.title.trim() || "Untitled note"}`, "", `*Edited ${edited}*`, "", body, "");
    }
  }
  return new Blob([out.join("\n")], { type: "text/markdown;charset=utf-8" });
}

async function readJSON(file: Blob): Promise<any> {
  if (file.size > 512 * 1024 * 1024) throw new Error("That backup is too large to open here (over 512 MB). The existing library has not been changed.");
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error("Couldn't read that file.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Paperdesk backup (it isn't JSON).");
  }
}
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** What an import tells the caller beyond the counts: set when no safety snapshot could be taken. */
export interface ImportResult extends Merged {
  warning?: string;
  /** Items brought in whose larger pictures are only in an original file that isn't on this device. */
  needFile?: number;
}

/** A timestamp in the future would beat every real edit forever, so it becomes `now`. Rows without a number are left for the normalisers. */
const clampTimes = <T,>(rows: T[], now: number, key = "updatedAt"): T[] =>
  rows.map((r: any) => (r && typeof r === "object" && typeof r[key] === "number" && r[key] > now ? { ...r, [key]: now } : r));

const MAX_REVISIONS_PER_ITEM = 25;
/** At most 25 (the newest) imported revisions per item, like keepRevision keeps. */
function trimRevisions(revisions: any[]): any[] {
  const by = new Map<string, any[]>();
  for (const r of revisions) { const k = `${r.table}:${r.rowId}`; by.set(k, [...(by.get(k) || []), r]); }
  // What lost in a clash between devices is kept before the everyday versions, as keepRevision does.
  const lost = (r: any) => Number(r.reason === "sync-conflict");
  return [...by.values()].flatMap((list) => list.sort((a, b) => lost(b) - lost(a) || b.savedAt - a.savedAt).slice(0, MAX_REVISIONS_PER_ITEM));
}

/** Throws a readable error unless `data` is a complete, undamaged Paperdesk backup. */
export async function checkBackup(data: any): Promise<void> {
  // Validate the original payload unchanged so pre-rename checksums still match.
  if ((data?.app !== "paperdesk" && data?.app !== "reader") || typeof data.version !== "number") throw new Error("That file isn't a Paperdesk backup.");
  if (data.version > 1) throw new Error("That backup is from a newer version of Paperdesk. Update the app, then try again.");
  if (data.version !== 1) throw new Error("That backup version isn't supported.");
  if (data.integrity !== undefined) {
    const { integrity, ...content } = data;
    if (!integrity || typeof integrity !== "object" || Array.isArray(integrity)) throw new Error("The backup's integrity section is not valid, so it can't be checked. The existing library has not been changed.");
    if (integrity.algorithm !== "SHA-256" || integrity.checksum !== await checksum(content)) throw new Error("The backup failed its integrity check. It may be damaged; the existing library has not been changed.");
  }
  for (const table of ["docs", "highlights", "positions", "folders", "notes", ...STUDY_TABLES]) {
    if (data[table] === undefined && !["docs", "highlights", "positions"].includes(table)) continue;
    if (!Array.isArray(data[table]) || data[table].some((r: any) => !r || typeof r !== "object" || typeof r[table === "positions" ? "docId" : "id"] !== "string" || !r[table === "positions" ? "docId" : "id"])) throw new Error(`The backup contains invalid ${table}. The existing library has not been changed.`);
  }
}

/** Merges a Paperdesk backup into the current library: a row is taken when it is new or newer. */
export async function importAll(file: File): Promise<ImportResult> {
  const data = await readJSON(file);
  if (data?.app === "reader-prototype") return importPrototype(file);
  await checkBackup(data);
  // A library too large to snapshot (or a snapshot that fails) must not block the import: carry on and say so.
  const { safetySnapshot } = await import("./recovery");
  const snap = await safetySnapshot();
  const now = Date.now();
  const revisions = trimRevisions(clampTimes(arr(data.revisions).filter((r) => r && typeof r.id === "string" && typeof r.rowId === "string" && ["docs", "folders", "notes", "highlights", "positions", "settings", ...STUDY_TABLES].includes(r.table) && Number.isFinite(r.savedAt) && r.row && typeof r.row === "object"), now, "savedAt"));
  const settings = data.settings && typeof data.settings === "object" ? clampTimes([data.settings], now)[0] : null;
  const study = Object.fromEntries(STUDY_TABLES.map((t) => [t, clampTimes(arr(data[t]), now)])) as StudyLists;
  const merged = await mergeRows({ docs: clampTimes(arr(data.docs), now), folders: clampTimes(arr(data.folders), now), highlights: clampTimes(arr(data.highlights), now), notes: clampTimes(arr(data.notes), now), positions: clampTimes(arr(data.positions), now), settings, revisions, ...study });
  const needFile = await withoutFile(arr(data.docs));
  return { ...merged, ...(needFile ? { needFile } : {}), ...(snap.warning ? { warning: snap.warning } : {}) };
}

/** How many of a file's items show pictures that are only in their original file, which isn't here. */
async function withoutFile(docs: any[]): Promise<number> {
  const d = db();
  let n = 0;
  for (const x of docs) {
    if (x && !x.deleted && typeof x.html === "string" && /<img[^>]+data-asset=/.test(x.html) && (await d.docs.get(x.id))?.deleted === false && !await d.files.where("docId").equals(x.id).count()) n++;
  }
  return n;
}

// ── The prototype's export ────────────────────────────────────────────
/** Plain text of article HTML, one paragraph per block, blank lines between (DOMParser in the browser; a simple fallback elsewhere). */
export function htmlToText(html: string): string {
  if (!html) return "";
  const blocky = html.replace(/<\/(p|h[1-6]|li|blockquote|figcaption|pre|tr|div|section|article|table|ul|ol|figure)\s*>|<br\s*\/?>/gi, (m) => m + "\n\n");
  let text: string;
  if (typeof DOMParser !== "undefined") {
    const body = new DOMParser().parseFromString(blocky, "text/html").body;
    body.querySelectorAll("script, style, template").forEach((e) => e.remove());
    text = body.textContent || "";
  } else {
    const ents: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    text = blocky
      .replace(/<(script|style|template)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) =>
        e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ents[e.toLowerCase()] ?? m,
      );
  }
  return text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");
}

const PREFIX = "reader-proto:";
const asObj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});
const n = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const s = (v: unknown, d = "") => (typeof v === "string" ? v : d);

/** The prototype's settings keys as one Settings (null when it saved none). */
export function prototypeSettings(get: (key: string) => unknown, at: number): Settings | null {
  const SHARED = ["mode", "size", "leading", "width", "justify"];
  const shared = asObj(get(PREFIX + "settings"));
  const legacy = asObj(get(PREFIX + "app:settings")); // before the shared key existed
  const view = (v: string) => asObj(get(`${PREFIX}settings:${v}`));
  const pocket = view("pocket"), studio = view("studio"), app = view("app");
  const colors = get(PREFIX + "hl-colors");
  const any = [shared, legacy, pocket, studio, app].some((o) => Object.keys(o).length) || Array.isArray(colors);
  if (!any) return null;
  const sh: Record<string, unknown> = {};
  for (const k of SHARED) sh[k] = k in shared ? shared[k] : legacy[k];
  return mergeSettings(DEFAULT_SETTINGS, {
    ...sh,
    tones: { pocket: asObj(pocket.tones), studio: asObj(studio.tones), app: asObj(app.tones) },
    font: { pocket: pocket.font, studio: studio.font },
    dim: typeof pocket.dim === "number" ? pocket.dim : studio.dim,
    colors: Array.isArray(colors) ? colors : undefined,
    updatedAt: at,
  });
}

export interface PrototypeImportOptions {
  /** Makes a doc's duplicate-check key from its link (defaults to extract's sourceKeyForUrl). */
  sourceKeyForUrl?: (url: string) => string;
}

/**
 * Imports the prototype's export: its IndexedDB docs (ids kept, so highlights match) and its
 * localStorage (highlights, place, progress, finished, last opened, settings, highlight colours).
 * Highlights of items removed in the prototype come in under a removed item, so they come back if the
 * same link or PDF is added again (and show in the notes export). Merges like importAll.
 */
export async function importPrototype(file: File, opts: PrototypeImportOptions = {}): Promise<ImportResult> {
  const data = await readJSON(file);
  if (data?.app !== "reader-prototype") throw new Error("That file isn't an export from the original prototype.");
  const at = Math.min(n(data.exportedAt, Date.now()), Date.now()); // never in the future
  const local = asObj(data.local);
  const get = (key: string): unknown => {
    const raw = local[key];
    if (typeof raw !== "string") return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  };
  let keyFor = opts.sourceKeyForUrl;
  if (!keyFor) {
    try {
      keyFor = (await import("./extract/index")).sourceKeyForUrl;
    } catch {
      keyFor = undefined; // keep the prototype's own keys
    }
  }
  const urlKey = (url: string, fallback: string) => {
    if (!url || !keyFor) return fallback;
    try {
      return keyFor(url) || fallback;
    } catch {
      return fallback;
    }
  };

  const docs: Doc[] = [];
  const seen = new Set<string>();
  for (const p of arr(data.docs)) {
    const id = p && (typeof p.id === "string" || typeof p.id === "number") ? String(p.id) : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const url = s(p.url);
    const html = s(p.html);
    const proto = s(p.sourceKey);
    const progress = n(get(`${PREFIX}${id}:progress`));
    const goal = get(`${PREFIX}${id}:goal`);
    docs.push({
      ...(typeof goal === "string" && goal ? { goal } : {}),
      id,
      kind: ["article", "pdf", "book", "web-summary"].includes(p.kind) ? p.kind : "article",
      title: s(p.title) || "Untitled",
      author: s(p.author),
      siteName: s(p.source),
      url,
      sourceKey: proto.startsWith("pdf:") ? proto : url ? urlKey(url, proto) : proto,
      html,
      text: htmlToText(html),
      words: n(p.words),
      leadImage: s(p.image),
      published: "",
      summary: s(p.summary),
      genre: s(p.genre),
      tags: arr(p.tags).filter((t) => typeof t === "string"),
      userSet: asObj(p.userSet),
      previewOnly: false,
      folderId: "",
      extractor: "prototype",
      addedAt: n(p.added, at),
      openedAt: n(get(`${PREFIX}${id}:opened`)),
      progress: Math.max(0, Math.min(1, progress)),
      done: get(`${PREFIX}${id}:done`) === true,
      updatedAt: at,
      deleted: false,
    });
  }

  // Removed in the prototype: sourceKey → id (library.js "reader-proto:removed-sources").
  const removed = new Map<string, string>();
  for (const [key, id] of Object.entries(asObj(get(PREFIX + "removed-sources")))) if (typeof id === "string") removed.set(id, key);

  const highlights: Highlight[] = [];
  const positions: Position[] = [];
  for (const key of Object.keys(local)) {
    const m = key.startsWith(PREFIX) && key.match(/^reader-proto:(.+):hl$/);
    if (!m) continue;
    const docId = m[1];
    const list = arr(get(key)).filter((h) => h && typeof h === "object" && typeof h.text === "string");
    if (!list.length) continue;
    if (!seen.has(docId)) {
      // A removed item: keep a removed placeholder so its highlights have a home.
      const k = removed.get(docId) || "";
      seen.add(docId);
      docs.push({
        id: docId, kind: k.startsWith("pdf:") ? "pdf" : "article", title: "", author: "", siteName: "", url: "",
        sourceKey: k.startsWith("url:") ? urlKey("https://" + k.slice(4), k) : k,
        html: "", text: "", words: 0, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {},
        previewOnly: false, folderId: "", extractor: "prototype", addedAt: at, openedAt: 0, progress: 0, done: false, updatedAt: at, deleted: true,
      });
    }
    for (const h of list) {
      const start = n(h.start), end = n(h.end, start + h.text.length);
      const row: Highlight = {
        id: s(h.id) || `${docId}-${start}-${end}`,
        docId,
        color: safeColor(h.color),
        note: s(h.note),
        start,
        end,
        text: h.text,
        prefix: s(h.prefix),
        suffix: s(h.suffix),
        created: n(h.created, at),
        updatedAt: at,
        deleted: false,
      };
      if (typeof h.section === "string" && h.section) row.section = h.section;
      highlights.push(row);
    }
  }
  for (const id of seen) {
    const a = asObj(get(`${PREFIX}${id}:anchor`));
    if (typeof a.o === "number" && Number.isFinite(a.o)) positions.push({ docId: id, offset: Math.max(0, Math.round(a.o)), snippet: s(a.x), updatedAt: Math.min(n(a.t, at), Date.now()) });
  }

  // The same safety snapshot as importAll, and the same rule: it can't block the import.
  const { safetySnapshot } = await import("./recovery");
  const snap = await safetySnapshot();
  const merged = await mergeRows({ docs, highlights, positions, settings: prototypeSettings(get, at) });
  return snap.warning ? { ...merged, warning: snap.warning } : merged;
}
