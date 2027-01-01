// Readwise's table of all highlights (Export > CSV). Its text is Markdown.
import { parseCsv, records } from "./csv";
import { isoDate, looseDate } from "./dates";
import { clean, count, mark, shelf, tagsOf, unmark } from "./text";
import { MOST_MARKS, emptyRead, type Read } from "./types";

const COLOURS: Record<string, string> = { yellow: "yellow", blue: "blue", pink: "pink", orange: "orange", green: "mint", purple: "purple", red: "coral" };

// A spreadsheet may have saved it again with semicolons or tabs.
export const isReadwise = (header: string): boolean => /(^|[,;\t])"?Highlight"?([,;\t]|$)/m.test(header) && /(^|[,;\t])"?Book Title"?([,;\t]|$)/m.test(header);

export function readReadwise(text: string): Read {
  const out = emptyRead(), kindle = shelf("kindle"), others = shelf("readwise");
  let onBooks = 0;
  records(parseCsv(text)).slice(0, MOST_MARKS).forEach((r, i) => {
    const words = unmark(r.highlight ?? ""), note = clean(r.note);
    if (!words && !note) return;
    const asin = /^[A-Z0-9]{10}$/.exec((r["amazon book id"] ?? "").trim())?.[0];
    const title = r["book title"], author = r["book author"] ?? "";
    const book = asin ? kindle.book(title, author, `https://read.amazon.com/?asin=${asin}`) : others.book(title, author);
    const at = count(r.location), type = (r["location type"] ?? "").toLowerCase();
    const place = at && type === "page" ? `Page ${at}` : at && type === "location" ? `Location ${at}` : "";
    if (r["document tags"]?.trim()) onBooks++;
    // Tags that start with a full stop are Readwise's own commands (".yellow", ".h1"), not names.
    const tags = tagsOf((r.tags ?? "").split(",").filter((t) => !t.trim().startsWith(".")));
    book.marks.push(mark({
      ...(tags.length ? { tags } : {}),
      kind: words ? "highlight" : "note", text: words, note, color: COLOURS[(r.color ?? "").toLowerCase()] ?? "",
      place, order: at || i, created: isoDate(r["highlighted at"]) || looseDate(r["highlighted at"] ?? ""), range: type === "location" && at ? [at, at] : undefined,
    }));
  });
  if (onBooks) out.notes.push("Tags on whole books don’t come over. Tags on highlights do.");
  out.books = [...kindle.all(), ...others.all()];
  return out;
}
