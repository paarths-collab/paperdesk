// What several formats need: links that can be opened, dates in seconds or milliseconds or words, lists of tags.
import { skip, type ListItem, type ListRead } from "./types";

export const NOT_A_PAGE = "not a web address (only http and https links come along)";

/** The address if it is a web page's, else "". */
export function webLink(s: string | undefined): string {
  const t = (s ?? "").trim();
  if (!/^https?:\/\/[^\s/]/i.test(t) || t.length > 4000) return "";
  try { return new URL(t).href; } catch { return ""; }
}

/** Seconds, milliseconds or microseconds since 1970, or a written date; 0 when unknown. */
export function when(s: string | number | undefined): number {
  const t = String(s ?? "").trim();
  if (!t) return 0;
  if (/^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    return n <= 0 ? 0 : Math.round(n >= 1e15 ? n / 1000 : n >= 1e12 ? n : n * 1000);
  }
  // "2024-05-01 10:00:00.123456+00:00", as Python writes it.
  return Date.parse(t.replace(/^(\d{4}-\d\d-\d\d) /, "$1T").replace(/(\.\d{3})\d+/, "$1")) || 0;
}

/** Tags written as JSON, as a Python list, or between commas (or another sign). */
export function tagList(s: string | undefined, between = ","): string[] {
  const t = (s ?? "").trim();
  let parts: string[];
  // A quote never closed runs to the end, so that no later one is tried against the same words again.
  if (t.startsWith("[")) parts = [...t.matchAll(/'((?:\\[\s\S]?|[^'\\])*)(?:'|$)|"((?:\\[\s\S]?|[^"\\])*)(?:"|$)/g)].map((m) => (m[1] ?? m[2]).replace(/\\(.)/g, "$1"));
  else parts = t.split(between);
  return [...new Set(parts.map((p) => p.trim()).filter(Boolean))].slice(0, 30);
}

export const item = (url: string, over: Partial<ListItem> = {}): ListItem => ({
  url, title: "", author: "", folder: [], tags: [], added: 0, read: false, favourite: false, note: "", marks: [], ...over,
});

/** Adds a link, or says why it was left out. */
export function addLink(read: ListRead, address: string | undefined, over: Partial<ListItem> = {}): ListItem | undefined {
  const url = webLink(address);
  if (!url) { skip(read, NOT_A_PAGE); return undefined; }
  const made = item(url, over);
  made.title = made.title.replace(/\s+/g, " ").trim().slice(0, 300);
  read.items.push(made);
  return made;
}
