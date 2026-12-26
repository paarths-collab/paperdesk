// The cards and actions a colour makes, and how they are taken back. Each one's id follows from its highlight, so a
// highlight never makes the same thing twice (not on two devices either), and it stays clear what a colour made and
// what the person made (asked for by name). Only what a colour made, and nobody has touched since, goes with it.
import { firstReview } from "../../lib/recall";
import { fold } from "../../lib/search";
import { addCard, addCards, addTask, cardsFor, listCards, listTasks, removeCard, removeTask, updateCard, updateTask, type NewCard } from "../../lib/study";
import type { Card, Highlight, MeaningId, Task } from "../../lib/types";
import { actionFor, cardFor, isPhrase, wordCardFor, wordOf, type Passage } from "./make";

/** What came of a highlight. */
export interface Made { card?: Card; task?: Task }
type Mark = Pick<Highlight, "id" | "docId">;
type What = "card" | "word" | "task";
const idFor = (h: Mark, what: What) => `${h.id}:${what}`;
/** What each meaning can make. The others have their place in the Highlights tab. */
const MAKES: Partial<Record<MeaningId, What[]>> = { new: ["card"], word: ["word", "card"], action: ["task"] };
export const makesCards = (does?: MeaningId) => does === "new" || does === "word";
/** The ids of what a meaning can make of this highlight (none for a meaning that makes nothing). */
export const rowIds = (h: Mark, does?: MeaningId): string[] => ((does && MAKES[does]) || []).map((w) => idFor(h, w));

/** The live cards and actions that belong to a highlight, whoever made them. */
export async function madeFrom(h: Mark): Promise<{ cards: Card[]; tasks: Task[] }> {
  const [cards, tasks] = await Promise.all([cardsFor(h.id), listTasks(h.docId)]);
  return { cards, tasks: tasks.filter((t) => t.highlightId === h.id) };
}

/** A new row gets both its times in the same moment (ms); every later change moves one of them. */
const MOMENT = 2000;
const asMade = (r: { created: number; updatedAt: number }) => r.updatedAt - r.created < MOMENT;
/** Makes a row the person's own, however soon after it was made: it won't be taken back any more. */
export const theirs = (r: { created: number }) => ({ created: r.created - MOMENT });
const untouchedCard = (c: Card, asked: boolean) => (asked || c.source === "auto") && !c.reviews && !c.suspended && asMade(c);
const untouchedTask = (t: Task) => !t.done && !t.due && !t.repeat && !t.remind && asMade(t);

async function take(h: Mark, asked: boolean): Promise<Made> {
  const { cards, tasks } = await madeFrom(h), out: Made = {};
  out.card = cards.find((c) => (c.id === idFor(h, "card") || c.id === idFor(h, "word")) && untouchedCard(c, asked));
  out.task = tasks.find((t) => t.id === idFor(h, "task") && untouchedTask(t));
  if (out.card) await removeCard(out.card.id);
  if (out.task) await removeTask(out.task.id);
  return out;
}
/** Takes away what a colour made of this highlight, as long as nobody has touched it. Returns what went. */
export const takeBack = (h: Mark): Promise<Made> => take(h, false);
/** For the Undo of "Make flashcards": the person's own, just made and still untouched, go again. */
export const undoMade = (h: Mark): Promise<Made> => take(h, true);

/** Puts back what was taken away, for Undo. It counts as made now, so it can be taken back again. */
export async function bringBack({ card, task }: Made): Promise<void> {
  const created = Date.now();
  if (card) await updateCard(card.id, { created });
  if (task) await updateTask(task.id, { created });
}
/** The person wants to keep it whatever happens to the highlight. */
export async function keepIt({ card, task }: Made): Promise<void> {
  if (card) await updateCard(card.id, { source: "me" });
  if (task) await updateTask(task.id, theirs(task));
}

/** It was asked for by name: from now on it stays, whatever happens to the highlight. An AI card keeps saying so. */
export const askedFor = ({ card, task }: Made) => keepIt({ card: card?.source === "auto" ? card : undefined, task });

/** A card or an action from this highlight that the meaning would make, when there is one already. */
async function had(h: Mark, does: MeaningId): Promise<Made | undefined> {
  const { cards, tasks } = await madeFrom(h), ids = rowIds(h, does);
  const card = cards.find((c) => ids.includes(c.id)), task = tasks.find((t) => ids.includes(t.id));
  return card || task ? { card, task } : undefined;
}
/** A word card for the same word. The same word marked twice isn't learnt twice. */
export async function wordCard(word: string): Promise<Card | undefined> {
  const same = fold(word), all = (await listCards()).filter((c) => c.kind === "word" && fold(c.front) === same);
  return all.find((c) => c.back) ?? all[0];
}

/** Finds the meaning of a word when that was looked up before. */
type Known = (p: Passage) => Promise<string>;
/** The card a meaning makes of a passage. Said in full, because a removed row with this id may be there from before. */
async function newCard(h: Mark, does: MeaningId, p: Passage, title: string, known?: Known): Promise<NewCard> {
  const word = does === "word" && isPhrase(p), text = word ? wordCardFor(p, known ? await known(p) : "") : cardFor(p, title), created = Date.now();
  return {
    id: idFor(h, word ? "word" : "card"), docId: h.docId, highlightId: h.id, created, ...text, source: "auto",
    ...firstReview(created), last: 0, reviews: 0, right: 0, lapses: 0, suspended: false, history: [],
  };
}

export interface Outcome extends Made { /** It was there already; nothing new was made. */ had?: boolean }
/** Does what a meaning does with a highlight. */
export async function make(h: Mark, does: MeaningId, p: Passage, title: string, known?: Known): Promise<Outcome> {
  if (!MAKES[does]) return {};
  const old = await had(h, does);
  if (old) return { ...old, had: true };
  if (does === "action") {
    return { task: await addTask({ id: idFor(h, "task"), docId: h.docId, highlightId: h.id, created: Date.now(), text: actionFor(p) || p.text, done: false, doneAt: 0, due: 0, repeat: "", remind: "", log: [] }) };
  }
  if (does === "word" && isPhrase(p)) { const same = await wordCard(wordOf(p)); if (same) return { card: same, had: true }; }
  return { card: await addCard(await newCard(h, does, p, title, known)) };
}

/** So many are worked out and saved in one go, with a breath in between: the page goes on answering. */
const BATCH = 25;
/** The cards of many highlights at once, asked for with a button, so they are the person's own. Returns the highlights that got one: a word that has a card gets no second. */
export async function makeCards(list: Highlight[], about: (h: Highlight) => { does: MeaningId; p: Passage }, title: string, known?: Known): Promise<Highlight[]> {
  const words = new Set((await listCards()).filter((c) => c.kind === "word").map((c) => fold(c.front))), done: Highlight[] = [];
  for (let i = 0; i < list.length; i += BATCH) {
    const rows: NewCard[] = [], from: Highlight[] = [];
    for (const h of list.slice(i, i + BATCH)) {
      const { does, p } = about(h), word = does === "word" && isPhrase(p) ? fold(wordOf(p)) : "";
      if (word && words.has(word)) continue;
      if (word) words.add(word);
      rows.push({ ...(await newCard(h, does, p, title, known)), source: "me" });
      from.push(h);
    }
    // One time for them all, taken just before they are saved: working out a batch can take seconds on a slow phone, and
    // takeBack knows a row that nobody has touched by its two times lying together.
    const now = Date.now();
    await addCards(rows.map((r) => ({ ...r, ...firstReview(now), created: now })), now);
    done.push(...from);
    await new Promise((r) => setTimeout(r));
  }
  return done;
}
