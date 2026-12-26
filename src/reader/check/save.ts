// What a check leaves behind: a card for what was missed, and one's own words. Everything can be taken back.
import { fillGap, firstReview } from "../../lib/recall";
import { addCards, keep, listCards, removeCard, updateCard } from "../../lib/study";
import type { Part } from "./part";
import type { Ask } from "./asks";

export type Undo = () => Promise<unknown>;

/**
 * Lets a missed one come back tomorrow. When there is a card about it already (of the same highlight, or the same
 * sentence), that one comes sooner instead of a second one being made. Null when nothing comes back: its card is paused.
 */
export async function comeBack(docId: string, { card }: Ask, now = Date.now()): Promise<Undo | null> {
  const { due } = firstReview(now), says = fillGap(card.front);
  const old = (await listCards(docId)).find((c) => (card.highlightId && c.highlightId === card.highlightId) || fillGap(c.front) === says);
  if (old?.suspended) return null;
  if (old) {
    if (old.due <= due) return async () => {};
    await updateCard(old.id, { due });
    return () => updateCard(old.id, { due: old.due });
  }
  await addCards([{ id: card.id, kind: card.kind, docId, highlightId: card.highlightId, front: card.front, back: card.back, context: card.context, source: card.source }], now);
  return () => removeCard(card.id);
}

/** Keeps what someone remembered in their own words, with the part it is about. `since`: when they began, so that more words take the place of the first ones. */
export const keepWords = (docId: string, part: Part, text: string, since: number) =>
  keep(docId, "recall-note", `${part.start}-${part.end}:${since}`, { text, about: part.name, section: part.title, start: part.start, end: part.end });
