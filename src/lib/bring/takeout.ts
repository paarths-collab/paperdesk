// Google Takeout's page for one Play Books book. Google cuts the highlighted words short there, so each is marked so.
import { looseDate } from "./dates";
import { parsePage } from "../import/xml";
import { clean, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

export const isTakeout = (html: string): boolean => /class=["']book-text["']/.test(html) && /class=["']last-modified-date["']/.test(html);

export function readTakeout(html: string): Read {
  const out = emptyRead(), books = shelf("play-books");
  const doc = parsePage(html);
  const one = (selector: string, root: ParentNode = doc) => root.querySelector(selector);
  const href = one('a[href*="play.google.com/"]')?.getAttribute("href") ?? "";
  const id = /[?&]id=([\w-]{6,20})/.exec(href)?.[1];
  const book = books.book(oneLine(one("h1")?.textContent), oneLine(one(".author")?.textContent), id ? `https://play.google.com/books/reader?id=${id}` : "");
  let short = 0;
  for (const el of [...doc.querySelectorAll(".annotation, div.note")].slice(0, MOST_MARKS)) {
    const section = oneLine(el.closest(".annotations")?.querySelector("h2")?.textContent);
    if (/bookmark|lesezeichen|marque|marcador|segnalibr|ブックマーク|书签/i.test(section)) continue;
    // Old pages wrap the words in a pair of quotation marks on lines of their own.
    const text = clean(one(".book-text", el)?.textContent).replace(/^["“”\s]+|["“”\s]+$/g, "");
    const note = clean(one(".annotation-text, .note-text", el)?.textContent);
    if (!text && !note) continue;
    const cut = /(\.\.\.|…)$/.test(text) ? "short" : "";
    if (cut) short++;
    const date = one(".last-modified-date", el);
    date?.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    book.marks.push(mark({
      kind: text ? "highlight" : "note", text, note, cut, order: book.marks.length,
      created: looseDate((date?.textContent ?? "").split("\n").map((l) => l.trim()).filter(Boolean)[1] ?? date?.textContent ?? ""),
    }));
  }
  if (short) out.notes.push("Google’s download cuts highlighted words short. The notes document in your Google Drive has them whole.");
  out.books = books.all();
  return out;
}
