// What a quote card in a note is made of, without the editor that draws it: the reader makes such cards too, and
// doesn't need to load an editor for it.
import { passageWords } from "../lib/highlightWords";
import type { Highlight } from "../lib/types";
import type { PMNode } from "../lib/notesMarkdown";
import { HL_COLORS, canonColor } from "../lib/palette";

/** Highlights as cards for a note: the words, the short note and a link back to the passage, in reading order. */
export const quoteCards = (hs: Highlight[], source?: { title: string; docId: string }): PMNode[] =>
  [...hs].sort((a, b) => a.start - b.start || a.created - b.created).map((h) => ({ type: "quoteCard", attrs: quoteAttrs(h, source) }));

/** The card's attributes. */
export function quoteAttrs(h: Highlight, source?: { title: string; docId: string }) {
  return { highlightId: h.id, docId: source?.docId || h.docId, color: canonColor(h.color || "yellow"), text: passageWords(h), note: (h.note || "").trim(), title: source?.title || "" };
}

/** The swatch of a highlight, as a CSS variable so it follows the page colour when that changes. */
export function cardColor(color: string): string {
  const id = canonColor(color);
  return `var(--sw-${HL_COLORS.some((c) => c.id === id) ? id : "yellow"})`;
}
