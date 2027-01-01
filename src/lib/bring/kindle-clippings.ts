// "My Clippings.txt" from a Kindle e-reader: every book on the device, one entry after another, in the device's language.
import { looseDate } from "./dates";
import { joinKindle, kindlePlace } from "./kindle";
import { clean, isLimit, mark, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Mark, type Read } from "./types";

const SEPARATOR = /^={10}[ \t]*$/m;
/** The words for each kind of entry, tried in this order (a German note is "Notiz", a bookmark "Lesezeichen"). */
const TYPES: [RegExp, "clip" | Mark["kind"]][] = [
  [/clip this article|recortar este artigo|knipsel|文章剪切/i, "clip"],
  [/bookmark|lesezeichen|signet|marcador|segnalibro|bladwijzer|закладк|ブックマーク|书签/i, "bookmark"],
  [/highlight|markierung|\bmarkering|surlignement|subrayado|evidenziazione|destaque|выделен|ハイライト|标注/i, "highlight"],
  [/\bnotes?\b|notiz|notitie|\bnota\b|заметк|メモ|笔记/i, "note"],
];

export const isClippings = (text: string): boolean => {
  const even = text.replace(/\r\n?/g, "\n");
  return SEPARATOR.test(even) && /^\ufeff?.*\n-\s/m.test(even);
};

/** "Title (Author)": the last pair of brackets at the end, which may hold brackets itself. */
function titleAndAuthor(line: string): [string, string] {
  const s = line.trim();
  if (!s.endsWith(")") && !s.endsWith("）")) return [s, ""];
  let depth = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i] === ")" || s[i] === "）") depth++;
    else if ((s[i] === "(" || s[i] === "（") && !--depth) {
      const title = s.slice(0, i).trim();
      return title ? [title, s.slice(i + 1, -1).trim()] : [s, ""];
    }
  }
  return [s, ""];
}

/** Read in steps (a generator), so that a file of thousands of entries never holds the page still. */
export function* readClippings(text: string): Generator<void, Read> {
  const out = emptyRead(), books = shelf("kindle");
  const entries = text.replace(/\ufeff/g, "").replace(/\r\n?/g, "\n").split(SEPARATOR);
  let clips = 0, count = 0, unknown = 0;
  for (const entry of entries) {
    if (!entry.trim()) continue;
    const lines = entry.replace(/^\n+/, "").split("\n");
    const meta = (lines[1] ?? "").trim();
    if (!meta.startsWith("-")) { out.skipped.push({ why: "An entry without its second line.", shown: entry.trim().slice(0, 200) }); continue; }
    if (++count > MOST_MARKS) break;
    if (count % 500 === 0) yield;
    const bar = meta.lastIndexOf("|");
    const what = bar < 0 ? meta : meta.slice(0, bar), when = bar < 0 ? "" : meta.slice(bar + 1);
    const body = clean(lines.slice(2).join("\n"));
    const named = TYPES.find(([r]) => r.test(what))?.[1];
    const type = named ?? (body ? "highlight" : "bookmark");
    if (!named && body) unknown++;
    if (type === "clip") { clips++; continue; }
    const [title, author] = titleAndAuthor(lines[0]);
    const { location: _, ...where } = kindlePlace(what);
    const limit = type === "highlight" && isLimit(body);
    if (type !== "bookmark" && !body) continue;
    books.book(title, author).marks.push(mark({
      kind: type, ...where, created: looseDate(when), cut: limit ? "limit" : "",
      text: type === "highlight" && !limit ? body : "", note: type === "note" ? body : "",
    }));
  }
  if (unknown) out.notes.push("Some entries are in a language Paperdesk doesn’t know well. Please check whether your notes are among the highlights.");
  if (clips) out.notes.push(clips === 1 ? "One clipped web article was left out." : `${clips} clipped web articles were left out.`);
  for (const b of books.all()) {
    yield;
    out.books.push({ ...b, marks: joinKindle(b.marks) });
  }
  return out;
}
