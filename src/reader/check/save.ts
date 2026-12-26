// What a check leaves behind: a card for what was missed, and one's own words. Everything can be taken back.
import { fillGap, firstReview } from "../../lib/recall";
import { addCards, getKept, keep, listCards, listKept, removeCard, updateCard } from "../../lib/study";
import type { Part, PartKind } from "./part";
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
export const keepWords = (docId: string, part: Part, text: string, since: number, score?: Score) =>
  keep(docId, "recall-note", `${part.start}-${part.end}:${since}`, { text, about: part.name, section: part.title, start: part.start, end: part.end, ...score });

/** Of an explanation that was compared with the text: how many of the points it had. */
export interface Score { had: number; of: number }
/** One earlier explanation of the same words. */
export interface Attempt extends Partial<Score> { text: string }

/** The latest explanation of these words from before `since`, so that the next one can stand beside it. */
export async function earlier(docId: string, part: Pick<Part, "start" | "end">, since: number): Promise<Attempt | null> {
  const rows = (await listKept(docId, "recall-note")).filter((row) => {
    const d = row.data as { start?: number; end?: number } | null, at = Number(row.key.split(":")[1]);
    return !!d && at < since && d.start! < part.end && part.start < d.end!;
  });
  const last = rows.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.data as (Attempt & { text?: unknown }) | undefined;
  return typeof last?.text === "string" ? last : null;
}

/** What is being written, kept while it is written, so that nothing typed or said is ever lost. */
export interface Draft { kind: PartKind; start: number; end: number; text: string; since: number }
export const keepDraft = (docId: string, draft: Draft | null) => keep(docId, "recall-draft", "draft", draft ?? { text: "" });
export async function keptDraft(docId: string): Promise<Draft | null> {
  const d = (await getKept(docId, "recall-draft", "draft"))?.data as Partial<Draft> | undefined;
  return d?.text && d.kind ? (d as Draft) : null;
}
