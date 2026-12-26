// "Make cards from these?": a sentence of a highlight with its telling word left out. Only the book's own words are
// used, without AI.
import { gapQuestion } from "../gist";
import { sentences } from "../sentences";
import { addCards, listCards } from "../study";
import { db } from "../db";
import { listHighlights } from "../repo";
import type { Highlight } from "../types";
import { broughtOf, lastImport, remember } from "./save";

/** An item's highlights, those that were put into the book's text too. */
async function marked(docId: string): Promise<Highlight[]> {
  const gone = (await broughtOf(docId))?.into?.marks ?? [];
  const moved = (await db().highlights.bulkGet(gone)).filter((h): h is Highlight => !!h && !h.deleted && h.docId !== docId);
  return [...(await listHighlights(docId)), ...moved];
}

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
  for (const id of docIds) piles.push((await marked(id)).filter((h) => !have.has(h.id)));
  const made = [];
  for (let i = 0; made.length < MOST && piles.some((p) => i < p.length); i++) {
    for (const pile of piles) {
      const h: Highlight | undefined = pile[i];
      const gap: ReturnType<typeof gapFor> = h && made.length < MOST ? gapFor(h, lang) : null;
      if (h && gap) made.push({ kind: "cloze" as const, ...gap, docId: h.docId, highlightId: h.id, source: "auto" as const });
    }
  }
  if (made.length) {
    // They are part of the import: its Undo takes them too, as long as they are as made.
    const ids = (await addCards(made)).map((c) => c.id), undo = await lastImport();
    if (undo.steps.length) await remember({ ...undo, cards: [...(undo.cards ?? []), ...ids] });
  }
  return made.length;
}
