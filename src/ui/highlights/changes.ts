// Everything the Highlights page changes, each with the way back. What a highlight's meaning made (a card, an
// action) goes and comes with it, as in the reader, and is left alone once someone has worked with it.
import type { Meanings } from "../../lib/meanings";
import { meaningOf } from "../../lib/meanings";
import type { Card, Highlight, Task } from "../../lib/types";
import { askedFor, bringBack, make, makeCards, rowIds, takeBack, type Made } from "../../reader/after/made";
import { getDoc, listCards, putHighlight, removeCard, removeHighlight } from "../notesDeps";
import { passageFrom } from "./passage";

export type Undo = () => Promise<void>;
/** So many in one go, with a breath in between, so that the page goes on answering. */
const BATCH = 25;
async function each<T>(list: T[], fn: (x: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < list.length; i++) {
    await fn(list[i]);
    if (i % BATCH === BATCH - 1) await new Promise((r) => setTimeout(r));
  }
}
/** Each item's text is read once, however many of its highlights are worked on. */
function texts() {
  const docs = new Map<string, ReturnType<typeof getDoc>>();
  return (id: string) => {
    let d = docs.get(id);
    if (!d) docs.set(id, (d = getDoc(id)));
    return d;
  };
}

export async function editHighlights(list: Highlight[], change: (h: Highlight) => Partial<Highlight>): Promise<Undo> {
  await each(list, (h) => putHighlight({ ...h, ...change(h) }));
  return () => each(list, (h) => putHighlight(h));
}

export async function removeHighlights(list: Highlight[]): Promise<Undo> {
  const taken: Made[] = [];
  await each(list, async (h) => { await removeHighlight(h.id); taken.push(await takeBack(h)); });
  return async () => {
    await each(list, (h) => putHighlight(h));
    await each(taken, bringBack);
  };
}

export interface Changed { undo: Undo; cards: number; tasks: number }
/** Gives the highlights another colour and does what that colour does, as selecting it in the reader would. */
export async function changeMeaning(list: Highlight[], color: string, meanings: Meanings): Promise<Changed> {
  const does = meaningOf(color, meanings), text = texts();
  const moved = list.filter((h) => h.color !== color), taken: Made[] = [], made: Highlight[] = [];
  let cards = 0, tasks = 0;
  await each(moved, async (h) => {
    await putHighlight({ ...h, color });
    if (meaningOf(h.color, meanings) === does) return;
    taken.push(await takeBack(h));
    if (!does || !rowIds(h, does).length) return;
    const doc = await text(h.docId), out = await make(h, does, passageFrom(doc, h), doc?.title ?? "");
    if (out.had) return;
    if (out.card) cards++;
    if (out.task) tasks++;
    made.push(h);
  });
  return {
    cards, tasks,
    undo: async () => {
      await each(made, async (h) => { await takeBack(h); });
      await each(moved, (h) => putHighlight(h));
      await each(taken, bringBack);
    },
  };
}

/** Flashcards for those that have none yet. Returns how many were made. */
export async function cardsFrom(list: Highlight[], meanings: Meanings): Promise<{ made: number; undo: Undo }> {
  const before = await listCards(), picked = new Set(list.map((h) => h.id));
  // Those a colour had made already were asked for now, too.
  await each(before.filter((c: Card) => c.source === "auto" && picked.has(c.highlightId)), (c) => askedFor({ card: c }));
  const have = new Set(before.map((c: Card) => c.highlightId));
  const byDoc = new Map<string, Highlight[]>();
  for (const h of list) if (!have.has(h.id)) byDoc.set(h.docId, [...(byDoc.get(h.docId) ?? []), h]);
  const text = texts(), done: Highlight[] = [];
  for (const [docId, mine] of byDoc) {
    const doc = await text(docId);
    done.push(...await makeCards(mine, (h) => ({ does: meaningOf(h.color, meanings) === "word" ? "word" : "new", p: passageFrom(doc, h) }), doc?.title ?? ""));
  }
  const ids = new Set(done.map((h) => h.id)), fresh = (await listCards()).filter((c: Card) => ids.has(c.highlightId));
  return { made: fresh.length, undo: () => each(fresh, (c) => removeCard(c.id)) };
}

export interface OneMade { card?: Card; task?: Task; had?: boolean }
/** A card or an action from one highlight, asked for by name: it is the person's own, also when the colour had made it. */
export async function makeOne(h: Highlight, what: "card" | "action", meanings: Meanings): Promise<OneMade> {
  const doc = await getDoc(h.docId);
  const does = what === "action" ? "action" : meaningOf(h.color, meanings) === "word" ? "word" : "new";
  const out = await make(h, does, passageFrom(doc, h), doc?.title ?? "");
  await askedFor(out);
  return out;
}
