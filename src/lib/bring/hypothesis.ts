// Hypothesis exports one page or document at a time, as JSON (best) or CSV.
import { parseCsv, records } from "./csv";
import { isoDate, looseDate } from "./dates";
import { clean, mark, oneLine, shelf, tagsOf, unmark } from "./text";
import { MOST_MARKS, emptyRead, type BookIn, type Read } from "./types";

interface Selector { type?: string; exact?: string; prefix?: string; suffix?: string; start?: number; label?: string }
interface Annotation {
  id?: string; created?: string; uri?: string; text?: string; references?: unknown[]; tags?: unknown;
  document?: { title?: string[] | string };
  target?: { selector?: Selector[] }[];
}

export const isHypothesisJson = (data: unknown): data is { annotations: Annotation[] } =>
  Array.isArray((data as { annotations?: unknown })?.annotations) && (data as { annotations: Annotation[] }).annotations.every((a) => a && typeof a === "object" && ("uri" in a || "target" in a));
export const isHypothesisCsv = (header: string): boolean => /(^|[,;\t])"?Created at"?([,;\t]|$)/m.test(header) && /Quote(\/description)?/.test(header);

/** A page is its address, without the place in it. */
const pageOf = (uri: string) => uri.split("#")[0].replace(/\/$/, "");

/** "report.pdf" or the site, for a page Hypothesis gave no title. */
function nameOf(uri: string): string {
  try {
    const u = new URL(uri);
    return decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "") || u.hostname;
  } catch { return "Hypothesis notes"; }
}

const webAddress = (uri: string) => (/^https?:\/\//i.test(uri) ? uri : "");

export function readHypothesisJson(data: { annotations: Annotation[] }): Read {
  const out = emptyRead(), books = shelf("hypothesis");
  const of = new Map<string, BookIn>();
  let replies = 0;
  data.annotations.slice(0, MOST_MARKS).forEach((a, i) => {
    if (a.references?.length) { replies++; return; }
    const uri = String(a.uri ?? ""), title = a.document?.title;
    const page = pageOf(uri);
    let book = of.get(page);
    if (!book) of.set(page, (book = books.book(oneLine(Array.isArray(title) ? title[0] : title) || nameOf(uri), "", webAddress(uri), page)));
    const selectors = a.target?.[0]?.selector ?? [];
    const quote = selectors.find((s) => s.type === "TextQuoteSelector");
    const words = clean(quote?.exact), note = unmark(String(a.text ?? ""));
    if (!words && !note) return;
    const label = selectors.find((s) => s.type === "PageSelector")?.label;
    const tags = tagsOf(a.tags);
    book.marks.push(mark({
      kind: words ? "highlight" : "note", text: words, note, id: a.id, prefix: quote?.prefix, suffix: quote?.suffix, ...(tags.length ? { tags } : {}),
      place: label ? `Page ${label}` : "", order: selectors.find((s) => s.type === "TextPositionSelector")?.start ?? i, created: isoDate(a.created),
    }));
  });
  if (replies) out.notes.push(replies === 1 ? "One reply to someone else was left out." : `${replies} replies were left out.`);
  out.books = books.all();
  return out;
}

export function readHypothesisCsv(text: string): Read {
  const out = emptyRead(), books = shelf("hypothesis");
  records(parseCsv(text)).slice(0, MOST_MARKS).forEach((r, i) => {
    const words = clean(r["quote/description"] ?? r.quote), note = unmark(r.comment ?? "");
    if (/^reply$/i.test(r.type ?? "") || (!words && !note)) return;
    const uri = r.url ?? "";
    const tags = tagsOf((r.tags ?? "").split(","));
    books.book(nameOf(uri), "", webAddress(uri), pageOf(uri)).marks.push(mark({
      ...(tags.length ? { tags } : {}),
      kind: words ? "highlight" : "note", text: words, note, place: r.page ? `Page ${r.page}` : "", order: i, created: isoDate((r["created at"] ?? "").trim()) || looseDate(r["created at"] ?? ""),
    }));
  });
  out.books = books.all();
  return out;
}
