// Apple Books has no export button: what comes over is the mail or message it writes when notes are shared,
// pasted or saved, and on a Mac the app's own databases.
import { looseDate } from "./dates";
import type { Database, Value } from "./sqlite";
import { clean, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

const COLOURS: Record<string, string> = { yellow: "yellow", green: "mint", blue: "blue", pink: "pink", purple: "purple" };
/** The Mac app's numbers for its colours; 0 is underlining. */
const STYLES = ["", "mint", "blue", "yellow", "pink", "purple"];
const link = (s: string) => /https:\/\/books\.apple\.com\/[^\s"'<>]+/.exec(s)?.[0] ?? "";

export const isAppleHtml = (html: string): boolean => html.includes("annotationrepresentativetext");
export const isAppleText = (text: string): boolean => /^\s*NOTES FROM\s*\n/.test(text) || /\n\s*(?:Excerpt(?:s)? From|All Excerpts From)\b/i.test(text) && /Apple Books|may be protected by copyright/i.test(text);

export function readAppleHtml(html: string): Read {
  const out = emptyRead(), books = shelf("apple-books");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const text = (root: ParentNode, selector: string) => clean(root.querySelector(selector)?.textContent);
  const author = [...doc.querySelectorAll("h1.booktitle ~ h2")].map((h) => oneLine(h.textContent)).find(Boolean);
  const book = books.book(oneLine(text(doc, ".booktitle")) || "Untitled book", author ?? "", link(html));
  for (const el of [...doc.querySelectorAll(".annotation")].slice(0, MOST_MARKS)) {
    const words = text(el, ".annotationrepresentativetext"), note = text(el, ".annotationnote");
    if (!words && !note) continue;
    const marker = el.querySelector(".annotationselectionMarker")?.classList;
    book.marks.push(mark({
      kind: words ? "highlight" : "note", text: words, note, chapter: oneLine(text(el, ".annotationchapter")), order: book.marks.length,
      color: [...(marker ?? [])].map((c) => COLOURS[c]).find(Boolean) ?? "", created: looseDate(text(el, ".annotationdate")),
    }));
  }
  out.books = books.all();
  return out;
}

const QUOTES = /^[“‘"'«„]+|[”’"'»“]+$/g;

/** The plain text of a mail of all notes, or of one shared passage. */
export function readAppleText(raw: string): Read {
  const out = emptyRead(), books = shelf("apple-books");
  const text = raw.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const lines = text.split("\n").map((l) => l.trim());
  const from = lines.indexOf("NOTES FROM");
  if (from >= 0) {
    let at = from;
    const next = () => { while (++at < lines.length && !lines[at]); return lines[at] ?? ""; };
    const book = books.book(next(), next(), link(text));
    const end = lines.findIndex((l) => l.startsWith("All Excerpts From"));
    const entries: { date: number; lines: string[] }[] = [];
    for (const line of lines.slice(at + 1, end < 0 ? lines.length : end)) {
      const date = line.length < 40 ? looseDate(line) : 0;
      if (date) entries.push({ date, lines: [] });
      else entries[entries.length - 1]?.lines.push(line);
    }
    for (const e of entries.slice(0, MOST_MARKS)) {
      const words = clean(e.lines.slice(1).join("\n"));
      if (words) book.marks.push(mark({ text: words, chapter: e.lines[0], created: e.date, order: book.marks.length }));
    }
  } else {
    // Passages shared one after another, each with its own "Excerpt From" below it.
    let rest = text;
    for (let n = 0; n < MOST_MARKS; n++) {
      const source = /\n\s*(?:Excerpts? From:?)[ \t]*/i.exec(rest);
      if (!source) break;
      const quote = rest.slice(0, source.index), tail = rest.slice(source.index + source[0].length);
      // What names the book ends with the copyright line, or where the next quotation begins. Its first line is the
      // title, which may begin with a quotation mark itself.
      const named = /^\s*\S.*/.exec(tail)?.[0].length ?? 0;
      const end = /^.*may be protected.*$|\n(?=[ \t]*[“‘«„"])/im.exec(tail.slice(named));
      const block = end ? tail.slice(0, named + end.index + end[0].length) : tail;
      rest = tail.slice(block.length);
      const after = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const [title = "", author = ""] = /\sby\s/.test(after[0] ?? "") && after.length < 3 ? after[0].split(/\s+by\s+/) : after;
      const words = clean(quote).replace(QUOTES, "");
      const known = !/may be protected|apple books|^https?:/i.test(author);
      if (words) {
        const book = books.book(title.replace(QUOTES, ""), known ? author : "", link(block));
        book.marks.push(mark({ text: words, order: book.marks.length }));
      }
    }
  }
  out.books = books.all();
  return out;
}

export const isAppleDb = (db: Database): boolean => db.tables.includes("zaeannotation");
export const isAppleLibrary = (db: Database): boolean => db.tables.includes("zbklibraryasset");

const s = (v: Value): string => (typeof v === "string" ? v : "");
/** Apple counts seconds from the start of 2001. */
const appleDate = (v: Value): number => (typeof v === "number" && v > 0 ? Math.round((v + 978_307_200) * 1000) : 0);

/** The Mac app's highlights, with book names from its library database when that was chosen too. */
export function readAppleDb(db: Database, library: Database | null): Read {
  const out = emptyRead(), books = shelf("apple-books");
  const names = new Map<string, { title: string; author: string }>();
  for (const row of library?.rows("ZBKLIBRARYASSET", ["ZASSETID", "ZTITLE", "ZAUTHOR"]) ?? []) names.set(s(row.zassetid), { title: s(row.ztitle), author: s(row.zauthor) });
  const unnamed = new Map<string, number>();
  let count = 0;
  const columns = ["ZANNOTATIONUUID", "ZANNOTATIONASSETID", "ZANNOTATIONDELETED", "ZANNOTATIONTYPE", "ZANNOTATIONSTYLE", "ZANNOTATIONSELECTEDTEXT", "ZANNOTATIONNOTE", "ZPLLOCATIONRANGESTART", "ZFUTUREPROOFING5", "ZANNOTATIONCREATIONDATE"];
  for (const row of db.rows("ZAEANNOTATION", columns)) {
    const words = clean(s(row.zannotationselectedtext)), note = clean(s(row.zannotationnote)), type = row.zannotationtype;
    if (row.zannotationdeleted === 1 || type === 3 || (!words && !note) || ++count > MOST_MARKS) continue;
    const asset = s(row.zannotationassetid);
    let name = names.get(asset);
    if (!name) {
      if (!unnamed.has(asset)) unnamed.set(asset, unnamed.size + 1);
      name = { title: `Apple Books, book ${unnamed.get(asset)}`, author: "" };
    }
    books.book(name.title, name.author).marks.push(mark({
      kind: words ? "highlight" : "note", text: words, note, id: s(row.zannotationuuid) || undefined,
      color: words ? STYLES[Number(row.zannotationstyle)] ?? "" : "", chapter: oneLine(s(row.zfutureproofing5)),
      order: Number(row.zpllocationrangestart ?? count), created: appleDate(row.zannotationcreationdate),
    }));
  }
  if (unnamed.size) out.notes.push("Some books have no names here. Add the BKLibrary file too, or rename them below.");
  out.books = books.all();
  return out;
}
