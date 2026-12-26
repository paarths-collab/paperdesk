// Zotero keeps highlights in notes: "Add Note from Annotations", then "Export Note" as HTML or Markdown.
import { clean, mark, oneLine, shelf, unmark } from "./text";
import { MOST_MARKS, emptyRead, type Mark, type Read } from "./types";

export const isZoteroHtml = (html: string): boolean => /class="zotero-notes?"/.test(html);
export const isZoteroMarkdown = (text: string): boolean => text.includes("](zotero://");

const EDGES = /^[“"«]\s*|\s*[”"»]$/g;
/** "(Woolf, 1925, p. 14)" → the writer, the year and "Page 14". */
function cite(said: string): { who: string; year: string; place: string } {
  const parts = said.replace(/^\(|\)$/g, "").split(", ");
  const page = /^pp?\.\s*(.+)$/.exec(parts[parts.length - 1] ?? "")?.[1];
  const year = parts.findIndex((p) => /^(1[5-9]|20)\d\d[a-z]?$|^n\.d\.$/.test(p));
  return { who: (year > 0 ? parts.slice(0, year) : parts.slice(0, 1)).join(", "), year: year > 0 ? parts[year] : "", place: page ? `Page ${page}` : "" };
}

interface Entry { words: string; cite: string; note: string; work: string }
/** A note's own paragraphs have no citation. */
interface Note { heading: string; entries: Entry[] }

const itemOf = (link: string) => /zotero:\/\/select\/[^)"\s]*items\/([A-Z0-9]+)/i.exec(link)?.[1] ?? "";
/** The line Zotero writes under a heading to say when the note was made. */
const isDate = (s: string) => /^\(?\s*\d{1,4}[./-]\d{1,2}[./-]\d{1,4}[\d\s,.:]*(?:[ap]\.?m\.?)?\s*\)?$/i.test(s);

/** Each work a note quotes is an item of its own; the person's own paragraphs stay with the work before them. */
function read(name: string, notes: Note[]): Read {
  const out = emptyRead(), books = shelf("zotero");
  let order = 0;
  for (const { heading, entries } of notes) {
    const works = new Map<string, Entry[]>();
    const of = (e: Entry) => (e.cite ? e.work || `${cite(e.cite).who}, ${cite(e.cite).year}` : "");
    let now = of(entries.find((e) => e.cite) ?? entries[0] ?? { words: "", cite: "", note: "", work: "" });
    for (const e of entries) {
      now = of(e) || now;
      const list = works.get(now);
      if (list) list.push(e); else works.set(now, [e]);
    }
    for (const list of works.values()) {
      const first = list.find((e) => e.cite), { who = "", year = "" } = first ? cite(first.cite) : {};
      const own = works.size === 1 && heading && !/^(annotations|anmerkungen|anotaciones)\b|\(\d/i.test(heading);
      const title = own ? heading : who ? `Notes on ${[who, year].filter(Boolean).join(", ")}` : heading || name.replace(/\.\w+$/, "");
      const marks: Mark[] = list.filter((e) => e.words || e.note).slice(0, MOST_MARKS - order).map((e) =>
        mark({ kind: e.words ? "highlight" : "note", text: e.words, note: e.note, place: cite(e.cite).place, order: order++ }));
      if (marks.length) books.book(title, who, "", first?.work ? `zotero:${first.work}` : "").marks.push(...marks);
    }
  }
  out.books = books.all();
  return out;
}

export function readZoteroHtml(html: string, name: string): Read {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const own = [...doc.querySelectorAll(".zotero-note")];
  const notes = (own.length ? own : [doc.body]).map((root): Note => ({
    heading: oneLine(root.querySelector("h1")?.firstChild?.textContent),
    // The person's subheadings and lists are their words too. A list item with paragraphs in it is read as those.
    entries: [...root.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6")].filter((p) => p !== root.querySelector("h1") && !(p.tagName === "LI" && p.querySelector("p"))).map((found) => {
      const p = found.cloneNode(true) as Element;
      // A list inside this one is read item by item.
      p.querySelectorAll("ul, ol").forEach((e) => e.remove());
      const quote = p.querySelector(".highlight, .underline"), citation = p.querySelector(".citation");
      const words = clean(quote?.textContent).replace(EDGES, "");
      // What follows the links on the same line is the person's comment.
      const rest = p.cloneNode(true) as Element;
      rest.querySelectorAll(".highlight, .underline, .citation, a[href^='zotero:']").forEach((e) => e.remove());
      const note = oneLine(rest.textContent).replace(/\(\s*\)/g, "").trim();
      const work = itemOf([...p.querySelectorAll("a[href^='zotero:']")].map((a) => a.getAttribute("href")).join(" "));
      return { words, cite: oneLine(citation?.textContent), note: isDate(note) ? "" : note, work };
    }),
  }));
  const out = read(name, notes), pictures = doc.querySelectorAll("img").length;
  if (pictures) out.notes.push(pictures === 1 ? "One picture was left out." : `${pictures} pictures were left out.`);
  return out;
}

export function readZoteroMarkdown(text: string, name: string): Read {
  const link = /\(\[([^\]]+)\]\(zotero:\/\/[^)]*\)\)/;
  const parts = text.split(/^[ \t]*(?:---|\*\*\*)[ \t]*$/m).map((part): Note => {
    let heading = "";
    const entries: Entry[] = [];
    for (const line of part.split(/\r?\n/)) {
      const head = /^#+\s+(.+)$/.exec(line);
      // The first heading names the note; later ones are the person's own.
      if (head && !heading) { heading = unmark(head[1]); continue; }
      const at = link.exec(line);
      if (!at) {
        const own = unmark(head ? head[1] : line).replace(/^[-+*]\s+/, "");
        if (own && !isDate(own)) entries.push({ words: "", cite: "", note: own, work: "" });
        continue;
      }
      const before = line.slice(0, at.index).trim();
      const note = line.slice(at.index + at[0].length).replace(/^\s*\(\[[^\]]*\]\(zotero:\/\/[^)]*\)\)/, "");
      entries.push({ words: unmark(before).replace(EDGES, ""), cite: at[1], note: unmark(note), work: itemOf(at[0]) });
    }
    return { heading, entries };
  });
  // A line across inside one note splits it too: a part with no heading and no citation stays with the work before it.
  const notes: Note[] = [];
  for (const part of parts) {
    const last = notes[notes.length - 1];
    if (last && !part.heading && !part.entries.some((e) => e.cite)) last.entries.push(...part.entries);
    else notes.push(part);
  }
  return read(name, notes);
}
