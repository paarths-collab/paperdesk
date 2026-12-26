// "Make cards from these?": a sentence of a highlight with its telling word left out. Only the book's own words are
// used, without AI.
import { gapQuestion } from "../gist";
import { sentences } from "../sentences";
import { addCards, listCards } from "../study";
import { listHighlights } from "../repo";
import type { Highlight } from "../types";

/** More than this from one go would be a chore rather than a help. */
const MOST = 30;

function gapFor(h: Highlight, lang?: string): { front: string; back: string; context: string } | null {
  for (const [from, to] of sentences(h.text, lang)) {
    const made = gapQuestion(h.text.slice(from, to), h.text, lang);
    if (made) return { ...made, context: h.text };
  }
  return null;
}

/** Makes cards from the highlights of these items that have none, a few from each item in turn. Returns how many. */
export async function cardsFromHighlights(docIds: string[], lang?: string): Promise<number> {
  const have = new Set((await listCards()).map((c) => c.highlightId));
  const piles: Highlight[][] = [];
  for (const id of docIds) piles.push((await listHighlights(id)).filter((h) => !have.has(h.id)));
  const made = [];
  for (let i = 0; made.length < MOST && piles.some((p) => i < p.length); i++) {
    for (const pile of piles) {
      const h: Highlight | undefined = pile[i];
      const gap: ReturnType<typeof gapFor> = h && made.length < MOST ? gapFor(h, lang) : null;
      if (h && gap) made.push({ kind: "cloze" as const, ...gap, docId: h.docId, highlightId: h.id, source: "auto" as const });
    }
  }
  if (made.length) await addCards(made);
  return made.length;
}
