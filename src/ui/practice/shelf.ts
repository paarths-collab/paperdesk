// The cards with, in short, the items they come from; and the way back from a card to its place in the text.
import { findQuote } from "../../lib/quotes";
import type { Card, Doc } from "../../lib/types";
import { allHighlights, getDoc, listCards, listDocs, updateCard, useLive } from "../deps";
import { statusOf } from "../library-logic";
import { hrefFor } from "../router";
import { sentenceOf } from "./grade";
import { undone, type Item, type Sitting } from "./sitting";

export interface Shelf {
  cards: Card[];
  items: Record<string, Item>;
  /** Every item in the library, last used first. */
  recent: { id: string; title: string }[];
  /** What was being read last, unless it is finished. */
  goOn?: { id: string; title: string };
}
const lastUsed = (d: Doc) => Math.max(d.openedAt, d.addedAt);
async function read(): Promise<Shelf> {
  const [cards, docs] = await Promise.all([listCards(), listDocs()]);
  const goOn = docs.filter((d) => d.openedAt && statusOf(d) !== "finished").sort((a, b) => b.openedAt - a.openedAt)[0];
  return {
    cards, items: Object.fromEntries(docs.map((d) => [d.id, { title: d.title, lang: d.lang }])),
    // Only the names: the texts themselves are not held on to.
    recent: docs.sort((a, b) => lastUsed(b) - lastUsed(a)).map(({ id, title }) => ({ id, title })), goOn: goOn && { id: goOn.id, title: goOn.title },
  };
}
/** The shelf, kept up to date; null until it has been read. */
export const useShelf = () => useLive<Shelf | null>(read, [], null);

/** Takes back the last thing done in a sitting, also in what is saved. Of an answer only what it changed: the words may
 *  have been changed since, in the list of all cards or on another device. */
export async function takeBack(s: Sitting): Promise<Sitting | undefined> {
  const u = undone(s);
  if (!u || u.step.did === "skip") return u?.sitting;
  const { id, did, before: { step, due, last, reviews, right, lapses, history } } = u.step;
  const card = await updateCard(id, did === "remove" ? { deleted: false } : { step, due, last, reviews, right, lapses, history });
  return { ...u.sitting, cards: { ...u.sitting.cards, [id]: card } };
}

/** A link to where a card comes from: its highlight, or its sentence. ("" when it was written by hand.) */
export function linkOf(c: Card): string {
  if (!c.docId) return "";
  const sentence = sentenceOf(c);
  return c.highlightId ? hrefFor.highlight(c.docId, c.highlightId) : sentence ? hrefFor.passage(c.docId, { offset: 0, snippet: sentence }) : hrefFor.read(c.docId);
}
/** The same place, looked up in the text as it is now: the highlight may be gone, and the sentence may stand there more than once. */
export async function placeOf(c: Card): Promise<string> {
  try {
    if (c.highlightId && (await allHighlights()).some((h) => h.id === c.highlightId)) return hrefFor.highlight(c.docId, c.highlightId);
    // An answer of some length may be the passage itself; a short one ("Four days") stands in too many places.
    const words = sentenceOf(c) || (/(\S+\s+){5}/.test(c.back) ? c.back : ""), doc = words ? await getDoc(c.docId) : undefined, at = doc && findQuote(doc.text, words);
    if (at) return hrefFor.passage(c.docId, { offset: at[0], snippet: doc.text.slice(...at) });
  } catch { /* the item then opens where it was left */ }
  return hrefFor.read(c.docId);
}
