// One sitting of practice: which cards are for today and in which order, and what each answer does to the row of cards
// still to come. Plain functions; the screen saves the answers. A sitting is kept in this tab for the day, so looking
// something up in the book and coming back goes on with the same card.
import { dayKey, dayStart, isDue } from "../../lib/recall";
import type { Card, Doc, Grade, Session } from "../../lib/types";

// ── Which cards ──
/** Everything, or only one item's cards, only words, or only what was missed lately. */
/** `ids`: just these cards (the ones about an idea, from the map), with commas between. */
export interface Which { docId?: string; only?: "words" | "missed"; ids?: string }
export const whichFrom = (p: URLSearchParams): Which => {
  const only = p.get("only");
  return { ...(p.get("doc") ? { docId: p.get("doc")! } : {}), ...(p.get("ids") ? { ids: p.get("ids")! } : {}), ...(only === "words" || only === "missed" ? { only } : {}) };
};
export const paramsOf = (p: Which): Record<string, string> => ({ ...(p.docId ? { doc: p.docId } : {}), ...(p.ids ? { ids: p.ids } : {}), ...(p.only ? { only: p.only } : {}) });
const sameOnes = (a: Which, b: Which) => a.docId === b.docId && a.only === b.only && a.ids === b.ids;

/** "Lately" is the last week. */
const LATELY = 7 * 86_400_000;
const missedLately = (c: Card, now: number) => c.history.some((h) => h.grade === "again" && h.at > now - LATELY);
export const fits = (c: Card, w: Which, now: number) =>
  (!w.docId || c.docId === w.docId) && (!w.ids || w.ids.split(",").includes(c.id)) && (w.only !== "words" || c.kind === "word") && (w.only !== "missed" || missedLately(c, now));

const bySoonest = (a: Card, b: Card) => a.due - b.due || a.created - b.created;
/** Cards from one highlight or one sentence. ("" = a card of its own.) */
const passage = (c?: Card) => (c ? c.highlightId || (c.context && `${c.docId}\n${c.context}`) : "");
/** Oldest first, but never three from one passage in a row: they give each other away. */
export function inTurn(cards: readonly Card[]): Card[] {
  const left = [...cards].sort(bySoonest), out: Card[] = [];
  while (left.length) {
    const now = passage(out.at(-1)), other = now && now === passage(out.at(-2)) ? left.findIndex((c) => passage(c) !== now) : 0;
    out.push(...left.splice(Math.max(0, other), 1));
  }
  return out;
}

export interface Today {
  /** To ask now, in order. */
  cards: Card[];
  /** Due as well, but more than a day's worth: they can wait. */
  waiting: number;
  /** Answered already today. */
  done: number;
}
/** What is for today: the cards that are due, up to the most the person wants in a day. */
export function todays(cards: readonly Card[], perDay: number, now: number, which: Which = {}): Today {
  const done = cards.filter((c) => c.last >= dayStart(now)).length, room = Math.max(0, perDay - done);
  const due = cards.filter((c) => isDue(c, now) && fits(c, which, now)).sort(bySoonest);
  return { cards: inTurn(due.slice(0, room)), waiting: Math.max(0, due.length - room), done };
}
/** Today's number: on Practice, on Home and on the badge in the sidebar. */
export const countToday = (cards: readonly Card[], perDay: number, now = Date.now()): number => todays(cards, perDay, now).cards.length;
/** How many cards there would be for each choice, by "", "words", "missed" and each item's id. */
export function choices(cards: readonly Card[], perDay: number, now: number): Map<string, number> {
  const out = new Map<string, number>(), room = Math.max(0, perDay - cards.filter((c) => c.last >= dayStart(now)).length);
  const add = (k: string) => out.set(k, Math.min(room, (out.get(k) ?? 0) + 1));
  for (const c of cards) {
    if (!isDue(c, now)) continue;
    add("");
    if (c.kind === "word") add("words");
    if (missedLately(c, now)) add("missed");
    if (c.docId) add(c.docId);
  }
  return out;
}
/** For someone who wants to go on: the next cards, soonest first, without those answered today. */
export const further = (cards: readonly Card[], now: number, which: Which = {}, most = 10): Card[] =>
  inTurn(cards.filter((c) => !c.suspended && c.last < dayStart(now) && fits(c, which, now)).sort(bySoonest).slice(0, most));

/** About 25 seconds for a card. */
export const minutesFor = (cards: number) => Math.max(1, Math.round((cards * 25) / 60));

/** When there is something to do again, in days from today (0 = later today), and how many cards then. */
export function comingUp(cards: readonly Card[], perDay: number, now: number): { days: number; count: number } | null {
  const today = dayStart(now), counts = new Map<number, number>();
  for (const c of cards) {
    if (c.suspended || c.deleted) continue;
    // What is still waiting is for tomorrow.
    const days = c.due <= now ? 1 : Math.round((dayStart(c.due) - today) / 86_400_000);
    counts.set(days, (counts.get(days) ?? 0) + 1);
  }
  if (!counts.size) return null;
  const days = Math.min(...counts.keys());
  return { days, count: Math.min(perDay, counts.get(days)!) };
}

// ── The sitting ──
interface Step {
  did: "grade" | "skip" | "remove";
  id: string;
  grade?: Grade;
  /** The card went to the end of the row, to be asked once more. */
  moved: boolean;
  /** The card before it. */
  before: Card;
}
/** What a card needs to know about the item it comes from. */
export type Item = Pick<Doc, "title" | "lang">;
export interface Sitting {
  /** Also the id of the Session it is recorded as. */
  id: string;
  which: Which;
  /** The items the cards come from, by id. */
  items: Record<string, Item>;
  start: number;
  /** Time spent on the cards. */
  ms: number;
  cards: Record<string, Card>;
  /** Still to come. The first one is on the screen. */
  row: string[];
  /** Forgotten, and asked once more at the end. That happens once to a card in a sitting. */
  twice: string[];
  steps: Step[];
  /** The answer is showing. */
  shown: boolean;
  /** What was typed into the gaps, or the option that was picked. */
  tried: string[];
}
export const begin = (cards: readonly Card[], which: Which, now: number, items: Record<string, Item> = {}): Sitting => ({
  id: crypto.randomUUID(), which, items, start: now, ms: 0, cards: Object.fromEntries(cards.map((c) => [c.id, c])), row: cards.map((c) => c.id),
  twice: [], steps: [], shown: false, tried: [],
});
export const cardNow = (s: Sitting): Card | undefined => s.cards[s.row[0]];

const NEXT = { shown: false, tried: [] as string[] };
const without = (list: string[], id: string) => list.filter((x) => x !== id);
/** After an answer. `after` is the card as it was saved. */
export function answered(s: Sitting, grade: Grade, r: { before: Card; after: Card }, ms: number): Sitting {
  const id = s.row[0], moved = grade === "again" && !s.twice.includes(id), rest = s.row.slice(1);
  return {
    ...s, ...NEXT, ms: s.ms + ms, cards: { ...s.cards, [id]: r.after }, row: moved ? [...rest, id] : rest, twice: moved ? [...s.twice, id] : s.twice,
    steps: [...s.steps, { did: "grade", id, grade, moved, before: r.before }],
  };
}
const without1st = (did: "skip" | "remove") => (s: Sitting): Sitting =>
  ({ ...s, ...NEXT, row: s.row.slice(1), steps: [...s.steps, { did, id: s.row[0], moved: false, before: s.cards[s.row[0]] }] });
/** Later today: it leaves this sitting and stays due, so it is there again the next time. */
export const putOff = without1st("skip");
/** The card was removed. */
export const takenOut = without1st("remove");
/** The card on the screen was removed somewhere else in the meantime: nothing to undo here. */
export const vanished = (s: Sitting): Sitting => ({ ...s, ...NEXT, row: s.row.slice(1) });
/** The card changed (its words, not its answers): also in what an Undo would bring back. */
export function changed(s: Sitting, c: Card): Sitting {
  const words = { kind: c.kind, front: c.front, back: c.back, context: c.context };
  return { ...s, tried: [], cards: { ...s.cards, [c.id]: c }, steps: s.steps.map((x) => (x.id === c.id ? { ...x, before: { ...x.before, ...words } } : x)) };
}
/** Takes back the last thing done. The card stands there again, with its answer hidden. */
export function undone(s: Sitting): { sitting: Sitting; step: Step } | null {
  const step = s.steps.at(-1);
  if (!step) return null;
  const { id } = step;
  return {
    step,
    sitting: { ...s, ...NEXT, cards: { ...s.cards, [id]: step.before }, row: [id, ...without(s.row, id)], twice: step.moved ? without(s.twice, id) : s.twice, steps: s.steps.slice(0, -1) },
  };
}

export interface Tally { asked: number; right: number; /** Which card this is, of how many. */ at: number; of: number }
/** How it went so far. What counts is the first answer to each card. */
export function tally(s: Sitting): Tally {
  const first = new Map<string, Grade>();
  for (const x of s.steps) if (x.did === "grade" && !first.has(x.id)) first.set(x.id, x.grade!);
  const asked = first.size, fresh = s.row.filter((id) => !first.has(id)).length;
  return { asked, right: [...first.values()].filter((g) => g !== "again").length, at: asked + 1, of: asked + fresh };
}

/** The sitting as it is recorded among the reading sessions. */
export function sessionOf(s: Sitting, now: number): Partial<Session> & { id: string } {
  const { asked, right } = tally(s), from = new Set(Object.values(s.cards).map((c) => c.docId));
  return { id: s.id, kind: "recall", docId: from.size === 1 ? [...from][0] : "", start: s.start, end: now, ms: s.ms, asked, right };
}

// ── Leaving and coming back ──
const KEY = "reader:practice-sitting";
let kept: Sitting | null = null; // for when the browser gives no storage
export function keepSitting(s: Sitting | null) {
  kept = s?.row.length ? s : null;
  try { if (kept) sessionStorage.setItem(KEY, JSON.stringify(kept)); else sessionStorage.removeItem(KEY); } catch { /* blocked or full: `kept` still has it */ }
}
/** The sitting that was left today, with its cards as they are now: without those removed or answered elsewhere in the meantime. */
export function keptSitting(cards: readonly Card[], which: Which, now: number): Sitting | null {
  let s = kept;
  try { s ??= JSON.parse(sessionStorage.getItem(KEY) || "null") as Sitting | null; } catch { /* nothing to go on with */ }
  if (!s?.row?.length || ![s.steps, s.twice, s.tried].every(Array.isArray) || !s.which || !s.cards || !s.items) return null;
  if (dayKey(s.start) !== dayKey(now) || ((which.docId || which.only || which.ids) && !sameOnes(which, s.which))) return null;
  const live = new Map(cards.map((c) => [c.id, c])), was = s.cards;
  const row = s.row.filter((id) => { const c = live.get(id); return c && !c.suspended && (c.last === was[id].last || isDue(c, now)); });
  if (!row.length) return null;
  const same = row[0] === s.row[0];
  return { ...s, row, cards: { ...was, ...Object.fromEntries(row.map((id) => [id, live.get(id)!])) }, ...(same ? {} : NEXT) };
}
