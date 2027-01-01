// Actions and habits taken from reading: what is for today, whether a reminder's time has come, and what ticking
// changes. Pure functions; study.ts saves. The day starts at 4 in the morning, as everywhere (recall.ts).
import { dayKey, dayStart, daysLater } from "./recall";
import { fold } from "./search";
import { LOG_MAX } from "./studyRows";
import type { Task } from "./types";

const DAY_MS = 86_400_000, NOON_MS = DAY_MS / 2;
/** A chosen day is a day, not a moment: it is written as noon UTC of its date, which reads as that date in every time
 *  zone. (An older row that happens to say noon UTC was written at 4 in the morning of the same date, so it reads as before.) */
export function dayMark(at: number): number {
  if (!at) return 0;
  const d = new Date(dayStart(at));
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12);
}

/** The start of the day a date stands for. A date without a time (midnight) means that day, not the evening before it. */
export function dayOf(date: number): number {
  const d = new Date(date);
  if (date % DAY_MS === NOON_MS) return dayStart(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).getTime());
  return d.getHours() || d.getMinutes() ? dayStart(date) : dayStart(d.setHours(12));
}
const weekday = (at: number) => new Date(at).getDay();

/** Is it ticked off? A habit is ticked for the day it was ticked on, and open again the next. */
export const isTicked = (t: Task, now: number): boolean => (t.repeat ? t.log.some((at) => dayKey(at) === dayKey(now)) : t.done);

/** What ticking it off (or taking the tick away) changes. */
export function tick(t: Task, on: boolean, now: number): Partial<Task> {
  if (!t.repeat) return { done: on, doneAt: on ? now : 0 };
  const before = t.log.filter((at) => dayKey(at) !== dayKey(now));
  return { log: on ? [...before, now].slice(-LOG_MAX) : before };
}

/** Is it for today, ticked or not? A single action from its date on; a habit on its days: all of them, Monday to Friday, or one a week. */
export function isForToday(t: Task, now: number): boolean {
  const today = dayStart(now);
  if (t.due && dayOf(t.due) > today) return false;
  if (!t.repeat) return t.due > 0;
  // A habit that rests, or has ended, asks for nothing.
  return !t.done && !t.paused && onDays(t, today);
}

/** Is this one of the days a habit comes back on? (Nothing is said about when it began.) */
export function onDays(t: Pick<Task, "repeat" | "due" | "created">, day: number): boolean {
  if (t.repeat === "weekdays") return weekday(day) % 6 !== 0;
  if (t.repeat === "weekly") return weekday(day) === weekday(t.due ? dayOf(t.due) : dayStart(t.created));
  return true;
}

/** The day a habit began: the day chosen, else the day it was made. */
export const startDay = (t: Pick<Task, "due" | "created">): number => (t.due ? dayOf(t.due) : dayStart(t.created));

/** Something for weekdays doesn't begin on a Saturday. */
export function firstDay(due: number, repeat: Task["repeat"]): number {
  const day = new Date(due).getDay();
  return due && repeat === "weekdays" && (day === 0 || day === 6) ? daysLater(due, day === 6 ? 2 : 1) : due;
}

/** A time of day ("18:30") in the reading day that `now` falls in. Times before 4 in the morning belong to its night. */
export function timeToday(time: string, now: number): number {
  const [h, m] = time.split(":").map(Number), start = dayStart(now), d = new Date(start);
  // The date first, then the hour: in the night the clocks go forward, 2:30 exists on one date and not on the other.
  if (h < 4) d.setDate(d.getDate() + 1);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** Has its reminder's time come? For what is for today, and for a single action without a date. */
export const isReminded = (t: Task, now: number): boolean =>
  !!t.remind && (isForToday(t, now) || (!t.repeat && !t.due)) && now >= timeToday(t.remind, now);

// ── Habits ──

/** Ticked on the reading day that `day` falls in. */
export const tickedOn = (t: Pick<Task, "log">, day: number): boolean => t.log.some((at) => dayKey(at) === dayKey(day));

/** Ticking (or not) a habit for a day other than today, at that day's noon. */
export function tickDay(t: Task, day: number, on: boolean): Partial<Task> {
  const rest = t.log.filter((at) => dayKey(at) !== dayKey(day));
  return { log: (on ? [...rest, dayStart(day) + 8 * 3_600_000].sort((a, b) => a - b) : rest).slice(-LOG_MAX) };
}

/** The first day of the week of a weekly habit that `at` falls in: its week runs from its weekday to the next. */
function itsWeek(t: Pick<Task, "due" | "created">, at: number): number {
  return daysLater(at, -((weekday(dayStart(at)) - weekday(startDay(t)) + 7) % 7));
}
const tickedThatWeek = (t: Task, at: number) => t.log.some((x) => itsWeek(t, x) === itsWeek(t, at));

/** A weekly habit can be ticked on any day of its week, also after its own weekday. */
export const canTickLate = (t: Task, now: number): boolean =>
  t.repeat === "weekly" && !t.done && !t.paused && dayStart(now) >= startDay(t) && !isForToday(t, now) && !tickedThatWeek(t, now);

/** The times a habit counts as done: once a day, once a week for a weekly one, however often two devices ticked it. */
export function ticks(t: Task): number[] {
  const by = new Map<number, number>();
  for (const at of t.log) {
    const k = t.repeat === "weekly" ? itsWeek(t, at) : dayStart(at);
    if (!by.has(k)) by.set(k, at);
  }
  return [...by.values()];
}

/** Changing how often something is done: `done` and `doneAt` mean different things for an action and for a habit. */
export function changeRepeat(t: Task, repeat: Task["repeat"], now: number): Partial<Task> {
  if (!t.repeat && repeat && t.done) return { done: false, doneAt: 0, log: t.doneAt ? [...t.log, t.doneAt].slice(-LOG_MAX) : t.log };
  if (t.repeat && !repeat && t.done) return { doneAt: t.doneAt || t.log.at(-1) || now };
  return {};
}

/** Yesterday can still be ticked in the morning, until noon: for who did it and only now says so. */
export function canTickYesterday(t: Task, now: number): boolean {
  const hour = new Date(now).getHours(), yesterday = daysLater(now, -1);
  return !!t.repeat && !t.done && !t.paused && hour >= 4 && hour < 12 && yesterday >= startDay(t) && onDays(t, yesterday) && !(t.repeat === "weekly" ? tickedThatWeek(t, yesterday) : tickedOn(t, yesterday));
}

/** One dot of a habit's row. `off`: a day it wasn't for, which is not a day missed. */
export interface Dot { day: number; ticked: boolean; off: boolean }
/** The last seven days, today last. For something weekly: its last four weeks, this one last. */
export function lastDots(t: Task, now: number): Dot[] {
  const start = startDay(t);
  if (t.repeat === "weekly") {
    return [3, 2, 1, 0].map((back) => {
      const day = daysLater(itsWeek(t, now), -7 * back), ticked = tickedThatWeek(t, day);
      return { day, ticked, off: !ticked && day < start };
    });
  }
  return [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const day = daysLater(now, -back), ticked = tickedOn(t, day);
    return { day, ticked, off: !ticked && (day < start || !onDays(t, day)) };
  });
}

/** "4 of the last 7 days". Only what was done is counted; nothing is said about what wasn't. */
export function doneLately(t: Task, now: number): string {
  // A habit for weekdays is counted out of its own days, so that it can be whole.
  const dots = lastDots(t, now).filter((d) => t.repeat !== "weekdays" || onDays(t, d.day)), n = dots.filter((d) => d.ticked).length;
  return `${n} of the last ${dots.length} ${t.repeat === "weekly" ? "weeks" : t.repeat === "weekdays" ? "weekdays" : "days"}`;
}

// ── Done, and in what order ──

/** How often something was done since a moment: finished actions, and the ticks of habits. */
export function doneSince(tasks: readonly Task[], from: number): number {
  return tasks.reduce((n, t) => n + (t.repeat ? ticks(t).filter((at) => dayStart(at) >= from).length : t.done && dayStart(t.doneAt) >= from ? 1 : 0), 0);
}
/** The Monday the week began on, and the first of the month, as reading days. */
export const weekStart = (now: number): number => daysLater(now, -((weekday(dayStart(now)) + 6) % 7));
export const monthStart = (now: number): number => daysLater(now, 1 - new Date(dayStart(now)).getDate());

/** By date (no date last), then the one that has waited longest. */
export const byDate = (a: Task, b: Task): number => (a.due ? dayOf(a.due) : Infinity) - (b.due ? dayOf(b.due) : Infinity) || a.created - b.created;

/** The parts of the Actions screen. A habit stands under Habits, and on its days under Today as well. */
export type Shelf = "today" | "habits" | "later" | "someday" | "done";
export function shelvesOf(t: Task, now: number): Shelf[] {
  if (t.repeat) return t.done ? ["done"] : isForToday(t, now) || isTicked(t, now) ? ["today", "habits"] : ["habits"];
  if (t.done) return dayStart(t.doneAt) >= dayStart(now) ? ["today"] : ["done"];
  if (isForToday(t, now) || isReminded(t, now)) return ["today"];
  return [t.due ? "later" : "someday"];
}

// ── Words ──

/** Advice as it stands in books is often too big to start on. */
const VAGUE = /^(?:(?:try to|i will|i’ll|i'll)\s+)?(?:be|become|stay|get|improve|work on|focus on|think about|pay attention|do better|live|feel)\b|\b(?:more|better|less)\s+(?:productive|healthy|healthier|organised|organized|focused|mindful|disciplined|positive|happy|happier|confident)\b/i;
const VAGUE_HINDI = /बेहतर बन|ध्यान दें|खुश रहें|स्वस्थ रहें|सकारात्मक/;
/** Too general to know where to begin ("Be more productive")? Nothing with a time or a number in it is. */
export const isVague = (text: string): boolean =>
  !!text.trim() && !/\d|\b(?:minutes?|morning|evening|night|today|tomorrow|before|after|when|once)\b/i.test(text) && (VAGUE.test(text.trim()) || VAGUE_HINDI.test(text));
export const VAGUE_HINT = "What would you do first, and when?";

/** Words an action in English usually opens with. Any other first word may be a name, and keeps its capital. */
const OPENING = /^(?:add|always|ask|avoid|be|begin|book|break|breathe|bring|build|buy|call|check|choose|close|consider|count|create|cut|decide|do|don[’']t|draw|drink|eat|email|exercise|explain|find|finish|focus|get|give|go|keep|learn|leave|let|limit|list|listen|make|mark|meditate|move|never|note|notice|open|order|pause|pay|phone|pick|plan|plant|practise|practice|put|read|remember|remove|repeat|replace|rest|review|ring|save|say|schedule|send|set|share|sit|spend|stand|start|stop|switch|take|teach|tell|test|text|thank|the|a|an|my|some|tidy|track|treat|try|turn|use|visit|wait|walk|wash|water|work|write)\s(?!(?:is|was|are|should|must|will|has)\b)/i;

/** An "if-then" plan in the action's own words: "After breakfast, walk round the block". */
export function withCue(text: string, cue: string): string {
  const what = text.trim().replace(/\s+/g, " "), when = cue.trim().replace(/\s+/g, " ").replace(/[\s,;:.।]+$/, "");
  if (!when || !what) return what;
  if (fold(what).startsWith(fold(when))) return what;
  // A name or "I" keeps its capital; an ordinary first word doesn't need one any more. When in doubt, it keeps it.
  const rest = OPENING.test(what) && /^\p{Lu}\p{Ll}*\s/u.test(what) ? what[0].toLowerCase() + what.slice(1) : what;
  return `${when[0].toUpperCase()}${when.slice(1)}, ${rest}`;
}
