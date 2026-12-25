// What the sittings say: minutes a day, the person's own reading speed, how steady the habit is and when a book will be
// finished. Pure functions over listSessions(). A missed day only dents the habit score; it never sets it back to
// nothing, because one bad week is not a reason to stop.
import { dayKey, dayStart, daysLater } from "./recall";
import type { Session } from "./types";

export interface Day { day: string; ms: number; words: number; read: number; listen: number; recall: number }
const none = (day: string): Day => ({ day, ms: 0, words: 0, read: 0, listen: 0, recall: 0 });

/** Time and words for each day that has any, by dayKey. A sitting counts for the day it began. */
export function byDay(sessions: readonly Session[]): Map<string, Day> {
  const out = new Map<string, Day>();
  for (const s of sessions) {
    if (s.deleted) continue;
    const k = dayKey(s.start), d = out.get(k) ?? none(k);
    d.ms += s.ms; d.words += s.words; d[s.kind] += s.ms;
    out.set(k, d);
  }
  return out;
}
/** The last `n` days, oldest first, with empty ones for days without reading. */
export function lastDays(sessions: readonly Session[], n: number, now: number): Day[] {
  const all = byDay(sessions);
  return Array.from({ length: n }, (_, i) => { const k = dayKey(daysLater(now, i - n + 1) + 1); return all.get(k) ?? none(k); });
}
export const minutes = (ms: number) => (ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0);
export const msToday = (sessions: readonly Session[], now: number) => byDay(sessions).get(dayKey(now))?.ms ?? 0;
export const minutesToday = (sessions: readonly Session[], now: number) => minutes(msToday(sessions, now));

/** At least this much reading before the speed says anything. */
const PACE_MS = 8 * 60_000;
/** The person's own silent reading speed in words a minute, from the last month (0 = not enough reading yet). Newer sittings weigh more. */
export function ownPace(sessions: readonly Session[], now: number): number {
  let time = 0, words = 0, real = 0;
  for (const s of sessions) {
    const age = (now - s.start) / 86_400_000;
    if (s.deleted || s.kind !== "read" || age > 30 || s.ms < 20_000 || s.words < 20) continue;
    const wpm = s.words / (s.ms / 60_000), weight = 0.5 ** (Math.max(0, age) / 10);
    if (wpm < 40 || wpm > 900) continue; // not reading: left open, or skipped through
    time += s.ms * weight; words += s.words * weight; real += s.ms;
  }
  return real >= PACE_MS ? Math.round(words / (time / 60_000)) : 0;
}

export interface Habit {
  /** Days in a row with reading, up to today (or yesterday, when today is still to come). */
  streak: number;
  /** Days with reading among the last seven. */
  week: number;
  /** 0–100: how steady reading has been. It grows with each day read and slips slowly on days off. */
  score: number;
}
/** Anything over a minute makes a day count: starting is the hard part. */
const COUNTS = 60_000;
export function habit(sessions: readonly Session[], now: number): Habit {
  const days = byDay(sessions), read = (offset: number) => (days.get(dayKey(daysLater(now, offset) + 1))?.ms ?? 0) >= COUNTS;
  let streak = read(0) ? 1 : 0;
  for (let i = -1; i > -3650 && read(i); i--) streak++;
  let score = 0;
  // Half of what a day adds is forgotten after about ten days off.
  for (let i = -60; i <= 0; i++) { if (i === 0 && !read(0)) break; score = score * 0.93 + (read(i) ? 0.07 : 0); }
  return { streak, week: Array.from({ length: 7 }, (_, i) => read(-i)).filter(Boolean).length, score: Math.round(score * 100) };
}

/** When something with this many words left will be finished, going by the last two weeks. Null when there is too little to go by, or it is years away. */
export function finishDate(wordsLeft: number, sessions: readonly Session[], now: number, pace = 0): Date | null {
  if (wordsLeft <= 0) return null;
  const days = lastDays(sessions, 14, now), used = days.filter((d) => d.read + d.listen >= COUNTS);
  if (used.length < 2) return null;
  const first = days.findIndex((d) => d.read + d.listen >= COUNTS), span = days.length - first;
  const words = used.reduce((t, d) => t + d.words, 0) || (pace ? (used.reduce((t, d) => t + d.read + d.listen, 0) / 60_000) * pace : 0);
  if (!words) return null;
  const need = Math.ceil(wordsLeft / (words / span));
  return need > 730 ? null : new Date(dayStart(daysLater(now, need) + 1));
}
