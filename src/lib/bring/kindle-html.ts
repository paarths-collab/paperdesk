// The notebook the Kindle apps share as a web page: title, chapters, then a heading and its words for each mark.
import { joinNext, kindleColour, kindlePlace } from "./kindle";
import { clean, isLimit, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

export const isKindleHtml = (text: string): boolean => /class=['"](?:noteHeading|noteText)['"]/.test(text);

export function readKindleHtml(html: string): Read {
  const out = emptyRead(), books = shelf("kindle");
  // Some versions open a heading as <h3> and close it as </div>: as <div> they all nest rightly.
  const doc = new DOMParser().parseFromString(html.replace(/<(\/?)h[1-6](?=[\s/>])/gi, "<$1div"), "text/html");
  const one = (cls: string) => oneLine(doc.querySelector(`.${cls}`)?.textContent);
  const book = books.book(one("bookTitle"), one("authors"));
  let chapter = "", head: Element | null = null, seq = 0;
  const finish = (words: string) => {
    if (!head || book.marks.length >= MOST_MARKS) return;
    const said = oneLine(head.textContent), colour = head.querySelector('[class*="highlight_"]');
    const dash = said.indexOf(" - "), rest = dash < 0 ? said : said.slice(dash + 3);
    const parts = rest.split(">").map((p) => p.trim());
    const { location: _, ...where } = kindlePlace(parts[parts.length - 1]);
    head = null;
    const kind = colour ? "highlight" : words ? "note" : "bookmark";
    const limit = kind === "highlight" && (!words || isLimit(words));
    book.marks.push(mark({
      kind, ...where, order: where.order || ++seq, chapter: chapter || parts.slice(0, -1).join(", "),
      color: colour ? kindleColour(colour.className) : "", cut: limit ? "limit" : "",
      text: kind === "highlight" && !limit ? words : "", note: kind === "note" ? words : "",
    }));
  };
  for (const el of doc.querySelectorAll(".sectionHeading, .noteHeading, .noteText")) {
    if (el.classList.contains("noteText")) finish(clean(el.textContent));
    else {
      finish("");
      if (el.classList.contains("sectionHeading")) chapter = oneLine(el.textContent);
      else head = el;
    }
  }
  finish("");
  out.books = books.all().map((b) => ({ ...b, marks: joinNext(b.marks) }));
  return out;
}
