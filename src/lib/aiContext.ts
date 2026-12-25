// What of an item goes to the AI with a question. The person decides how much (Settings → Privacy, settings.ai.share):
// only the words they selected, the part around them, or as much of the item as helps, and nothing at all of an item
// they keep away from the AI (doc.noAi). Every request about an item is put together here, so the choice always holds.
import type { AiContext } from "./ai";
import type { AiSettings } from "./types";

export type Share = AiSettings["share"];

/** Said wherever the AI would help with an item that is kept away from it. */
export const KEPT_AWAY = "You keep this item away from AI.";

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

/** The quoted material for a question about an item. Empty when the setting allows only a passage and there is none. */
export function articleContext(share: Share, r: Reading): AiContext[] {
  const title = r.title || "Untitled", out: AiContext[] = [];
  if (r.noAi) return out;
  const text = r.upTo === undefined ? r.text : r.text.slice(0, Math.max(0, r.upTo));
  const at = Math.min(r.passage?.start ?? r.at ?? 0, text.length);
  if (share !== "passage" && text.trim()) {
    const p = pieceAround(text, at, share === "part" ? PART_MAX : WHOLE_MAX), whole = p.start === 0 && p.end === text.length;
    const where = Math.round((p.start / Math.max(1, r.text.length)) * 100);
    out.push(whole && r.upTo === undefined ? { label: "Article", title, text: p.text }
      : { label: whole ? "What has been read so far" : "Part of the article", title: whole || !p.start ? title : `${title} (from about ${where}% of the way in)`, text: p.text });
  }
  if (r.passage?.text.trim()) out.push({ label: "Selected passage", title: r.passage.section || (out.length ? "" : title), text: r.passage.text });
  return out;
}

/** One line for the person about what goes along. */
export function sharedNote(share: Share, hasPassage: boolean): string {
  if (share === "passage") return hasPassage ? "Only the words you selected are sent." : "Your settings send only words you select, so select some first.";
  return share === "part" ? "The part you’re reading is sent, about two pages." : "The article is sent (for a long book, the part around where you are).";
}
