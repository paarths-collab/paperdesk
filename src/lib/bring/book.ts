// A book's highlights as one readable item: in reading order under chapter names, each quote with its place and the
// person's note below it. The highlights themselves are real highlights on that text.
import { escAttr, escText } from "../import/blocks";
import type { Stored } from "./match";
import { SOURCE_NAMES, type Source } from "./types";

const OPEN: Partial<Record<Source, string>> = {
  kindle: "Open in Kindle", kobo: "Open in Kobo", "play-books": "Open in Google Play Books",
  "apple-books": "Open in Apple Books", hypothesis: "Open the page", zotero: "Open in Zotero",
};
export const openLabel = (source: Source): string => OPEN[source] ?? `Open in ${SOURCE_NAMES[source]}`;

export interface Anchor { mark: Stored; start: number; end: number; text: string; prefix: string; suffix: string; section: string }
export interface Page { html: string; text: string; anchors: Anchor[] }

const lines = (s: string) => escText(s).replace(/\n/g, "<br>\n");

/** Reading order; marks that have no place of their own keep the order they came in. */
export const inOrder = (marks: Stored[]): Stored[] => marks.filter((m) => m.kind !== "bookmark").map((m, i) => ({ m, i })).sort((a, b) => a.m.order - b.m.order || a.i - b.i).map((x) => x.m);

export function renderBook(marks: Stored[], source: Source, url: string): Page {
  const link = /^https?:\/\//i.test(url) ? ` <a href="${escAttr(url)}">${openLabel(source)}</a>` : "";
  let html = `<p><em>Your highlights from this book, not the book itself.</em>${link}</p>`;
  const quotes: { mark: Stored; section: string; html: string }[] = [];
  let chapter = "";
  for (const m of inOrder(marks)) {
    if (m.chapter && m.chapter !== chapter) html += `<h2>${escText((chapter = m.chapter))}</h2>`;
    const place = [m.place, m.cut === "short" ? "cut short" : ""].filter(Boolean).join(" · ");
    const below = place ? `<p><cite>${escText(place)}</cite></p>` : "";
    const note = m.note ? `<p><em>Your note:</em> ${lines(m.note)}</p>` : "";
    if (m.text) {
      quotes.push({ mark: m, section: chapter || "Introduction", html: `<p>${lines(m.text)}</p>` });
      html += quotes[quotes.length - 1].html + below + note;
    } else if (m.cut === "limit") html += `<p><em>The publisher’s limit kept these words back.</em></p>${below}${note}`;
    else html += note + below;
  }

  // Only escaped words and a few plain tags are in it, so it is already as clean as the reader makes it.
  // Highlights are places in the page's text, so they are found in the text as the reader will see it.
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const whole = body.textContent ?? "";
  const anchors: Anchor[] = [];
  let next = 0, from = 0;
  const parts: string[] = [];
  for (const el of body.children) {
    const t = el.textContent ?? "";
    parts.push(t);
    const q = quotes[next];
    if (q && el.tagName === "P" && t === q.mark.text) {
      anchors.push({ mark: q.mark, section: q.section, start: from, end: from + t.length, text: t, prefix: whole.slice(Math.max(0, from - 32), from), suffix: whole.slice(from + t.length, from + t.length + 32) });
      next++;
    }
    from += t.length;
  }
  return { html, text: parts.join("\n\n"), anchors };
}

/** "12 highlights and 3 notes" */
export function counted(marks: Stored[]): string {
  const highlights = marks.filter((m) => m.kind === "highlight").length;
  const notes = marks.filter((m) => m.note).length;
  const say = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;
  return [highlights && say(highlights, "highlight"), notes && say(notes, "note")].filter(Boolean).join(" and ") || "Nothing marked";
}
