// What a check leaves behind: a card for what was missed, and one's own words. Everything can be taken back.
import { fillGap, firstReview } from "../../lib/recall";
import { addCards, getKept, keep, listCards, listKept, removeCard, updateCard } from "../../lib/study";
import type { Part, PartKind } from "./part";
import type { Ask } from "./asks";

export type Undo = () => Promise<unknown>;

/** What it took to let one come back: a new card, the one that was there brought nearer, or nothing, as that one comes by then anyway. */
export type Back = { was: "made" | "sooner"; undo: Undo } | { was: "there"; undo: null };

/**
 * Lets a missed one come back tomorrow. When there is a card about it already (of the same highlight, or the same
 * sentence), that one comes sooner instead of a second one being made. Null when nothing comes back: its card is paused.
 */
export async function comeBack(docId: string, { card }: Ask, now = Date.now()): Promise<Back | null> {
  const { due } = firstReview(now), says = fillGap(card.front);
  const old = (await listCards(docId)).find((c) => (card.highlightId && c.highlightId === card.highlightId) || fillGap(c.front) === says);
  if (old?.suspended) return null;
  if (old) {
    if (old.due <= due) return { was: "there", undo: null };
    await updateCard(old.id, { due });
    return { was: "sooner", undo: () => updateCard(old.id, { due: old.due }) };
  }
  await addCards([{ id: card.id, kind: card.kind, docId, highlightId: card.highlightId, front: card.front, back: card.back, context: card.context, source: card.source }], now);
  return { was: "made", undo: () => removeCard(card.id) };
}

/** Keeps what someone remembered in their own words, with the part it is about. `since`: when they began, so that more words take the place of the first ones. */
export const keepWords = (docId: string, part: Part, text: string, since: number, score?: Score) =>
  keep(docId, "recall-note", `${part.start}-${part.end}:${since}`, { text, about: part.name, section: part.title, start: part.start, end: part.end, ...score });

/** Of an explanation that was counted: how many of the points it had, and who counted (the AI, or the person ticking them off). */
export interface Score { had: number; of: number; by?: "ai" | "ticks" }
/** One earlier explanation of the same words. */
export interface Attempt extends Partial<Score> { text: string }

/** Two stretches are about the same words when what they share is most of both. */
const SAME = 0.8;
type Span = Pick<Part, "start" | "end">;
const shared = (a: Span, b: Span) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** The latest explanation of these words from before `since`, so that the next one can stand beside it. */
export async function earlier(docId: string, part: Span, since: number): Promise<Attempt | null> {
  const rows = (await listKept(docId, "recall-note")).filter((row) => {
    const d = row.data as Partial<Span> | null, at = Number(row.key.split(":")[1]);
    if (!d || !(at < since)) return false;
    return shared(d as Span, part) >= SAME * Math.max(d.end! - d.start!, part.end - part.start);
  });
  const last = rows.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.data as (Attempt & { text?: unknown }) | undefined;
  return typeof last?.text === "string" ? last : null;
}

/** What is being written, kept while it is written, so that nothing typed or said is ever lost. Each part has its own. */
export interface Draft { kind: PartKind; start: number; end: number; text: string; since: number }
/** A draft with the row it is kept in. */
export type Drafts = Map<string, Draft>;
/** A part's row: where it begins and ends. (Earlier there was one row for the whole item, called "draft".) */
export const draftKey = (d: Span) => `${d.start}-${d.end}`;
/** `null`: nothing is being written there any more. */
export const keepDraft = (docId: string, key: string, draft: Draft | null) => keep(docId, "recall-draft", key, draft ?? { text: "" });
/** Everything that is being written about this item, in the order it was last written (the latest at the end). */
export async function keptDrafts(docId: string): Promise<Drafts> {
  const rows = (await listKept(docId, "recall-draft")).sort((a, b) => a.updatedAt - b.updatedAt);
  return new Map(rows.flatMap((row) => {
    const d = row.data as Partial<Draft> | null;
    return d?.text && d.kind ? [[row.key, d as Draft]] : [];
  }));
}

/** What the fields of a window begin with. */
export interface Restored {
  mine: Partial<Record<PartKind, string>>;
  since: Partial<Record<PartKind, number>>;
  /** The row each of them came from. */
  rows: Partial<Record<PartKind, string>>;
  /** The part that was written about last. */
  latest: PartKind | undefined;
}

/**
 * Which draft belongs to which part that can be chosen now: the one kept under the same beginning and end, or else
 * one of the same kind about mostly the same words (what was just read, and "everything so far", grow as one reads).
 */
export function draftsFor(drafts: Drafts, choices: (Span & { kind: PartKind })[]): Restored {
  const out = new Map<PartKind, [string, Draft]>(), taken = new Set<string>();
  const give = (kind: PartKind, hit: [string, Draft] | undefined) => { if (hit) { out.set(kind, hit); taken.add(hit[0]); } };
  const free = () => [...drafts].reverse().filter(([key]) => !taken.has(key));
  for (const c of choices) give(c.kind, free().find(([, d]) => d.start === c.start && d.end === c.end));
  for (const c of choices) {
    if (!out.has(c.kind)) give(c.kind, free().find(([, d]) => d.kind === c.kind && shared(d, c) > 0.5 * Math.min(d.end - d.start, c.end - c.start)));
  }
  const found: Restored = { mine: {}, since: {}, rows: {}, latest: undefined };
  for (const [kind, [key, d]] of out) { found.mine[kind] = d.text; found.since[kind] = d.since; found.rows[kind] = key; }
  const order = [...drafts.keys()];
  found.latest = [...out].sort((a, b) => order.indexOf(b[1][0]) - order.indexOf(a[1][0]))[0]?.[0];
  return found;
}
