// The line at the top of both windows: which part someone is in, how far they are through it, and how long it still
// takes. In a long book that is about the chapter: "11 hours left" helps nobody to start.
import { WPM } from "../../lib/reading";
import type { KitApi } from "../kit";
import type { Reader } from "../reader";
import type { Step, Steps } from "./steps";

/** Longer than this (minutes), an item with headings is taken a part at a time. */
const LONG = 30;

export interface Where { name: string; share: number; left: string }

export function whereIs(r: Pick<Reader, "api" | "doc">, offset: number, wpm: number): Where {
  const api = r.api!, all = Math.max(1, api.text().length), minutes = (from: number, to: number) => (api.totalWords * Math.max(0, to - from)) / all / wpm;
  const part = api.sections().find((s) => s.start <= offset && s.end > offset), byPart = !!part && api.sections().length > 1 && minutes(0, all) > LONG;
  const [start, end] = byPart ? [part.start, part.end] : [0, all];
  return { name: part?.el ? part.title : r.doc.title, share: Math.min(1, Math.max(0, (offset - start) / Math.max(1, end - start))), left: `${timeLeft(minutes(offset, end))}${byPart ? " in this part" : ""}` };
}

export function timeLeft(minutes: number): string {
  if (minutes < 0.75) return "Less than a minute left";
  if (minutes < 1.5) return "About a minute left";
  return minutes < 90 ? `About ${Math.round(minutes)} minutes left` : `About ${Math.round(minutes / 60)} hours left`;
}

/** How fast this person reads: measured on this visit, else what the reader goes by, else an ordinary speed. */
export function ownSpeed(r: Pick<Reader, "api" | "attention">): number {
  const now = r.attention?.pace() ?? 0, { totalWords, totalMinutes } = r.api!;
  return now || (totalMinutes >= 5 ? totalWords / totalMinutes : WPM);
}

/** Where the next part begins, or this one (from its first words: the one before it). Null when there is none. */
export function sectionStart(api: KitApi, steps: Steps, from: Step, by: 1 | -1): Step | null {
  const all = api.sections(), here = all.findIndex((s) => s.start <= from.start && s.end > from.start), first = all[here] && steps.at(all[here].start);
  if (by < 0 && first !== from) return first ?? null;
  const to = all[here + by];
  return to ? steps.at(to.start) : null;
}
