// A short session: how long someone said they have. Only time spent reading or listening is taken off it, so
// putting the phone down stops the clock by itself. When the time is nearly up it looks for a good place to stop.
import { endsAfter, goodStop, WORTH_MS, type Stop } from "./stopping";
import type { Units } from "../units";
import { minutesSaid } from "./words";

export interface Run {
  /** The reading time it lasts. For "to the end of this section": about how long that takes. */
  total: number;
  /** The time that was asked for last: at the start, or as "5 more minutes". */
  asked: number;
  /** The place where it ends, when that was chosen instead of a time. */
  until: number | null;
  /** Reading time so far. */
  spent: number;
  /** `offered`: "This is a good place to stop" is on screen. `over`: they read on without answering it. */
  phase: "on" | "paused" | "offered" | "over";
  /** The place it is waiting for, once the time is nearly up. */
  stop: Stop | null;
  /** The voice was paused (at a good place, or with the session), so it goes on when the session does. */
  hushed: boolean;
  /** A mood began it, so it goes with the mood. Not once the mood was kept, or more time was asked for. */
  mood?: boolean;
  /** Whatever else moved by itself was told to wait, and is owed a word. */
  rested: boolean;
  /** When and where it began, and how many words had been read in this visit by then. */
  began: number;
  from: number;
  words: number;
}

export const startRun = (minutes: number, o: { until?: number | null; from: number; words: number; now: number }): Run =>
  ({ total: minutes * 60_000, asked: minutes * 60_000, until: o.until ?? null, spent: 0, phase: "on", stop: null, hushed: false, rested: false, began: o.now, from: o.from, words: o.words });

/** More time. It is added to what is left, or starts from now when the time was up. After reading to the end of a section it goes by the clock. */
export function extend(run: Run, minutes: number): void {
  run.asked = minutes * 60_000;
  run.mood = false;
  run.total = Math.max(run.until === null ? run.total : 0, run.spent) + run.asked;
  run.until = null; run.stop = null;
  if (run.phase !== "paused") run.phase = "on";
}
/** "A bit more" after a very short session is another very short one. */
export const aBitMore = (run: Run): number => (run.total <= 2.5 * 60_000 ? 2 : 5);

/** Near the end of the time, a section that ends right there is a better place than a minute into the next one. */
const earlyMs = (run: Run) => Math.min(60_000, run.total * 0.2);
/** A better place is worth a wait, but whoever has two minutes isn't kept for another one and a half. */
const waitMs = (run: Run) => Math.min(WORTH_MS, run.asked * 0.4);
/** Someone who turns out to read slower than expected isn't kept waiting for ever either: then the end of a sentence will do. */
const longestMs = (run: Run) => (waitMs(run) * 5) / 3;
/** … and when even that doesn't come (the page isn't moving), it is time to say so anyway. */
const AT_LAST_MS = 30_000;

/** Is it worth looking at where the reader is? Most of the time there is nothing to decide yet. */
export const nearlyUp = (run: Run): boolean => run.until !== null || run.total - run.spent <= earlyMs(run);

/** The place to stop at, once the reader is there; null while they read on. `speed` is theirs, in letters a millisecond. */
export function due(run: Run, units: Units, place: number, speed: number): Stop | null {
  const ends = endsAfter(units, place), left = run.total - run.spent;
  if (place >= ends.text) return { at: ends.text, kind: "end" };
  if (run.until !== null) return place >= run.until ? { at: run.until, kind: "section" } : null;
  if (!nearlyUp(run)) return null;
  if (!run.stop) {
    const stop = goodStop(place, ends, speed, waitMs(run) + Math.max(0, left));
    // Before the time is up only the end of a section is worth it.
    if (left <= 0 || stop.kind === "section" || stop.kind === "end") run.stop = stop;
  }
  if (run.stop && place >= run.stop.at) return run.stop;
  if (run.stop && left < -longestMs(run)) {
    if (run.stop.kind !== "sentence") run.stop = { at: ends.sentence, kind: "sentence" };
    else if (left < -longestMs(run) - AT_LAST_MS) return run.stop;
  }
  return null;
}

const upTo = (n: number) => `${n} min left`;
/** What the little bar says. Never seconds: a ticking clock is the opposite of help. */
export function runSaid(run: Run): string {
  const left = run.total - run.spent, minutes = Math.max(1, Math.ceil(left / 60_000));
  if (run.phase === "paused") return "Paused";
  if (run.phase === "over") return `${Math.max(1, Math.round(run.spent / 60_000))} min done`;
  if (run.until !== null) return `About ${upTo(minutes)}`;
  if (left > 0 || !run.stop) return upTo(minutes);
  return run.stop.kind === "sentence" ? "Nearly there" : run.stop.kind === "end" ? "To the end" : `To the end of the ${run.stop.kind}`;
}
/** The one sentence of the offer to stop. */
export function stopSaid(run: Run, stop: Stop): string {
  if (stop.kind === "end") return "You’ve reached the end.";
  if (run.until !== null) return "That’s the end of this section. A good place to stop.";
  // A little early, because the section ends here.
  if (run.total - run.spent > 15_000) return "This section ends here. It’s a good place to stop.";
  return `${minutesSaid(Math.round(run.total / 60_000))}. This is a good place to stop.`;
}
