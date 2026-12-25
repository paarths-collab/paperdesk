// Actions and habits taken from reading: what is for today, whether a reminder's time has come, and what ticking
// changes. Pure functions; study.ts saves. The day starts at 4 in the morning, as everywhere (recall.ts).
import { dayKey, dayStart } from "./recall";
import { LOG_MAX } from "./studyRows";
import type { Task } from "./types";

/** The start of the day a date stands for. A date without a time (midnight) means that day, not the evening before it. */
export function dayOf(date: number): number {
  const d = new Date(date);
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
  if (t.repeat === "weekdays") return weekday(today) % 6 !== 0;
  if (t.repeat === "weekly") return weekday(today) === weekday(t.due ? dayOf(t.due) : dayStart(t.created));
  return true;
}

/** A time of day ("18:30") in the reading day that `now` falls in. Times before 4 in the morning belong to its night. */
export function timeToday(time: string, now: number): number {
  const [h, m] = time.split(":").map(Number), start = dayStart(now), d = new Date(start);
  d.setHours(h, m, 0, 0);
  if (d.getTime() < start) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Has its reminder's time come? For what is for today, and for a single action without a date. */
export const isReminded = (t: Task, now: number): boolean =>
  !!t.remind && (isForToday(t, now) || (!t.repeat && !t.due)) && now >= timeToday(t.remind, now);
