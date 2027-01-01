// Everything the Highlights page changes, each with the way back. What a highlight's meaning made (a card, an
// action) goes and comes with it, as in the reader, and is left alone once someone has worked with it.
import type { Meanings } from "../../lib/meanings";
import { meaningOf } from "../../lib/meanings";
import type { Card, Highlight, Task } from "../../lib/types";
import { addMade, askedFor, askedNow, bringBackAll, countMade, make, makeCards, removeMade, rowIds, toMake, toTakeBack, type Made } from "../../reader/after/made";
import { getDoc, inOneGo, listCards, putBackHighlights, putHighlights, removeHighlights as removeRows, saveCards } from "../notesDeps";
import { passageFrom } from "./passage";

/** How far a change to many has got, in highlights. */
export type Told = (done: number, total: number) => void;
/** The way back from a change. It says how far it has got, too, and returns how many stay away because they were deleted for good meanwhile. */
export type Undo = (told?: Told) => Promise<number | void>;
/** Counts every row written, and says it in highlights: that is what the person picked. */
function tally(highlights: number, rows: number, told?: Told) {
  let done = 0;
  return (n: number) => { done += n; told?.(Math.min(highlights, Math.floor((highlights * done) / (rows || 1))), highlights); };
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

/** What highlights had made, without that of those which stay away. */
const without = (list: Made[], gone: ReadonlySet<string>) => gone.size ? list.filter((m) => !gone.has((m.card ?? m.task)?.highlightId ?? "")) : list;

// Each of these is saved in one go: all of it or nothing, so that leaving part-way leaves nothing half done.
export async function editHighlights(list: Highlight[], change: (h: Highlight) => Partial<Highlight>, told?: Told): Promise<Undo> {
  const changed = list.map((h) => ({ ...h, ...change(h) }));
  await putHighlights(changed, tally(list.length, list.length, told));
  // The way back names the tags also where there were none before, so that a first tag goes again.
  const before = list.map((h, i) => ("tags" in changed[i] ? { ...h, tags: h.tags ?? [] } : h));
  return async (back) => (await putBackHighlights(before, tally(list.length, list.length, back))).size;
}

export async function removeHighlights(list: Highlight[], told?: Told): Promise<Undo> {
  const taken = await toTakeBack(list), count = tally(list.length, list.length + countMade(taken), told);
  await inOneGo(async () => { await removeRows(list.map((h) => h.id), count); await removeMade(taken, count); });
  return async (back) => {
    const again = tally(list.length, list.length + countMade(taken), back);
    let gone = new Set<string>();
    await inOneGo(async () => { gone = await putBackHighlights(list, again); await bringBackAll(without(taken, gone), again); });
    return gone.size;
  };
}

export interface Changed { undo: Undo; cards: number; tasks: number }
/** Gives the highlights another colour and does what that colour does, as selecting it in the reader would. */
export async function changeMeaning(list: Highlight[], color: string, meanings: Meanings, told?: Told): Promise<Changed> {
  const does = meaningOf(color, meanings), text = texts();
  const moved = list.filter((h) => h.color !== color), other = moved.filter((h) => meaningOf(h.color, meanings) !== does);
  const taken = await toTakeBack(other), making = does && other.some((h) => rowIds(h, does).length) ? other : [];
  // Working out each one and saving it are both counted.
  const count = tally(moved.length, moved.length + countMade(taken) + 2 * making.length, told);
  const about = async (h: Highlight) => { const doc = await text(h.docId); return { p: passageFrom(doc, h), title: doc?.title ?? "" }; };
  const rows = does ? await toMake(making, does, taken, about, count) : { cards: [], tasks: [], made: [] };
  await inOneGo(async () => {
    await putHighlights(moved.map((h) => ({ ...h, color })), count);
    await removeMade(taken, count);
    await addMade(rows, count);
  });
  return {
    cards: rows.cards.length, tasks: rows.tasks.length,
    undo: async (back) => {
      const fresh = await toTakeBack(rows.made), again = tally(moved.length, moved.length + countMade(fresh) + countMade(taken), back);
      let gone = new Set<string>();
      await inOneGo(async () => {
        await removeMade(fresh, again);
        gone = await putBackHighlights(moved, again);
        await bringBackAll(without(taken, gone), again);
      });
      return gone.size;
    },
  };
}

/** Flashcards for those that have none yet. Returns how many were made. */
export async function cardsFrom(list: Highlight[], meanings: Meanings, told?: Told): Promise<{ made: number; undo: Undo }> {
  const before = await listCards(), picked = new Set(list.map((h) => h.id));
  // Those a colour had made already were asked for now, too.
  const theirs = askedNow(before.filter((c: Card) => picked.has(c.highlightId)));
  if (theirs.length) await saveCards(theirs);
  const have = new Set(before.map((c: Card) => c.highlightId));
  const byDoc = new Map<string, Highlight[]>();
  for (const h of list) if (!have.has(h.id)) byDoc.set(h.docId, [...(byDoc.get(h.docId) ?? []), h]);
  const text = texts(), done: Highlight[] = [], all = [...byDoc.values()].reduce((sum, mine) => sum + mine.length, 0);
  const count = tally(all, all, told);
  for (const [docId, mine] of byDoc) {
    const doc = await text(docId);
    done.push(...await makeCards(mine, (h) => ({ does: meaningOf(h.color, meanings) === "word" ? "word" : "new", p: passageFrom(doc, h) }), doc?.title ?? "", undefined, count));
  }
  const ids = new Set(done.map((h) => h.id)), fresh = (await listCards()).filter((c: Card) => ids.has(c.highlightId));
  return { made: fresh.length, undo: async () => { await saveCards(fresh.map(({ id }) => ({ id, deleted: true }))); } };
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
