// When to ask again. A card comes back after 1, 3, 7, 30 and then 90 days, so each answer is pulled out of
// memory just as it starts to fade. Forgetting sends it back to the start. With the adaptive plan the waits
// stretch for what you know well and shrink for what you keep forgetting. Pure functions: study.ts saves.
import type { Card, Grade } from "./types";
import { HISTORY_MAX } from "./studyRows";

/** Days to wait before each review; later reviews keep the last gap. */
export const REVIEW_DAYS = [1, 3, 7, 30, 90];
/** The day starts at 4 in the morning, so a late evening still counts as the same day. */
const DAY_START_HOUR = 4;
/** A forgotten card is asked again after a short while. */
export const AGAIN_MS = 10 * 60_000;

/** The start of the reading day that `at` falls in, on this device's clock. */
export function dayStart(at: number): number {
  const d = new Date(at);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(DAY_START_HOUR, 0, 0, 0);
  return d.getTime();
}
/** The start of the reading day `days` later (clock changes included). */
export function daysLater(at: number, days: number): number {
  const d = new Date(dayStart(at));
  d.setDate(d.getDate() + days);
  return d.getTime();
}
/** "2026-04-09" for the reading day that `at` falls in. */
export function dayKey(at: number): string {
  const d = new Date(dayStart(at));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Where a new card starts: asked for the first time the next day. */
export const firstReview = (now: number) => ({ step: 0, due: daysLater(now, REVIEW_DAYS[0]) });

export const isDue = (c: Card, now: number) => !c.deleted && !c.suspended && c.due <= now;

/** The longest wait of the adaptive plan. */
const LONGEST = 365;
/**
 * How easy a card has proved, from its last answers: 1 = as planned, up to about 1.8 when it is always known
 * and easy, down to 0.5 when it keeps slipping. Two answers say too little, so it starts at the third.
 */
export function ease(c: Pick<Card, "history" | "lapses">): number {
  const last = c.history.slice(-8);
  if (last.length < 3) return 1;
  const score = { again: -0.35, hard: -0.12, good: 0.06, easy: 0.18 } as const;
  const sum = last.reduce((t, h) => t + score[h.grade], 0);
  return Math.max(0.5, Math.min(1.8, 1 + sum - Math.min(0.2, c.lapses * 0.04)));
}
/** Days to wait at a step. Fixed: the plan's own. Adaptive: stretched or shrunk by how the card has gone. */
export function waitDays(c: Pick<Card, "history" | "lapses">, step: number, plan: "fixed" | "adaptive"): number {
  const last = REVIEW_DAYS.length - 1, base = REVIEW_DAYS[Math.max(0, Math.min(step, last))];
  if (plan === "fixed") return base;
  // Past the last step an adaptive wait keeps growing.
  const grown = step > last ? base * 1.8 ** (step - last) : base;
  return Math.max(1, Math.min(LONGEST, Math.round(grown * ease(c))));
}

/**
 * The card after an answer. Again: back to the start, asked again shortly. Hard: the same wait once more.
 * Good: the next wait. Easy: skips one. A card practised before it was due only moves back, never ahead,
 * because an answer given too early says little about memory.
 */
export function nextReview(c: Card, grade: Grade, now: number, plan: "fixed" | "adaptive" = "fixed"): Card {
  const last = plan === "adaptive" ? 20 : REVIEW_DAYS.length - 1;
  const history = [...c.history, { at: now, grade }].slice(-HISTORY_MAX);
  const lapses = c.lapses + (grade === "again" && c.right > 0 ? 1 : 0);
  const wait = (k: number) => daysLater(now, waitDays({ history, lapses }, k, plan));
  const early = c.due > now && c.reviews > 0;
  let step = c.step, due: number;
  if (grade === "again") {
    step = -1;
    due = now + AGAIN_MS;
  } else if (early) {
    due = Math.max(c.due, wait(Math.max(0, Math.min(step, last))));
  } else {
    step = Math.min(last, Math.max(0, step + (grade === "easy" ? 2 : grade === "good" ? 1 : 0)));
    due = wait(step);
  }
  return {
    ...c, step, due, last: now, reviews: c.reviews + 1,
    right: c.right + (grade === "again" ? 0 : 1),
    lapses, history,
  };
}

/** What each button will do, for its label: "10 min", "tomorrow", "3 days"… */
export function nextLabel(c: Card, grade: Grade, now: number, plan: "fixed" | "adaptive" = "fixed"): string {
  const n = nextReview(c, grade, now, plan);
  if (grade === "again") return "10 min";
  const days = Math.round((n.due - dayStart(now)) / 86_400_000);
  return days <= 1 ? "tomorrow" : `${days} days`;
}

/** How firmly a card sits: new, learning (up to a week) or remembered (a month or more). */
export const cardStage = (c: Card): "new" | "learning" | "remembered" => (!c.reviews ? "new" : c.step >= 3 ? "remembered" : "learning");

/** The share of answers remembered over the last `days`, or null when there were none. */
export function retention(cards: Card[], now: number, days = 30): number | null {
  const since = now - days * 86_400_000;
  const answers = cards.flatMap((c) => c.history).filter((h) => h.at >= since);
  return answers.length ? answers.filter((h) => h.grade !== "again").length / answers.length : null;
}

// ── Sentences with a gap ──
const GAP = /\{\{(.+?)\}\}/g;
export const hasGap = (front: string) => /\{\{.+?\}\}/.test(front);
/** The question side of a gap card, with the hidden words as a blank. */
export const hideGap = (front: string) => front.replace(GAP, "_____");
/** The answer side: the sentence whole again. */
export const fillGap = (front: string) => front.replace(GAP, "$1");
