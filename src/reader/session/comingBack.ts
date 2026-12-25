// Coming back to something after a while: what helps to pick up the thread, and when to offer it. Plain rules, no page.
import { dayKey } from "../../lib/recall";
import { inWords, many } from "./words";

const DAY_MS = 86_400_000;
/** Less than this was hardly a start: there is nothing to recap yet. */
const BEGUN = 0.05;

export type Help = "recap" | "questions";
export interface Back {
  now: number;
  /** When it was last read (0 = never). */
  lastRead: number;
  /** 0 to 1. */
  progress: number;
  done: boolean;
  /** Flashcards from this item that are due. */
  due: number;
}
/** What to offer on opening an item, the first one first. */
export function whatHelps({ now, lastRead, progress, done, due }: Back): Help[] {
  if (!lastRead) return [];
  const recap = now - lastRead > DAY_MS && progress >= BEGUN && !done;
  // Questions come once a day at most: someone back within the day has seen them already.
  return [...(recap ? ["recap" as const] : []), ...(due > 0 && dayKey(lastRead) !== dayKey(now) ? ["questions" as const] : [])];
}

/** "2 questions from last time, one minute." A pile isn't counted out: that only puts people off. */
export function questionsSaid(n: number): string {
  if (n > 9) return "A few questions from last time. Stop whenever you like.";
  const minutes = Math.max(1, Math.round(n / 3));
  return `${many(n, "question")} from last time, ${inWords(minutes)} minute${minutes === 1 ? "" : "s"}.`;
}
