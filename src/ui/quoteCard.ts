// What a quote card in a note is made of, without the editor that draws it: the reader makes such cards too, and
// doesn't need to load an editor for it.
import type { Highlight } from "../lib/types";
import { HL_COLORS, canonColor } from "../lib/palette";

/** The card's attributes, also what insertQuote builds from a highlight. */
export function quoteAttrs(h: Highlight, source?: { title: string; docId: string }) {
  return { highlightId: h.id, docId: source?.docId || h.docId, color: canonColor(h.color || "yellow"), text: h.text || "", note: (h.note || "").trim(), title: source?.title || "" };
}

/** The swatch of a highlight, as a CSS variable so it follows the page colour when that changes. */
export function cardColor(color: string): string {
  const id = canonColor(color);
  return `var(--sw-${HL_COLORS.some((c) => c.id === id) ? id : "yellow"})`;
}
