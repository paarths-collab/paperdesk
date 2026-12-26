// KoboReader.sqlite: every highlight, note and saved word on a Kobo. The file also holds the account's sign-in
// keys, so it is read where it is and never kept.
import { isoDate } from "./dates";
import type { Database, Row, Value } from "./sqlite";
import { clean, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Mark, type Read } from "./types";
import type { Work } from "../import/steps";

/** The newest database layout this was made from. */
const KNOWN = 222;
const COLOURS = ["yellow", "pink", "blue", "mint", ""];
const BOOKMARK = ["BookmarkID", "VolumeID", "ContentID", "Text", "Annotation", "Type", "Color", "DateCreated", "ChapterProgress", "Hidden", "StartContainerPath", "StartOffset", "EndContainerPath", "EndOffset"];
const CONTENT = ["ContentID", "ContentType", "BookID", "Title", "Attribution", "BookTitle", "Language", "VolumeIndex", "___FileOffset", "___FileSize"];

export const isKoboDb = (db: Database): boolean => db.tables.includes("bookmark") && db.tables.includes("content");

const s = (v: Value): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const yes = (v: Value): boolean => v === 1 || v === "1" || v === "true";
/** A title that is only the name of a file inside the book is no chapter name. */
const chapterName = (v: Value): string => (/\.x?html?\b/i.test(s(v)) ? "" : oneLine(s(v)));
const fileOf = (id: string) => id.replace(/#(?!\()[^/]*$/, "");
/** "file:///mnt/onboard/Books/Emma.kepub.epub" → "Emma", for a book the reader has no title for. */
const fromPath = (id: string) => (id.includes("/") ? decodeSafe(id.split("/").pop()!).replace(/(\.kepub)?\.(epub|pdf|txt|cbz|html)$/i, "") : "");
const decodeSafe = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };

interface Volume {
  title: string; author: string; lang: string;
  /** The book's files in reading order, with their place in the whole book (percent). */
  spine: Map<string, { at: number; offset: number; size: number }>;
  /** Chapter names, by the id a highlight points at. */
  names: Map<string, string>;
}

export async function readKoboDb(db: Database, work: Work): Promise<Read> {
  const out = emptyRead(), books = shelf("kobo");
  let seen = 0;
  const step = () => (++seen % 500 ? Promise.resolve() : work.step());

  const version = Number(db.rows("DbVersion", ["version"]).next().value?.version ?? 0);
  if (version > KNOWN) out.notes.push("This file comes from newer Kobo software than Paperdesk knows. It was read anyway, so please check what came over.");

  work.say("Reading your Kobo’s highlights");
  const marks: Row[] = [], volumes = new Map<string, Volume>();
  for (const row of db.rows("Bookmark", BOOKMARK)) {
    await step();
    if (yes(row.hidden) || !s(row.volumeid)) continue;
    marks.push(row);
    volumes.set(s(row.volumeid), { title: "", author: "", lang: "", spine: new Map(), names: new Map() });
    if (marks.length >= MOST_MARKS) break;
  }

  // One pass through the very long list of contents, keeping only what belongs to a book with marks.
  const toc = new Map<string, string>();
  for (const row of db.rows("content", CONTENT)) {
    await step();
    const type = s(row.contenttype), id = s(row.contentid);
    const volume = volumes.get(type === "6" ? id : s(row.bookid));
    if (!volume) continue;
    if (type === "6") {
      volume.title = oneLine(s(row.title));
      volume.author = oneLine(s(row.attribution));
      volume.lang = s(row.language);
    } else if (type === "9") {
      volume.spine.set(fileOf(id), { at: Number(row.volumeindex ?? volume.spine.size), offset: Number(row.___fileoffset ?? 0), size: Number(row.___filesize ?? 0) });
      volume.names.set(id, chapterName(row.title));
      volume.title ||= oneLine(s(row.booktitle));
    } else if (type === "899") toc.set(id.replace(/-\d+$/, ""), chapterName(row.title));
  }

  const nameIn = (v: Volume, id: string) => toc.get(id) || v.names.get(id) || toc.get(fileOf(id)) || v.names.get(fileOf(id)) || "";
  /** A file without a heading of its own belongs to the chapter before it. */
  const chapterOf = (v: Volume, id: string, order: string[]) => {
    let name = nameIn(v, id);
    for (let i = order.indexOf(fileOf(id)); !name && i >= 0; i--) name = nameIn(v, order[i]);
    return name;
  };

  const orders = new Map<Volume, string[]>();
  let drawings = 0;
  for (const row of marks) {
    await step();
    const id = s(row.volumeid), v = volumes.get(id)!;
    let order = orders.get(v);
    if (!order) orders.set(v, (order = [...v.spine].sort((a, b) => a[1].at - b[1].at).map(([file]) => file)));
    const text = clean(s(row.text).replace(/\s+/g, " ")), note = clean(s(row.annotation)), type = s(row.type);
    const sameSpot = s(row.startcontainerpath) === s(row.endcontainerpath) && s(row.startoffset) === s(row.endoffset);
    if (type === "markup" || text === "###MARKUP###") { drawings++; continue; }
    const kind: Mark["kind"] = type === "dogear" || (!type && !note && (!text || sameSpot)) ? "bookmark" : text ? "highlight" : "note";
    const chapter = s(row.contentid), file = v.spine.get(fileOf(chapter));
    const progress = Number(row.chapterprogress ?? 0);
    // In a KEPUB the progress counts inside the chapter file; in an EPUB through the whole book.
    const percent = /\.kepub/i.test(id) || !id.startsWith("file:") ? (file && file.size > 0 ? file.offset + progress * file.size : 0) : progress * 100;
    const at = order.indexOf(fileOf(chapter));
    books.book(v.title || fromPath(id) || "Untitled book", v.author).marks.push(mark({
      kind, text: kind === "highlight" ? text : "", note, id: s(row.bookmarkid),
      color: kind === "highlight" && row.color !== null ? COLOURS[Number(row.color)] ?? "" : "",
      chapter: chapterOf(v, chapter, order), place: percent >= 0.5 ? `${Math.round(percent)}% through` : "",
      order: (at < 0 ? 0 : at) * 1e6 + Math.round(progress * 999_999), created: isoDate(s(row.datecreated), true),
    }));
  }
  if (drawings) out.notes.push(drawings === 1 ? "One drawing made with a stylus stays on your Kobo." : `${drawings} drawings made with a stylus stay on your Kobo.`);

  for (const row of db.rows("WordList", ["Text", "VolumeId", "DateCreated"])) {
    await step();
    const word = oneLine(s(row.text)).slice(0, 100);
    if (!word || out.words.length >= 5000) continue;
    const volume = volumes.get(s(row.volumeid));
    out.words.push({ word, book: volume?.title || fromPath(s(row.volumeid)), created: isoDate(s(row.datecreated), true) });
  }
  out.books = books.all();
  return out;
}
