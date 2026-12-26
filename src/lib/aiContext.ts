// What of an item goes to the AI with a question. The person decides how much (Settings → Privacy, settings.ai.share):
// only the words they selected, the part around them, or as much of the item as helps, and nothing at all of an item
// they keep away from the AI (doc.noAi). Every request about an item is put together here, so the choice always holds.
import type { AiContext } from "./ai";
import type { AiSettings, Doc } from "./types";
import { wordsOfHtml } from "./words";

export type Share = AiSettings["share"];

/** Said wherever the AI would help with an item that is kept away from it. */
export const KEPT_AWAY = "You keep this item away from AI.";
/** Said while an item may be kept away on another device and this one hasn't heard yet (see aiHold.ts). */
export const CHECKING = "Checking with your other devices…";

/** Most of an item that is sent: about 9,000 words. */
export const WHOLE_MAX = 55_000;
/** "The part around it": about two pages before and after. */
export const PART_MAX = 6_000;

export interface Reading {
  title: string;
  text: string;
  /** The place being read (a text offset). */
  at?: number;
  /** The words the question is about. */
  passage?: { text: string; start?: number; section?: string } | null;
  /** Leave out everything from here on: what hasn't been read yet. */
  upTo?: number;
  /** The person keeps this item away from the AI. */
  noAi?: boolean;
  /** What they are reading this item for, when the question is about that. */
  goal?: string;
}

// ── Not spoiling a story ──
/** Can a later page spoil an earlier one? A book, or anything that tells a story, that isn't finished. */
export const canSpoil = (d: Partial<Pick<Doc, "kind" | "genre" | "done">>): boolean => !d.done && (d.kind === "book" || d.genre === "Fiction");

type Saved = Pick<Doc, "title" | "text"> & Partial<Pick<Doc, "html" | "progress" | "kind" | "genre" | "done" | "noAi">>;
/** An item as a question outside the reader has it (Home, notes): its words, where the person is by what was saved, and, for a story, nothing after that. */
export function savedReading(d: Saved): Reading {
  const text = d.html ? wordsOfHtml(d.html) : d.text, at = Math.round((d.progress || 0) * text.length), end = text.indexOf("\n", at);
  return { title: d.title, text, at, noAi: d.noAi, ...(canSpoil(d) ? { upTo: !at ? 0 : end < 0 ? text.length : end } : {}) };
}

/** A piece of about `size` characters around a place, cut between paragraphs or words. */
export function pieceAround(text: string, at: number, size: number): { text: string; start: number; end: number } {
  if (text.length <= size) return { text, start: 0, end: text.length };
  let start = Math.max(0, Math.min(at - Math.round(size * 0.6), text.length - size)), end = Math.min(text.length, start + size);
  const tidy = (from: number, to: number, last: boolean) => {
    const slice = text.slice(from, to), line = last ? slice.lastIndexOf("\n") : slice.indexOf("\n"), space = last ? slice.lastIndexOf(" ") : slice.indexOf(" ");
    return from + (line >= 0 ? line + 1 : space >= 0 ? space + 1 : 0);
  };
  if (start > 0) start = tidy(start, Math.min(at, start + 400), false);
  if (end < text.length) end = tidy(Math.max(at, end - 400), end, true);
  return { text: text.slice(start, end).trim(), start, end };
}

/**
 * The quoted material for a question about an item. Empty when the setting allows only a passage and there is none.
 * The words picked and the goal come first: whatever is cut for length is cut from the end, so the text around gives way.
 */
export function articleContext(share: Share, r: Reading): AiContext[] {
  const title = r.title || "Untitled", out: AiContext[] = [];
  if (r.noAi) return out;
  const text = r.upTo === undefined ? r.text : r.text.slice(0, Math.max(0, r.upTo));
  const at = Math.min(r.passage?.start ?? r.at ?? 0, text.length), goes = share !== "passage" && !!r.text.trim();
  if (r.passage?.text.trim()) out.push({ label: "Selected passage", title: r.passage.section || (goes ? "" : title), text: r.passage.text });
  if (r.goal) out.push({ label: "My reading goal", title: "", text: r.goal });
  if (!goes) return out;
  if (!text.trim()) return [...out, { label: "Nothing has been read yet", title, text: "(The reader hasn’t read any of this yet, so none of it is quoted.)" }];
  const p = pieceAround(text, at, share === "part" ? PART_MAX : WHOLE_MAX), whole = p.start === 0 && p.end === text.length;
  const where = Math.round((p.start / Math.max(1, r.text.length)) * 100), read = r.upTo !== undefined;
  const far = text.length < r.text.length ? ` (reader is ${Math.round((text.length / r.text.length) * 100)}% in)` : "";
  const label = read ? `${whole ? "What" : "Part of what"} has been read so far${far}`
    : whole ? "Article" : "Part of the article";
  out.push({ label, title: whole || !p.start ? title : `${title} (from about ${where}% of the way in)`, text: p.text });
  return out;
}

/** One line for the person about what goes along. */
export function sharedNote(share: Share, hasPassage: boolean, story = false): string {
  if (share === "passage") return hasPassage ? "Only the words you selected are sent, with the heading or title above them." : "Your settings send only words you select, so select some first.";
  if (story) return share === "part" ? "About two pages are sent, up to where you’ve read." : "Only what you’ve read so far is sent.";
  return share === "part" ? "The part you’re reading is sent, about two pages (a short text is sent whole)." : "The article is sent (for a long book, the part around where you are).";
}

/** What the items kept away are called, for the links written in words. */
export interface KeptNames { titles?: readonly string[]; /** Does `[[name]]` lead to one of them, whatever it is called now? */ linked?(name: string): boolean }
// A name as `[[` writes it: without square brackets of its own.
const written = (s: string) => s.replace(/[[\]\s]+/g, " ").trim().toLowerCase();
export const plain = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Does a line, a heading or a title name one of these items (given as `plain` has them)? A very short name only counts when it is all there is. */
export function names(said: string, titles: Iterable<string>): boolean {
  const s = plain(said);
  return [...titles].some((t) => s === t || s === `notes on ${t}` || s.includes(`“${t}”`) || (t.length >= 8 && s.includes(t)));
}

/** A `[[Name]]` of a kept-away item goes without the name. */
export function unlinkNames(words: string, kept: KeptNames): string {
  return words.replace(/\[\[([^[\]\n]+)\]\]/g, (all: string, name: string) => (kept.linked?.(name) || kept.titles?.some((t) => written(t) === written(name)) ? "(a link)" : all));
}

/** A highlight's note (plain words) as it may be sent: without kept-away links, and without lines that name one of those items. */
export function noteToSend(note: string, kept: KeptNames): string {
  const titles = (kept.titles ?? []).map(plain).filter(Boolean);
  const out = unlinkNames(note, kept).split("\n").filter((line) => !names(line, titles)).join("\n");
  return names(out, titles) ? "" : out; // a name broken over two lines
}
