// Footnote marks in a paragraph ("¹", "[3]", "*"), for cutting it into sentences and words: with them in the text,
// "distracted.¹ Distractibility" is one sentence and speed reading shows "Attention1". The voice leaves out the
// same ones (listen/spoken.ts). Nothing is taken from the text itself: a mark becomes as many spaces, so that every
// place in the text stays where it was.
import type { Place } from "../lib/search";
import type { KitApi } from "./kit";
import { isNoteMark } from "./listen/spoken";

/** "[3]" or "[3, 14]" that is only text (a pasted page). */
const REFERENCE = /\[\d{1,3}(?:\s?[,–-]\s?\d{1,3})*\]/g;

/** The words of a paragraph, from one place in the item's text to another, with its marks blanked. */
export function unmarked(api: KitApi, el: Element, start: number, end: number): string {
  const text = api.text(), english = (api.root.closest<HTMLElement>("[lang]")?.lang || "en").startsWith("en");
  let words = text.slice(start, end).replace(REFERENCE, (m) => " ".repeat(m.length));
  for (const mark of el.querySelectorAll('sup, a[href^="#"]')) {
    const from = api.offsetOf(mark, 0), a = Math.max(start, from), b = Math.min(end, from + (mark.textContent || "").length);
    if (from >= 0 && b > a && isNoteMark(mark, text.slice(Math.max(start, from - 40), from), english)) words = words.slice(0, a - start) + " ".repeat(b - a) + words.slice(b - start);
  }
  return words;
}
