// Zotero keeps highlights in notes: "Add Note from Annotations", then "Export Note" as HTML or Markdown.
import { clean, mark, oneLine, shelf, unmark } from "./text";
import { MOST_MARKS, emptyRead, type Mark, type Read } from "./types";

export const isZoteroHtml = (html: string): boolean => /class="zotero-notes?"/.test(html);
export const isZoteroMarkdown = (text: string): boolean => text.includes("](zotero://");

const EDGES = /^[“"«]\s*|\s*[”"»]$/g;
/** "(Woolf, 1925, p. 14)" → the writer, and "Page 14". */
function cite(said: string): { who: string; place: string } {
  const parts = said.replace(/^\(|\)$/g, "").split(", ");
  const page = /^pp?\.\s*(.+)$/.exec(parts[parts.length - 1] ?? "")?.[1];
  const year = parts.findIndex((p) => /^(1[5-9]|20)\d\d[a-z]?$|^n\.d\.$/.test(p));
  return { who: (year > 0 ? parts.slice(0, year) : parts.slice(0, 1)).join(", "), place: page ? `Page ${page}` : "" };
}

function one(name: string, heading: string, entries: { words: string; cite: string; note: string }[]): Read {
  const out = emptyRead(), books = shelf("zotero");
  const who = cite(entries.find((e) => e.cite)?.cite ?? "").who;
  const title = heading && !/^(annotations|anmerkungen|anotaciones)\b|\(\d/i.test(heading) ? heading : who ? `Notes on ${who}` : name.replace(/\.\w+$/, "");
  const marks: Mark[] = entries.slice(0, MOST_MARKS).filter((e) => e.words || e.note).map((e, i) =>
    mark({ kind: e.words ? "highlight" : "note", text: e.words, note: e.note, place: cite(e.cite).place, order: i }));
  if (marks.length) books.book(title, who).marks.push(...marks);
  out.books = books.all();
  return out;
}

export function readZoteroHtml(html: string, name: string): Read {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const entries = [...doc.querySelectorAll("p")].map((p) => {
    const quote = p.querySelector(".highlight, .underline"), citation = p.querySelector(".citation");
    const words = clean(quote?.textContent).replace(EDGES, "");
    // What follows the links on the same line is the person's comment.
    const rest = p.cloneNode(true) as Element;
    rest.querySelectorAll(".highlight, .underline, .citation, a[href^='zotero:']").forEach((e) => e.remove());
    const note = oneLine(rest.textContent).replace(/\(\s*\)/g, "").trim();
    return { words, cite: oneLine(citation?.textContent), note: quote || citation ? note : "" };
  });
  return one(name, oneLine(doc.querySelector("h1")?.firstChild?.textContent), entries);
}

export function readZoteroMarkdown(text: string, name: string): Read {
  const link = /\(\[([^\]]+)\]\(zotero:\/\/[^)]*\)\)/;
  let heading = "";
  const entries: { words: string; cite: string; note: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^#\s+(.+)$/.exec(line);
    if (head) { heading ||= unmark(head[1]); continue; }
    const at = link.exec(line);
    if (!at) continue;
    const before = line.slice(0, at.index).trim();
    const note = line.slice(at.index + at[0].length).replace(/^\s*\(\[[^\]]*\]\(zotero:\/\/[^)]*\)\)/, "");
    entries.push({ words: unmark(before).replace(EDGES, ""), cite: at[1], note: unmark(note) });
  }
  return one(name, heading, entries);
}
