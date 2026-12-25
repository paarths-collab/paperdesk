// What Home's "today" block shows, worked out from the library, the sittings, the flashcards and the actions.
// Pure functions, so the thinking can be tested without a screen.
import { lastDays, minutesToday } from "../../lib/habit";
import type { MoodId } from "../../lib/presets";
import { WPM } from "../../lib/reading";
import { dayStart, daysLater, isDue } from "../../lib/recall";
import { dayOf, isForToday, isReminded } from "../../lib/tasks";
import type { Card, Doc, Session, Task } from "../../lib/types";
import { statusOf } from "../library-logic";
import { hrefFor } from "../router";

/** This many words read is a start, even when it is hardly a hundredth of a long book. */
const STARTED = 200;
const begun = (d: Doc) => statusOf(d) === "reading" || (statusOf(d) === "unread" && d.progress * d.words >= STARTED);

/** Begun and not finished, the one opened last first. */
export const underWay = (docs: readonly Doc[]): Doc[] => docs.filter(begun).sort((a, b) => b.openedAt - a.openedAt);
/** The unread item that was added last. */
export const newestUnread = (docs: readonly Doc[]): Doc | undefined =>
  docs.reduce<Doc | undefined>((best, d) => (statusOf(d) === "unread" && !begun(d) && (!best || d.addedAt > best.addedAt) ? d : best), undefined);

const wordsToGo = (d: Pick<Doc, "words" | "progress">): number => d.words * (1 - Math.min(1, d.progress));
/** Minutes to the end at the person's own pace (0 = not known yet: an ordinary one). */
export const minutesToGo = (d: Pick<Doc, "words" | "progress">, pace: number): number => Math.max(1, Math.round(wordsToGo(d) / (pace || WPM)));

/** "1 minute", "12 minutes", "about 2½ hours". */
export function howLong(min: number): string {
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"}`;
  const halves = min < 600 ? Math.round(min / 30) : Math.round(min / 60) * 2;
  return `about ${Math.floor(halves / 2)}${halves % 2 ? "½" : ""} hour${halves === 2 ? "" : "s"}`;
}

/** "12 minutes", or nothing when an item's length isn't known. */
export const timeLeft = (d: Pick<Doc, "words" | "progress">, pace: number): string => (d.words ? howLong(minutesToGo(d, pace)) : "");

/** Items with this many minutes left, or fewer, can be finished in an evening. */
const TONIGHT = 15;
/** What can be finished tonight: things already begun first, then the shortest. */
export const forTonight = (docs: readonly Doc[], pace: number): { d: Doc; min: number }[] =>
  docs.filter((d) => d.words > 0 && statusOf(d) !== "finished").map((d) => ({ d, min: minutesToGo(d, pace) })).filter((x) => x.min <= TONIGHT)
    .sort((a, b) => Number(begun(b.d)) - Number(begun(a.d)) || wordsToGo(a.d) - wordsToGo(b.d));

/** Where a mood leads: the item, read that way. Revising with nothing under way goes to the flashcards that are due. */
export const moodHref = (mood: MoodId, item: Pick<Doc, "id">, isBegun: boolean, cards: number): string =>
  mood === "revising" && !isBegun && cards > 0 ? hrefFor.practice() : hrefFor.read(item.id, { preset: mood });

/**
 * How many of its small lines each part of the block may show when there is room for `lines`: by turns, so that
 * nothing is left out altogether. The flashcards take one; an action goes first, as it may be for today.
 */
export function shareLines(lines: number, has: { others: number; actions: number; cards: number }): { others: number; actions: number } {
  const out = { others: 0, actions: 0 };
  let room = lines - Math.min(1, has.cards);
  for (const turn of ["actions", "others", "actions", "others", "actions"] as const) {
    if (room > 0 && out[turn] < has[turn]) { out[turn]++; room--; }
  }
  return out;
}

/** Flashcards still to ask today: what is due, up to the number a day the person chose, less what they answered today. */
export function cardsForToday(cards: readonly Card[], perDay: number, now: number): number {
  const today = dayStart(now), answered = cards.filter((c) => c.last >= today).length;
  return Math.max(0, Math.min(cards.filter((c) => isDue(c, now)).length, perDay - answered));
}
/** About 25 seconds a card. */
export const cardMinutes = (n: number): number => Math.max(1, Math.round((n * 25) / 60));

export interface GoalToday {
  minutes: number;
  goal: number;
  /** The last seven days, today last: its letter, and whether there was any reading. */
  days: { day: string; letter: string; read: boolean }[];
  /** How many of them had some. */
  week: number;
}
/** A day counts from one minute on: starting is the hard part (the same in habit.ts). */
const COUNTS = 60_000;
/** Today against the goal, and the week. Null without a goal, or when there is no reading to speak of yet. */
export function goalToday(sessions: readonly Session[], goal: number, now: number): GoalToday | null {
  if (goal <= 0 || !sessions.length) return null;
  const days = lastDays(sessions, 7, now).map((d) => ({
    day: d.day, read: d.ms >= COUNTS, letter: new Date(d.day + "T12:00").toLocaleDateString(undefined, { weekday: "narrow" }),
  }));
  return { minutes: minutesToday(sessions, now), goal, days, week: days.filter((d) => d.read).length };
}
/** "8 of 15 minutes today": before it starts only what the goal is, and once it is reached simply how much it was. */
export const goalText = ({ minutes, goal }: Pick<GoalToday, "minutes" | "goal">): string =>
  !minutes ? `Today’s goal: ${howLong(goal)}` : minutes < goal ? `${minutes} of ${goal} minutes today` : `${howLong(minutes).replace(/^a/, "A")} today, goal reached`;

/** How much an action matters now: 0 its reminder has come, 1 for today, 2 it has a date, 3 it has none, 4 a habit on a day off. */
export const urgency = (t: Task, now: number): number =>
  isReminded(t, now) ? 0 : isForToday(t, now) ? 1 : t.repeat ? 4 : t.due ? 2 : 3;
/** Actions in the order they matter, then by date, then the newest. Ticked ones keep their place. */
export const sortActions = (tasks: readonly Task[], now: number): Task[] => {
  const date = (t: Task) => (t.repeat ? 0 : t.due) || Number.MAX_SAFE_INTEGER;
  return [...tasks].sort((a, b) => urgency(a, now) - urgency(b, now) || date(a) - date(b) || b.created - a.created);
};

const EVERY = { daily: "Every day", weekdays: "Weekdays", weekly: "Every week" } as const;
/** When an action is for, in a word or two: "18:30", "Today", "Tomorrow", a date, "Every day", or nothing. */
export function whenText(t: Task, now: number): string {
  if (isForToday(t, now) && t.remind) return t.remind;
  if (t.repeat) return EVERY[t.repeat];
  if (!t.due) return t.remind;
  const day = dayOf(t.due);
  if (day === dayStart(now)) return "Today";
  if (day === daysLater(now, 1)) return "Tomorrow";
  if (day === daysLater(now, -1)) return "Yesterday";
  return new Date(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
