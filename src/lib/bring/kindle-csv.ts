// The table a Kindle e-reader sends by e-mail, for one book. Spreadsheets may have saved it again in their own way.
import { parseCsv } from "./csv";
import { joinNext, kindleColour, kindlePlace } from "./kindle";
import { clean, isLimit, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

export const isKindleCsv = (text: string): boolean => {
  const head = text.slice(0, 3000);
  return /Annotation Type["\t,;]+Location/i.test(head) || /Kindle[- ](?:Notes|Notizen)/i.test(head) && /-{20}/.test(head);
};

export function readKindleCsv(text: string): Read {
  const out = emptyRead(), books = shelf("kindle");
  const rows = parseCsv(text);
  const cell = (row: number, i = 0) => (rows[row]?.[i] ?? "").trim();
  let head = rows.findIndex((r) => r[0]?.trim() === "Annotation Type");
  if (head < 0) {
    // Another language: the table starts after the dashes, with its names.
    const dashes = rows.findIndex((r) => /^-{10}/.test(r[0]?.trim() ?? ""));
    head = dashes < 0 ? -1 : rows.findIndex((r, i) => i > dashes && r.filter((c) => c.trim()).length >= 3);
  }
  if (head < 0) return { ...out, notes: ["This table has no list of highlights in it."] };
  const book = books.book(cell(1), cell(2).replace(/^(?:by|von|de|di|por)\s+/i, ""));
  rows.slice(head + 1, head + 1 + MOST_MARKS).forEach((row, i) => {
    const [type = "", at = "", , words = ""] = row;
    const colour = /[(（]([^)）]+)[)）]/.exec(type)?.[1];
    const body = clean(words);
    const limit = !!colour && (!body || isLimit(body));
    if (!colour && !body) return;
    const { location: _, ...where } = kindlePlace(at.replace(/^(\d+)$/, "Location $1"));
    book.marks.push(mark({
      kind: colour ? "highlight" : "note", ...where, place: where.place || oneLine(at), order: where.order || i + 1,
      color: colour ? kindleColour(colour) : "", cut: limit ? "limit" : "",
      text: colour && !limit ? body : "", note: colour ? "" : body,
    }));
  });
  out.books = books.all().map((b) => ({ ...b, marks: joinNext(b.marks) }));
  return out;
}
