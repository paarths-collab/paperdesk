// Finding cards again in a long list: plain functions, worked out once for each card so typing stays quick.
import { cardStage } from "../../lib/recall";
import { fold } from "../../lib/search";
import type { Card } from "../../lib/types";
import { asText } from "./grade";
import type { Shelf } from "./shelf";

type Stage = ReturnType<typeof cardStage> | "paused";
export const KINDS: readonly (readonly [Card["kind"], string])[] = [["basic", "Questions"], ["cloze", "Missing words"], ["word", "Words"], ["quiz", "With options"]];
export const STAGES: readonly (readonly [Stage, string])[] = [["new", "New"], ["learning", "Learning"], ["remembered", "Known"], ["paused", "Not asked for now"]];
export const stageOf = (c: Card): Stage => (c.suspended ? "paused" : cardStage(c));

export interface Row { card: Card; ask: string; answer: string; title: string; /** The language of the item it comes from. */ lang?: string; /** Everything about it, to search in. */ find: string }
/** Every card newest first; or only the words, from A to Z. */
export function rowsOf({ cards, items }: Pick<Shelf, "cards" | "items">, words: boolean): Row[] {
  const by = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  const picked = words ? cards.filter((c) => c.kind === "word").sort((a, b) => by.compare(a.front, b.front)) : [...cards].sort((a, b) => b.created - a.created);
  return picked.map((card) => {
    const { ask, answer } = asText(card), { title = "", lang } = items[card.docId] ?? {};
    return { card, ask, answer, title, lang, find: fold(`${ask}\n${answer}\n${card.context}\n${title}`) };
  });
}
export interface Filter { docId: string; kind: string; stage: string }
/** The rows with all the words that were typed, in any order. `words` are folded already. */
export const filtered = (rows: readonly Row[], f: Filter, words: readonly string[]): Row[] =>
  rows.filter(({ card, find }) => (!f.docId || card.docId === f.docId) && (!f.kind || card.kind === f.kind) && (!f.stage || stageOf(card) === f.stage) && words.every((w) => find.includes(w)));
