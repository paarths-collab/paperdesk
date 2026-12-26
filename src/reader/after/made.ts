// The cards and actions a colour makes, and how they are taken back. Each one's id follows from its highlight, so a
// highlight never makes the same thing twice (not on two devices either), and it stays clear what a colour made and
// what the person made (asked for by name). Only what a colour made, and nobody has touched since, goes with it.
import { firstReview } from "../../lib/recall";
import { AT_ONCE } from "../../lib/repo";
import { fold } from "../../lib/search";
import { addCard, addCards, addTask, allTasks, cardsFor, cardsOfAll, listCards, listTasks, removeCard, removeTask, saveCards, saveTasks, updateCard, updateTask, type NewCard } from "../../lib/study";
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
/** Not the person's own yet: what a colour made, also with a meaning the AI had looked up. An AI card that was asked for keeps its label, and is told by its times. */
const byColour = (c: Card) => c.source !== "me" && asMade(c);
/** What makes such a card the person's own. */
export const owned = (c: Card): Partial<Card> => (c.source === "ai" ? theirs(c) : { source: "me" });
/** `asked`: also one that was asked for by name a moment ago. */
const untouchedCard = (c: Card, asked: boolean) => !c.reviews && !c.suspended && (byColour(c) || (asked && c.updatedAt - c.created < 2 * MOMENT));
const untouchedTask = (t: Task) => !t.done && !t.due && !t.repeat && !t.remind && asMade(t);

function toTake(h: Mark, { cards, tasks }: { cards: Card[]; tasks: Task[] }, asked: boolean): Made {
  const out: Made = {};
  out.card = cards.find((c) => (c.id === idFor(h, "card") || c.id === idFor(h, "word")) && untouchedCard(c, asked));
  out.task = tasks.find((t) => t.id === idFor(h, "task") && untouchedTask(t));
  return out;
}
async function take(h: Mark, asked: boolean): Promise<Made> {
  const out = toTake(h, await madeFrom(h), asked);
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
  if (card) await updateCard(card.id, owned(card));
  if (task) await updateTask(task.id, theirs(task));
}

/** It was asked for by name: from now on it stays, whatever happens to the highlight. */
export const askedFor = ({ card, task }: Made) => keepIt({ card: card && askedNow([card]).length ? card : undefined, task });
/** Those of these cards that a colour had made, with what makes them the person's own. */
export const askedNow = (cards: Card[]) => cards.filter((c) => c.source === "auto" || byColour(c)).map((c) => ({ id: c.id, ...owned(c) }));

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
  // A meaning that is known was looked up with the AI, and the card says so.
  const word = does === "word" && isPhrase(p), meaning = word && known ? await known(p) : "", text = word ? wordCardFor(p, meaning) : cardFor(p, title), created = Date.now();
  return {
    id: idFor(h, word ? "word" : "card"), docId: h.docId, highlightId: h.id, created, ...text, source: meaning ? "ai" : "auto",
    ...firstReview(created), last: 0, reviews: 0, right: 0, lapses: 0, suspended: false, history: [],
  };
}

const newTask = (h: Mark, p: Passage) => ({ id: idFor(h, "task"), docId: h.docId, highlightId: h.id, created: Date.now(), text: actionFor(p) || p.text, done: false, doneAt: 0, due: 0, repeat: "" as const, remind: "" as const, log: [] as number[] });

export interface Outcome extends Made { /** It was there already; nothing new was made. */ had?: boolean }
/** Does what a meaning does with a highlight. */
export async function make(h: Mark, does: MeaningId, p: Passage, title: string, known?: Known): Promise<Outcome> {
  if (!MAKES[does]) return {};
  const old = await had(h, does);
  if (old) return { ...old, had: true };
  if (does === "action") {
    return { task: await addTask(newTask(h, p)) };
  }
  if (does === "word" && isPhrase(p)) { const same = await wordCard(wordOf(p)); if (same) return { card: same, had: true }; }
  return { card: await addCard(await newCard(h, does, p, title, known)) };
}

/** So many are worked out and saved in one go, with a breath in between: the page goes on answering. */
const BATCH = 25;
/** The cards of many highlights at once, asked for with a button, so they are the person's own. Returns the highlights that got one: a word that has a card gets no second. */
export async function makeCards(list: Highlight[], about: (h: Highlight) => { does: MeaningId; p: Passage }, title: string, known?: Known, wrote?: (n: number) => void): Promise<Highlight[]> {
  const words = new Set((await listCards()).filter((c) => c.kind === "word").map((c) => fold(c.front))), done: Highlight[] = [];
  for (let i = 0; i < list.length; i += BATCH) {
    const rows: NewCard[] = [], from: Highlight[] = [];
    for (const h of list.slice(i, i + BATCH)) {
      const { does, p } = about(h), word = does === "word" && isPhrase(p) ? fold(wordOf(p)) : "";
      if (word && words.has(word)) continue;
      if (word) words.add(word);
      rows.push(await newCard(h, does, p, title, known));
      from.push(h);
    }
    // One time for them all, taken just before they are saved: working out a batch can take seconds on a slow phone, and
    // takeBack knows a row that nobody has touched by its two times lying together.
    const now = Date.now();
    await addCards(rows.map((r) => ({ ...r, ...firstReview(now), created: now })).map((c) => ({ ...c, ...owned(c as Card) })), now);
    done.push(...from);
    wrote?.(from.length);
    await new Promise((r) => setTimeout(r));
  }
  return done;
}

// ── Many at once ─────────────────────────────────────────────────────
// For a change to thousands of highlights: the cards and actions are read once and written a few hundred at a time,
// inside the caller's transaction (inOneGo).

/** The cards and actions of each of these highlights, read once for all of them. */
async function madeFromAll(list: Mark[]): Promise<(h: Mark) => { cards: Card[]; tasks: Task[] }> {
  const ids = new Set(list.map((h) => h.id)), out = new Map<string, { cards: Card[]; tasks: Task[] }>();
  const of = (id: string) => out.get(id) ?? out.set(id, { cards: [], tasks: [] }).get(id)!;
  for (const c of await cardsOfAll([...ids])) of(c.highlightId).cards.push(c);
  for (const t of await allTasks()) if (ids.has(t.highlightId)) of(t.highlightId).tasks.push(t);
  return (h) => out.get(h.id) ?? { cards: [], tasks: [] };
}

/** What `takeBack` would take away from each, without taking it yet. */
export async function toTakeBack(list: Mark[]): Promise<Made[]> {
  const of = await madeFromAll(list);
  return list.map((h) => toTake(h, of(h), false)).filter((m) => m.card || m.task);
}

export interface Rows { cards: NewCard[]; tasks: (Partial<Task> & { id: string })[] }
/** What the new meaning makes of these, once `gone` has been taken back. `made` are the highlights that get something.
 *  Working out thousands of questions takes a while: there is a breath in between, and `worked` is told. */
export async function toMake(list: Highlight[], does: MeaningId, gone: Made[], about: (h: Highlight) => Promise<{ p: Passage; title: string }>, worked?: (n: number) => void): Promise<Rows & { made: Highlight[] }> {
  const out: Rows & { made: Highlight[] } = { cards: [], tasks: [], made: [] };
  if (!MAKES[does]) return out;
  const away = new Set(gone.flatMap((m) => [m.card?.id, m.task?.id])), of = await madeFromAll(list);
  const words = new Set(does !== "word" ? [] : (await listCards()).filter((c) => c.kind === "word" && !away.has(c.id)).map((c) => fold(c.front)));
  for (const [i, h] of list.entries()) {
    if (i % BATCH === BATCH - 1) {
      worked?.(BATCH);
      await new Promise((r) => setTimeout(r));
    }
    const ids = rowIds(h, does), { cards, tasks } = of(h);
    if ([...cards, ...tasks].some((r) => ids.includes(r.id) && !away.has(r.id))) continue;
    const { p, title } = await about(h);
    if (does === "action") out.tasks.push(newTask(h, p));
    else {
      const word = does === "word" && isPhrase(p) ? fold(wordOf(p)) : "";
      if (word && words.has(word)) continue;
      if (word) words.add(word);
      out.cards.push(await newCard(h, does, p, title));
    }
    out.made.push(h);
  }
  return out;
}

/** A few hundred rows at a time, each lot with the time it is saved, and whoever counts is told. */
async function lots<T>(list: T[], save: (some: T[], now: number) => Promise<unknown>, wrote?: (n: number) => void): Promise<void> {
  for (let i = 0; i < list.length; i += AT_ONCE) {
    const some = list.slice(i, i + AT_ONCE);
    await save(some, Date.now());
    wrote?.(some.length);
  }
}
const cardsIn = (list: Made[]) => list.flatMap((m) => (m.card ? [m.card] : []));
const tasksIn = (list: Made[]) => list.flatMap((m) => (m.task ? [m.task] : []));

export async function addMade({ cards, tasks }: Rows, wrote?: (n: number) => void): Promise<void> {
  // The two times of a new row lie together: that is how one nobody has touched is told.
  await lots(cards, (some, now) => saveCards(some.map((c) => ({ ...c, ...firstReview(now), created: now }) as Card)), wrote);
  await lots(tasks, (some, now) => saveTasks(some.map((t) => ({ ...t, created: now }))), wrote);
}
export async function removeMade(list: Made[], wrote?: (n: number) => void): Promise<void> {
  await lots(cardsIn(list), (some) => saveCards(some.map(({ id }) => ({ id, deleted: true }))), wrote);
  await lots(tasksIn(list), (some) => saveTasks(some.map(({ id }) => ({ id, deleted: true }))), wrote);
}
/** `bringBack` for many. */
export async function bringBackAll(list: Made[], wrote?: (n: number) => void): Promise<void> {
  await lots(cardsIn(list), (some, created) => saveCards(some.map(({ id }) => ({ id, created }))), wrote);
  await lots(tasksIn(list), (some, created) => saveTasks(some.map(({ id }) => ({ id, created }))), wrote);
}
/** How many rows these are. */
export const countMade = (list: Made[]) => cardsIn(list).length + tasksIn(list).length;
