// The two kinds of file a Kobo can write besides its database: ".annot" files and "Exported Annotations" text.
import { all, parseXml, plainName } from "../import/xml";
import { isoDate } from "./dates";
import { clean, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

const COLOURS = ["yellow", "pink", "blue", "mint", ""];
const HEX: Record<string, string> = { "#f6f3b3": "yellow", "#e8afcf": "pink", "#b2e1e8": "blue", "#c6e09e": "mint" };

export const isAnnot = (text: string): boolean => text.includes("http://ns.adobe.com/digitaleditions/annotations");

/** "Books/Jane Austen - Emma.epub.annot" → "Jane Austen - Emma". */
export const bookName = (file: string): string => file.split("/").pop()!.replace(/(\.annot|\.txt)$/i, "").replace(/(\.kepub)?\.(epub|pdf)$/i, "");

/** The .annot files of Kobo, Adobe Digital Editions and readers built like them. */
export function readAnnot(xml: string, name: string): Read {
  const out = emptyRead(), books = shelf("kobo");
  const doc = parseXml(xml);
  // Names are compared without their prefix: files differ in which they use.
  const textOf = (n: Element | undefined, local: string) => clean(all(n, local)[0]?.textContent).replace(/\s+/g, " ");
  const publication = all(doc, "publication")[0];
  const book = books.book(textOf(publication, "title") || bookName(name), textOf(publication, "creator"));
  all(doc, "annotation").slice(0, MOST_MARKS).forEach((a, i) => {
    const fragment = all(a, "fragment")[0], content = all(a, "content")[0];
    const text = textOf(fragment, "text"), note = textOf(content, "text");
    const hex = (a.getAttribute("color") ?? "").toLowerCase(), number = fragment?.getAttribute("color");
    const progress = Number(fragment?.getAttribute("progress") ?? "");
    book.marks.push(mark({
      kind: text ? "highlight" : note ? "note" : "bookmark", text, note, id: textOf(a, "identifier") || undefined,
      color: text ? HEX[hex] ?? (number ? COLOURS[Number(number)] ?? "" : "") : "",
      place: progress >= 0.005 ? `${Math.round(progress * 100)}% through` : "",
      order: progress ? Math.round(progress * 1e6) : i, created: isoDate([...a.children].find((c) => plainName(c) === "date")?.textContent ?? ""),
    }));
  });
  out.books = books.all();
  return out;
}

/** The reader's own text export: the title, then blocks parted by empty lines, a typed note under its highlight. */
export function readKoboText(text: string, name: string): Read {
  const out = emptyRead(), books = shelf("kobo");
  const lines = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").split("\n");
  const book = books.book(oneLine(lines.shift()) || bookName(name));
  for (const block of lines.join("\n").split(/\n[ \t\u00a0]*(?=\n)/)) {
    const part = block.split("\n").map(oneLine).filter(Boolean);
    if (!part.length || book.marks.length >= MOST_MARKS) continue;
    const at = part.findIndex((l) => l.startsWith("Note: "));
    const quote = clean((at < 0 ? part : part.slice(0, at)).join(" "));
    const note = clean(at < 0 ? "" : part.slice(at).join("\n").slice("Note: ".length));
    const last = book.marks[book.marks.length - 1];
    if (!quote && last) last.note = last.note ? `${last.note}\n${note}` : note;
    else book.marks.push(mark({ kind: quote ? "highlight" : "note", text: quote, note, order: book.marks.length }));
  }
  out.books = books.all();
  return out;
}
