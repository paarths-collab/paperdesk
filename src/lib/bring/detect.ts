// One door for every kind of file: what each one is, is told from what is inside it, not from its name.
// Everything is read here on the device; nothing is sent anywhere.
import { decodeText, isText } from "../import/decode";
import { openZip } from "../import/zip";
import { startWork, type Progress, type Work } from "../import/steps";
import { isAppleDb, isAppleHtml, isAppleLibrary, isAppleText, readAppleDb, readAppleHtml, readAppleText } from "./apple";
import { isHypothesisCsv, isHypothesisJson, readHypothesisCsv, readHypothesisJson } from "./hypothesis";
import { isClippings, readClippings } from "./kindle-clippings";
import { isKindleCsv, readKindleCsv } from "./kindle-csv";
import { isKindleHtml, readKindleHtml } from "./kindle-html";
import { isKoboDb, readKoboDb } from "./kobo-db";
import { bookName, isAnnot, readAnnot, readKoboText } from "./kobo-files";
import { isPlayMarkdown, readPlayDocx, readPlayHtml, readPlayMarkdown } from "./play";
import { isReadwise, readReadwise } from "./readwise";
import { isSqlite, openSqlite, type Database } from "./sqlite";
import { isTakeout, readTakeout } from "./takeout";
import { same } from "./text";
import { emptyRead, type Read, type Source } from "./types";
import { isZoteroHtml, isZoteroMarkdown, readZoteroHtml, readZoteroMarkdown } from "./zotero";

export interface Sorted {
  read: Read;
  /** Books themselves (EPUB, PDF and the like): they are added the ordinary way. */
  bookFiles: File[];
}

const MB = 1024 * 1024;
const TEXT_MOST = 40 * MB, DB_MOST = 600 * MB;
const BOOK_NAME = /\.(epub|pdf|mobi|azw3?|kfx|fb2|cbz|cbr)$/i;

const LIST = "is a list of saved links, not highlights from a book. Lists are brought in separately, so nothing was taken from it.";
const NOTEBOOK = "is a saved copy of Amazon’s notebook page. Paperdesk can’t use this page yet. The other Kindle ways above work.";
const TOLINO = "looks like a notes file from a Tolino reader. Paperdesk can’t read those yet.";
const UNKNOWN = "isn’t a highlights file Paperdesk knows. If it is a book or a document, add it from the Add screen.";

function merge(into: Read, more: Read): void {
  into.books.push(...more.books);
  into.words.push(...more.words);
  into.skipped.push(...more.skipped);
  into.notes.push(...more.notes);
}

/** The first line names a list another service wrote. */
const isLinkList = (name: string, text: string): boolean => {
  const head = text.slice(0, 2000), first = head.split(/\r?\n/, 1)[0];
  const has = (...names: string[]) => names.every((n) => new RegExp(`(^|,)"?${n}"?(,|$)`, "i").test(first));
  return /<!DOCTYPE NETSCAPE-Bookmark-file-1>|<title>Pocket Export<\/title>/i.test(head)
    || has("Saved date", "Reading progress") || has("URL", "Title", "Selection", "Folder") || has("time_added", "url")
    || has("excerpt", "folder", "cover") || has("Book Id", "Exclusive Shelf") || has("Key", "Item Type")
    || /^TY {2}- /m.test(head) && /\.ris$/i.test(name) || /^@\w+\s*\{/m.test(head) && /\.bib$/i.test(name);
};

/** A Kobo's text export has no sure mark of its own: its title matches its file name, or it has typed notes. */
function looksKoboText(name: string, text: string, hint?: Source): boolean {
  const lines = text.slice(0, 4000).replace(/^\ufeff/, "").split(/\r?\n/);
  if (!/\.txt$/i.test(name) || !lines[0]?.trim() || lines[1]?.trim()) return false;
  const file = same(bookName(name)), title = same(lines[0]);
  return hint === "kobo" || /(^|\/)Exported Annotations\//i.test(name) || /^Note: /m.test(text) || (!!file && (title.startsWith(file) || file.startsWith(title)));
}

function readHtml(name: string, html: string): Read | string {
  if (/id=["']kp-notebook|class=["'][^"']*kp-notebook/.test(html)) return NOTEBOOK;
  if (isKindleHtml(html)) return readKindleHtml(html);
  if (isTakeout(html)) return readTakeout(html);
  if (isAppleHtml(html)) return readAppleHtml(html);
  if (isZoteroHtml(html)) return readZoteroHtml(html, name);
  if (isLinkList(name, html)) return LIST;
  if (/play\.google\.com\/books|play\.google\.com%2Fbooks/i.test(html)) return readPlayHtml(html, name);
  return UNKNOWN;
}

/** Runs a reading that comes in steps: all at once, or with a breath for the page between them. */
function atOnce(steps: Generator<void, Read>): Read {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
async function inSteps(steps: Generator<void, Read>, work: Work): Promise<Read> {
  let step = steps.next();
  while (!step.done) { await work.step(); step = steps.next(); }
  return step.value;
}

/** What a piece of text holds, or a sentence saying why nothing was taken from it. */
export function readText(name: string, text: string, hint?: Source): Read | string {
  const start = text.slice(0, 2000).trimStart();
  if (isAnnot(start)) return readAnnot(text, name);
  if (/^<(!doctype html|html|\?xml[^>]*>\s*<!doctype html|meta|head|body|div|p|h\d)/i.test(start)) return readHtml(name, text);
  if (start.startsWith("{") || start.startsWith("[")) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { return "is damaged or was only partly saved."; }
    if (isHypothesisJson(data)) return readHypothesisJson(data);
    return Array.isArray(data) && data.some((x) => x && typeof x === "object" && ("highlights" in x || "slug" in x)) ? LIST : UNKNOWN;
  }
  if (isClippings(text)) return atOnce(readClippings(text));
  if (/^-{35,}\s*$/m.test(text) && !isKindleCsv(text)) return TOLINO;
  const header = start.split(/\r?\n/, 1)[0];
  if (isReadwise(header)) return readReadwise(text);
  if (isHypothesisCsv(header)) return readHypothesisCsv(text);
  if (isKindleCsv(text)) return readKindleCsv(text);
  if (isLinkList(name, text)) return LIST;
  if (isZoteroMarkdown(text)) return readZoteroMarkdown(text, name);
  if (isAppleText(text)) return readAppleText(text);
  if (isPlayMarkdown(text)) return readPlayMarkdown(text, name);
  if (looksKoboText(name, text, hint)) return readKoboText(text, name);
  return UNKNOWN;
}

/** A zip: a Word notes document, a book, or a download holding several pages and books. */
async function readZip(name: string, file: File, sorted: Sorted, work: Work): Promise<string> {
  const zip = await openZip(file);
  const text = async (entry: string) => { const b = await zip.bytes(entry); return decodeText(b); };
  if (zip.find("META-INF/container.xml")) { sorted.bookFiles.push(file); return ""; }
  const word = zip.find("word/document.xml");
  if (word) {
    const rels = zip.find("word/_rels/document.xml.rels");
    const read = readPlayDocx(await text(word), rels ? await text(rels) : "", name);
    if (read.books.length) merge(sorted.read, read);
    else sorted.bookFiles.push(file);
    return "";
  }
  const books = zip.names.filter((n) => BOOK_NAME.test(n)).slice(0, 200);
  for (const entry of books) {
    await work.step();
    sorted.bookFiles.push(new File([await zip.bytes(entry)], entry.split("/").pop()!));
  }
  let found = books.length;
  for (const entry of zip.names.filter((n) => /\.x?html?$/i.test(n)).slice(0, 2000)) {
    await work.step();
    const read = readHtml(entry, await text(entry));
    if (typeof read !== "string") { merge(sorted.read, read); found += read.books.length; }
  }
  return found ? "" : UNKNOWN;
}

/** The name with its folders, when the file came from a folder that was chosen or dropped. */
const pathOf = (f: File): string => f.webkitRelativePath || f.name;

export async function readFiles(files: File[], options: { hint?: Source; onProgress?: (p: Progress) => void; signal?: AbortSignal } = {}): Promise<Sorted> {
  const work = startWork(options.onProgress, options.signal);
  const sorted: Sorted = { read: emptyRead(), bookFiles: [] };
  const say = (file: File, why: string) => sorted.read.notes.push(`“${file.name}” ${why}`);
  const databases: { file: File; db: Database }[] = [];

  for (let i = 0; i < files.length && i < 2000; i++) {
    const file = files[i], name = pathOf(file);
    if (/-(wal|shm)$/i.test(name) || /(^|\/)\./.test(file.name)) continue;
    work.say(`Reading ${file.name}`, i, files.length);
    await work.step();
    try {
      const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      if (isSqlite(head)) {
        if (file.size > DB_MOST) { say(file, "is too large to open here."); continue; }
        const wal = files.find((f) => pathOf(f) === `${name}-wal`);
        const db = openSqlite(new Uint8Array(await file.arrayBuffer()), wal && new Uint8Array(await wal.arrayBuffer()));
        databases.push({ file, db });
      } else if (head[0] === 0x50 && head[1] === 0x4b) {
        const why = await readZip(name, file, sorted, work);
        if (why) say(file, why);
      } else if (BOOK_NAME.test(name) || String.fromCharCode(...head.subarray(0, 4)) === "%PDF") {
        sorted.bookFiles.push(file);
      } else if (file.size > TEXT_MOST) {
        say(file, "is too large to be a list of highlights.");
      } else {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!isText(bytes)) { say(file, UNKNOWN); continue; }
        const text = decodeText(bytes);
        // The one kind of file that can hold thousands of entries is read in steps.
        const read = isClippings(text) ? await inSteps(readClippings(text), work) : readText(name, text, options.hint);
        if (typeof read === "string") say(file, read);
        else if (!read.books.length && !read.notes.length && !read.skipped.length) say(file, "has no highlights in it.");
        else merge(sorted.read, read);
      }
    } catch (e) {
      if (options.signal?.aborted) throw e;
      say(file, `couldn’t be read. ${(e as Error).message || ""}`.trim());
    }
  }

  const library = databases.find((d) => isAppleLibrary(d.db));
  for (const { file, db } of databases) {
    try {
      if (isKoboDb(db)) merge(sorted.read, await readKoboDb(db, work));
      else if (isAppleDb(db)) merge(sorted.read, readAppleDb(db, library?.db ?? null));
      else if (!isAppleLibrary(db)) say(file, "is a database Paperdesk doesn’t know.");
    } catch (e) {
      if (options.signal?.aborted) throw e;
      say(file, `couldn’t be read. ${(e as Error).message}`);
    }
  }
  return { ...sorted, read: leaveEmpty(sorted.read) };
}

/** A book in which only a place was kept would be an empty item: it is left out, and that is said. */
export function leaveEmpty(read: Read): Read {
  const books = read.books.filter((b) => b.marks.some((m) => m.kind !== "bookmark"));
  const n = read.books.length - books.length;
  if (!n) return read;
  return { ...read, books, notes: [...read.notes, n === 1 ? "One book had only bookmarks, so it was left out." : `${n} books had only bookmarks, so they were left out.`] };
}

/** Text pasted into the page: Apple Books' mail keeps its shape as HTML, so that is looked at first. */
export function readPasted(html: string, text: string, hint?: Source): Read | string {
  if (html && (isAppleHtml(html) || isKindleHtml(html))) {
    const read = readHtml("pasted", html);
    return typeof read === "string" ? read : leaveEmpty(read);
  }
  const read = readText("pasted.txt", text, hint);
  return typeof read === "string" ? read : leaveEmpty(read);
}
