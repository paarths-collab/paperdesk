// What the Insights screen shows, worked out from what was saved. Pure functions: nothing here is made up, and a
// thing that can't be known from the rows is left out.
import { byDay, finishDate, ownPace, type Day } from "../../lib/habit";
import { followed, questionsAlone, sittings, type Sitting } from "../../lib/learn";
import { cardStage, dayKey, dayStart, daysLater } from "../../lib/recall";
import { ticks } from "../../lib/tasks";
import type { Card, Doc, Highlight, Note, Session, Task } from "../../lib/types";
import { underWay } from "../home/logic";
import { todays } from "../practice/sitting";

/** Only what began in the last `days`: a day's key takes making a date, which adds up over years of sittings. */
export const since = (sessions: readonly Session[], now: number, days: number) => sessions.filter((s) => s.start >= now - days * 86_400_000);
/** A day counts from one minute on (as on Home). */
const COUNTS = 60_000;
const MONTH = 30 * 86_400_000;
/** How far back "do you follow" looks. */
export const WEEKS = 8;

/** The date of a day key, at noon so that no clock change can move it. */
export const dateOf = (key: string): Date => new Date(`${key}T12:00`);
const keyAfter = (now: number, days: number) => dayKey(daysLater(now, days) + 1);
/** The reading day of a key, from 4 in the morning to 4 the next. */
export const spanOf = (key: string): [number, number] => {
  const noon = dateOf(key).getTime();
  return [dayStart(noon), daysLater(noon, 1)];
};
/** "2026-12-25", when it is a real day. */
export const validDay = (key: string): boolean => /^\d{4}-\d\d-\d\d$/.test(key) && !Number.isNaN(dateOf(key).getTime()) && dayKey(dateOf(key).getTime()) === key;
export const nextDay = (key: string, by: number): string => keyAfter(dateOf(key).getTime(), by);

export interface Week { days: Day[]; ms: number; read: number; listen: number; active: number }
const emptyDay = (day: string): Day => ({ day, ms: 0, words: 0, read: 0, listen: 0, recall: 0 });
/** The last seven days, today last. Time practising cards is not reading, so it is left out of the bars. */
export function week(sessions: readonly Session[], now: number): Week {
  const all = byDay(since(sessions, now, 9).filter((s) => s.kind !== "recall"));
  // A day too short to count is nothing everywhere: in the sentence, the picture and the table.
  const days = Array.from({ length: 7 }, (_, i) => { const k = keyAfter(now, i - 6), d = all.get(k); return d && d.ms >= COUNTS ? d : emptyDay(k); });
  return {
    days, ms: days.reduce((t, d) => t + d.ms, 0), read: days.reduce((t, d) => t + d.read, 0), listen: days.reduce((t, d) => t + d.listen, 0),
    active: days.filter((d) => d.ms).length,
  };
}

export interface Span { from: string; answered: number; followed: number }
export interface Following {
  /** The last eight weeks, this one last; each begins six days before its end. */
  weeks: Span[];
  answered: number;
  followed: number;
  asked: number;
  right: number;
}
export function following(list: readonly Sitting[], now: number, alone: readonly Session[] = []): Following {
  const starts = Array.from({ length: WEEKS }, (_, i) => daysLater(now, -7 * (WEEKS - i) + 1));
  const weeks = starts.map((from) => ({ from: dayKey(from + 1), answered: 0, followed: 0 }));
  let answered = 0, good = 0, asked = 0, right = 0;
  for (const s of alone) if (s.start >= starts[0]) { asked += s.asked; right += s.right; }
  for (const v of list) {
    const i = starts.findLastIndex((from) => v.start >= from);
    if (i < 0) continue;
    asked += v.asked; right += v.right;
    if (!v.understood) continue;
    answered++; weeks[i].answered++;
    if (followed(v.understood)) { good++; weeks[i].followed++; }
  }
  return { weeks, answered, followed: good, asked, right };
}

export interface Stays {
  total: number;
  firm: number;
  learning: number;
  fresh: number;
  /** Answered right for the first time in the last month. */
  learned: number;
  answers: number;
  remembered: number;
}
export function stays(cards: readonly Card[], now: number, past: readonly Card[] = cards): Stays {
  const since = now - MONTH, out: Stays = { total: 0, firm: 0, learning: 0, fresh: 0, learned: 0, answers: 0, remembered: 0 };
  for (const c of cards) {
    if (c.deleted) continue;
    out.total++;
    out[({ new: "fresh", learning: "learning", remembered: "firm" } as const)[cardStage(c)]]++;
    // Only when the whole history is still there can the first right answer be told.
    const first = c.reviews <= c.history.length ? c.history.find((h) => h.grade !== "again") : undefined;
    if (first && first.at >= since) out.learned++;
  }
  for (const c of past) if (!c.deleted) for (const h of c.history) if (h.at >= since) { out.answers++; if (h.grade !== "again") out.remembered++; }
  return out;
}

/** Known once, missed again in the last month, and not settled since. */
const isFading = (c: Card, now: number) => !c.deleted && !c.suspended && c.lapses > 0 && c.step <= 1 && c.history.some((h) => h.grade === "again" && h.at >= now - MONTH);

/** How long until one of an item's fading ideas is asked again: 0 when Practice has one for it now. */
export function daysToWait(cards: readonly Card[], docId: string, perDay: number, now: number): number {
  const slipping = cards.filter((c) => c.docId === docId && isFading(c, now));
  if (todays(cards, perDay, now, docId ? { docId } : {}).cards.some((c) => slipping.includes(c))) return 0;
  const soonest = Math.min(...slipping.map((c) => c.due));
  // Due today but not asked: today's share is done, so it is tomorrow.
  return Math.max(1, Math.round((dayStart(soonest) - dayStart(now)) / 86_400_000));
}

export interface Fading { docId: string; count: number }
/** How many ideas are fading, item by item. The most first. */
export function fading(cards: readonly Card[], now: number): Fading[] {
  const by = new Map<string, number>();
  for (const c of cards) {
    if (isFading(c, now)) by.set(c.docId, (by.get(c.docId) ?? 0) + 1);
  }
  return [...by].map(([docId, count]) => ({ docId, count })).sort((a, b) => b.count - a.count || a.docId.localeCompare(b.docId));
}

export interface Came { done: number; habits: number; highlights: number; notes: number }
/** Over the last month. A habit counts once a day it was ticked, once a week for a weekly one. */
export function came(tasks: readonly Task[], highlights: readonly Highlight[], notes: readonly Note[], now: number): Came {
  const since = now - MONTH;
  return {
    done: tasks.filter((t) => !t.deleted && !t.repeat && t.done && t.doneAt >= since).length,
    habits: tasks.filter((t) => !t.deleted && t.repeat).reduce((n, t) => n + ticks(t).filter((at) => at >= since).length, 0),
    highlights: highlights.filter((h) => !h.deleted && h.created >= since).length,
    notes: notes.filter((n) => !n.deleted && n.created >= since).length,
  };
}

export interface Finishing { id: string; title: string; date: Date }
/** What is under way and when it would be finished at the pace it is read, the soonest first. */
export function finishing(docs: readonly Doc[], sessions: readonly Session[], now: number): Finishing[] {
  const by = new Map<string, Session[]>();
  for (const s of sessions) { const of = by.get(s.docId); if (of) of.push(s); else by.set(s.docId, [s]); }
  const pace = ownPace(sessions, now);
  return underWay(docs).flatMap((d) => {
    const date = d.words ? finishDate(d.words * (1 - Math.min(1, d.progress)), since(by.get(d.id) ?? [], now, 16), now, pace) : null;
    return date ? [{ id: d.id, title: d.title, date }] : [];
  }).sort((a, b) => a.date.getTime() - b.date.getTime());
}

export interface Cell { day: string; minutes: number; level: 0 | 1 | 2 | 3 | 4; future: boolean }
export const LEVELS = [1, 10, 25, 45] as const;
/** A column for each of the last `n` weeks, Monday first; this week is the last. */
export function calendar(days: ReadonlyMap<string, Day>, n: number, now: number): Cell[][] {
  const today = dateOf(dayKey(now)), monday = -((today.getDay() + 6) % 7), first = monday - 7 * (n - 1);
  return Array.from({ length: n }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const offset = first + 7 * w + d, day = keyAfter(now, offset), ms = days.get(day)?.ms ?? 0;
    const minutes = ms >= COUNTS ? Math.round(ms / 60_000) : 0;
    return { day, minutes, level: LEVELS.filter((l) => minutes >= l).length as Cell["level"], future: offset > 0 };
  }));
}
/** Days with reading in the calendar year so far. */
export const daysThisYear = (days: ReadonlyMap<string, Day>, now: number): number => {
  const year = dayKey(now).slice(0, 4);
  return [...days.values()].filter((d) => d.day.startsWith(year) && d.ms >= COUNTS).length;
};

// ── One day ──
/** `past`: every card, those of items in Trash too, for what was answered then (`cards` when not given). */
export interface Everything { sessions: Session[]; cards: Card[]; past?: Card[]; tasks: Task[]; highlights: Highlight[]; notes: Note[] }
export interface DayOf {
  sittings: Sitting[];
  ms: number;
  words: number;
  highlights: Highlight[];
  notes: Note[];
  made: Card[];
  answers: number;
  remembered: number;
  done: Task[];
  /** Questions answered without reading beside them; those of a sitting are with it. */
  asked: number;
  right: number;
}
/** The id of the note about a day: the same on every device. */
export const dayNoteId = (key: string) => `day:${key}`;
export function dayOf(data: Everything, key: string): DayOf {
  const [from, to] = spanOf(key), on = (at: number) => at >= from && at < to;
  const rows = data.sessions.filter((s) => on(s.start)), list = sittings(rows), alone = questionsAlone(rows);
  const past = data.past ?? data.cards;
  return {
    asked: alone.reduce((n, s) => n + s.asked, 0), right: alone.reduce((n, s) => n + s.right, 0),
    sittings: list, ms: list.reduce((t, v) => t + v.ms, 0), words: list.reduce((t, v) => t + v.words, 0),
    highlights: data.highlights.filter((h) => !h.deleted && on(h.created)).sort((a, b) => a.created - b.created),
    notes: data.notes.filter((n) => !n.deleted && n.id !== dayNoteId(key) && on(n.created)),
    made: data.cards.filter((c) => !c.deleted && on(c.created)),
    answers: past.reduce((n, c) => n + c.history.filter((h) => on(h.at)).length, 0),
    remembered: past.reduce((n, c) => n + c.history.filter((h) => on(h.at) && h.grade !== "again").length, 0),
    done: data.tasks.filter((t) => !t.deleted && (t.repeat ? t.log.some(on) : t.done && on(t.doneAt))),
  };
}
export const emptyOf = (d: DayOf) => !d.sittings.length && !d.highlights.length && !d.notes.length && !d.made.length && !d.answers && !d.done.length && !d.asked;

// ── A file of the days ──
const COLUMNS = ["date", "minutes reading", "minutes listening", "words", "sittings", "sittings followed", "sittings answered", "questions asked", "questions right", "flashcards answered", "flashcards remembered", "highlights", "flashcards made", "notes", "actions done"];
/** One line for each day that has anything, oldest first. */
export function daysCsv(data: Everything): string {
  const days = new Map<string, number[]>();
  const row = (at: number) => { const k = dayKey(at); let r = days.get(k); if (!r) days.set(k, (r = new Array<number>(COLUMNS.length - 1).fill(0))); return r; };
  const note = (at: number, column: number, by = 1) => { if (at > 0) row(at)[column] += by; };
  for (const v of sittings(data.sessions)) {
    note(v.start, 0, v.read); note(v.start, 1, v.listen); note(v.start, 2, v.words); note(v.start, 3);
    if (v.understood) { note(v.start, 5); if (followed(v.understood)) note(v.start, 4); }
    note(v.start, 6, v.asked); note(v.start, 7, v.right);
  }
  for (const s of questionsAlone(data.sessions)) { note(s.start, 6, s.asked); note(s.start, 7, s.right); }
  for (const c of data.past ?? data.cards) if (!c.deleted) for (const h of c.history) { note(h.at, 8); if (h.grade !== "again") note(h.at, 9); }
  for (const c of data.cards) if (!c.deleted) note(c.created, 11);
  for (const h of data.highlights) if (!h.deleted) note(h.created, 10);
  for (const n of data.notes) if (!n.deleted) note(n.created, 12);
  for (const t of data.tasks) if (!t.deleted) for (const at of t.repeat ? ticks(t) : t.done ? [t.doneAt] : []) note(at, 13);
  const lines = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, r]) => [day, ...r.map((n, i) => (i < 2 ? Math.round(n / 60_000) : n))].join(","));
  return [COLUMNS.join(","), ...lines].join("\r\n") + "\r\n";
}

export const titleMap = (docs: readonly { id: string; title: string }[]) => new Map(docs.map((d) => [d.id, d.title]));
