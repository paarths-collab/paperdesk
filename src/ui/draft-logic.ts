// What is pulled out of a page or a file, on its way into the library. Shared by the preview (one item) and the list
// of files (several, saved straight away).
import type { Imported } from "../lib/import";
import { pdfSourceKey } from "../lib/extract/pdf";
import { textOfHtml } from "../lib/extract/text";
import type { Doc, DocKind, ExtractResult } from "../lib/types";
import { classify, findBySource, findRemoved, getDoc, getFile, putFile, saveDoc, saidProgress, saidTraces, tracesOf } from "./deps";
import { minutes } from "./library-logic";

/** An item that has been pulled out but not saved yet. */
export interface Draft {
  result: ExtractResult;
  kind: DocKind;
  /** Duplicate key ("url:…", "pdf:…", "file:…" or ""). */
  sourceKey: string;
  /** The small line above the title, e.g. "Article · example.com". */
  kick: string;
  /** What the file says about itself. It counts for more than the guess from its words. */
  said?: { summary: string; tags: string[]; genre: string };
  /** The file it came from. `keep`: worth keeping on this device; `left`: pictures that are only in it. */
  original?: { file: File; keep: boolean; left: number };
  /** An item that may be this one, going by the name and size of the file. */
  like?: Doc;
  /** What the person changed in the preview, for when it is shown again. */
  edited?: { title: string; author: string };
  /** Forgets what was kept of it while it wasn't saved. */
  forget?: () => void;
}

export const draftOf = (made: Imported, file: File): Draft => ({
  result: made.result, kind: made.kind, sourceKey: made.sourceKey, kick: made.kick,
  said: { summary: made.summary, tags: made.tags, genre: made.genre }, original: { file, keep: made.keepOriginal, left: made.left },
});

export interface Sorting { genre: string; tags: string[]; summary: string; level: string }
/** The words to sort by: the beginning tells enough. Headings, code, tables and the numbers of notes don't belong in a summary. */
function wordsToSort({ html, text }: ExtractResult): string {
  const start = beginning(html, 80_000).replace(/ src="data:[^"]*"/g, ""), plain = start.replace(/<(pre|table|h[1-6])\b[\s\S]*?<\/\1>|<sup><a\b[^>]*>[^<]*<\/a><\/sup>/g, "");
  return (plain.length < start.length && textOfHtml(plain)) || text.slice(0, 80_000);
}
/** Genre, tags and summary without AI: the file's own, else from the words. */
export function sortingOf({ result, said }: Draft): Sorting {
  let s: Sorting = { genre: "General", tags: [], summary: "", level: "" };
  try { s = classify({ title: result.title, text: wordsToSort(result) }); } catch { /* unsorted */ }
  return { ...s, genre: said?.genre || s.genre, tags: said?.tags.length ? said.tags : s.tags, summary: said?.summary || s.summary };
}

export type NewDoc = Parameters<typeof saveDoc>[0];
export function newDocOf(draft: Draft, s: Sorting): NewDoc {
  const r = draft.result;
  return {
    kind: draft.kind, title: r.title || "Untitled", author: r.author, siteName: r.siteName, url: r.url, sourceKey: draft.sourceKey, html: r.html, text: r.text, words: r.words, leadImage: r.leadImage,
    published: r.published, summary: s.summary, genre: s.genre, tags: s.tags, userSet: {}, previewOnly: r.previewOnly, extractor: r.extractor, lang: r.lang,
  };
}

// ── PDFs added before they were known by their content ──
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");
/**
 * PDFs were once known by their name and size, which two different files can share: last week's timetable and this
 * week's. So such a key only says "may be", and the words tell. `known`: the same words, so it is that item.
 * `like`: something of that name and size with other words. `sourceKey`: the old key again when the same PDF was removed,
 * so that saving brings it back with its highlights.
 */
export async function pdfAgain(made: Imported, file: File): Promise<{ known?: Doc; like?: Doc; sourceKey: string }> {
  const out = { sourceKey: made.sourceKey };
  if (!made.result.extractor.startsWith("pdf")) return out;
  const key = pdfSourceKey(file), words = letters(made.result.text), same = (doc?: Doc) => !!doc && letters(doc.text) === words;
  const live = await findBySource(key);
  if (live) {
    const whole = (await getDoc(live.id)) ?? live;
    return same(whole) ? { ...out, known: whole } : { ...out, like: whole };
  }
  return same(await findRemoved(key)) ? { sourceKey: key } : out;
}

// ── The original file ──
/** Keeps a file on this device for a saved item. The item is there either way; false when there is no room for the file. */
export async function keepFile(docId: string, file: File): Promise<boolean> {
  try { await putFile({ docId, name: file.name, type: file.type, blob: file }); return true; } catch { return false; }
}
/** The same file again, for an item whose original isn't on this device (it was added on another one): keeps it here, so its pictures show. */
export async function bringOriginal(known: Doc, file: File): Promise<boolean> {
  if (!/^(epub|pdf|pdf-scan|docx)$/.test(known.extractor) || (await getFile(known.id))) return false;
  // Of a Word file only pictures that didn't fit are of use.
  if (known.extractor === "docx" && !/<img data-asset="[^"]/.test((await getDoc(known.id))?.html ?? "")) return false;
  return keepFile(known.id, file);
}

// ── Words for the screen ──
/** "45 minutes", or "9 hours" for books. */
export function readingTime(words: number): string {
  const m = minutes(words), h = Math.round(m / 60);
  return m < 90 ? `${m} minute${m === 1 ? "" : "s"}` : `${h} hour${h === 1 ? "" : "s"}`;
}
export const fileSize = (bytes: number): string => (bytes < 950_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(bytes < 9_950_000 ? 1 : 0)} MB`);
/** "This looks like “Emma”, which you already have (3 highlights, 40% read)." */
export async function saidDouble(doc: Doc): Promise<string> {
  const has = [saidTraces(await tracesOf(doc.id)), saidProgress(doc)].filter(Boolean).join(", ");
  return `This looks like “${doc.title}”, which you already have${has ? ` (${has})` : ""}.`;
}

const BLOCK_END = /<\/(?:p|h[1-6]|ul|ol|blockquote|figure|table|pre|div)>\s*/g;
/** The beginning of a long text, for the preview: about 60,000 characters, not counting pictures inside it, and whole paragraphs. */
export function beginning(html: string, most = 60_000): string {
  if (html.length <= most) return html;
  let size = 0, from = 0;
  for (const m of html.matchAll(BLOCK_END)) {
    const end = m.index + m[0].length;
    size += html.slice(from, end).replace(/ src="data:[^"]*"/g, "").length;
    from = end;
    if (size >= most) return html.slice(0, end);
  }
  return html;
}

/** What a link to a file is called ("EPUB"), or "" when the link may be a web page. The server only fetches pages. */
export function fileLink(url: string): string {
  let path = "";
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`); if (/^https?:$/.test(u.protocol)) path = u.pathname; } catch { return ""; }
  // GitHub and Wikipedia show a page about a file at an address that ends like one.
  if (/\/blob\/|\/(File|Datei|Fichier|Archivo|Image):/i.test(path)) return "";
  return /\.(epub|pdf|docx?|odt|rtf|mobi|azw3?|kfx|fb2|zip)$/i.exec(path)?.[1].toUpperCase() ?? "";
}
