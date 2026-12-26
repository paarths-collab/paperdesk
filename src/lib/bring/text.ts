// Small text tools shared by the readers of each source.
import { fold } from "../search";
import { MOST_TEXT, type BookIn, type Mark, type Source } from "./types";

/** One paragraph's worth of clean text: no byte order marks or control characters, single spaces, line breaks kept. */
export function clean(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/[\ufeff\u200b\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MOST_TEXT);
}

/** Everything on one line. */
export const oneLine = (s: string | null | undefined): string => clean(s).replace(/\s+/g, " ");

/** Text written as Markdown, as plain words. */
export function unmark(s: string): string {
  return clean(s)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/^ {0,3}(?:#{1,6}\s+|>\s?)/gm, "")
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
    .replace(/(^|[^\\\p{L}\p{N}*])\*(?=\S)([^*\n]*?\S)\*(?![\p{L}\p{N}*])/gu, "$1$2")
    .replace(/(^|[^\\\p{L}\p{N}_])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}_])/gu, "$1$2")
    .replace(/==(?=\S)([^\n]*?\S)==/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|"'])/g, "$1")
    .trim();
}

/** Tags from another app, tidied as typed ones are. */
export const tagsOf = (tags: unknown): string[] =>
  Array.isArray(tags) ? [...new Set(tags.map((t) => oneLine(String(t)).replace(/^#+/, "").trim().slice(0, 40)).filter(Boolean))] : [];

/** For comparing two texts: letters and figures only, without case or accents. */
export const same = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const mark = (m: Partial<Mark>): Mark => ({
  kind: "highlight", text: "", note: "", color: "", chapter: "", place: "", order: 0, created: 0, cut: "", ...m,
});

/** A text that is only a message in angle brackets: the publisher's limit, in whatever language the reader speaks. */
export const isLimit = (s: string): boolean => /^<[^<>\n]{6,200}>$/.test(s.trim());

export const pagePlace = (page: string | number | undefined, location?: string | number): string =>
  page ? `Page ${page}` : location ? `Location ${location}` : "";

/** A number as written on a device: "1,234" and "1.234" are 1234. */
export const count = (s: string | undefined): number => Number(String(s ?? "").replace(/\D/g, "")) || 0;

/** Books by title and author, in the order they were first met. */
export function shelf(source: Source) {
  const books = new Map<string, BookIn>();
  return {
    book(title: string, author = "", url = "", own = ""): BookIn {
      const t = oneLine(title).slice(0, 300) || "Untitled book", a = oneLine(author).slice(0, 200);
      const key = own || `${same(t)}|${same(a)}`;
      let b = books.get(key);
      if (!b) books.set(key, (b = { title: t, author: a, source, marks: [], url, ...(own ? { key: own } : {}) }));
      if (url && !b.url) b.url = url;
      return b;
    },
    all: (): BookIn[] => [...books.values()].filter((b) => b.marks.length),
  };
}
