// Where to stop. The end of a section is best, then the end of a paragraph, when they come soon at the reader's own
// pace; a sentence is always finished. Plain functions about places in the text, so they work without a page.
import type { Place } from "../../lib/search";
import type { Units } from "../units";

export type StopKind = "end" | "section" | "paragraph" | "sentence";
export interface Stop { at: number; kind: StopKind }

/** A better place is worth waiting this long for. */
export const WORTH_MS = 90_000;
/** About a hundred words: near enough to go back to. */
const NEAR = 600;

/** The next ends from a place in the text. `heading`: the place is in a heading, so a section starts right here. */
export interface Ends { sentence: number; paragraph: number; section: number; text: number; heading: boolean }
export function endsAfter(units: Units, place: number): Ends {
  const { blocks } = units, text = blocks[blocks.length - 1]?.end ?? 0, block = units.blockAt(place);
  if (!block || place >= text) return { sentence: text, paragraph: text, section: text, text, heading: false };
  let next = block.index + 1;
  while (blocks[next] && !blocks[next].heading) next++;
  return { sentence: units.at(place, "sentence")?.[1] ?? block.end, paragraph: block.end, section: blocks[next]?.start ?? text, text, heading: block.heading };
}

/** The best place to stop from here. `speed` is the reader's own, in letters a millisecond; `within` is how long may be waited for a better place. */
export function goodStop(place: number, ends: Ends, speed: number, within = WORTH_MS): Stop {
  const soon = (end: number) => (end - place) / speed <= within;
  if (soon(ends.text)) return { at: ends.text, kind: "end" };
  if (ends.heading) return { at: place, kind: "section" };
  if (soon(ends.section)) return { at: ends.section, kind: "section" };
  if (soon(ends.paragraph)) return { at: ends.paragraph, kind: "paragraph" };
  return { at: ends.sentence, kind: "sentence" };
}

/**
 * Where the eyes have got to, for someone reading off the screen: on from the top line as far as their pace takes
 * them, at least to where most people look (`eyes`), and not past the last line they can see.
 */
export const eyesAt = (o: { top: number; eyes: number; bottom: number; ms: number; speed: number }): number =>
  Math.min(o.bottom, Math.max(o.eyes, o.top + o.ms * o.speed));

/** Where to begin next time: just after the place where someone stopped. Null at the very end. */
export function startAfter(units: Units, stop: Stop): Place | null {
  return stop.kind === "end" ? null : units.at(stop.at, "sentence");
}
/** Where to begin again after stopping halfway: with the paragraph being read (and the heading over it), unless its beginning is a long way back. Null at the very end. */
export function startAgain(units: Units, place: number): Place | null {
  const block = units.blockAt(place), here = units.at(place, "sentence");
  if (!block || !here || place >= units.blocks[units.blocks.length - 1].end) return null;
  if (here[0] - block.start > NEAR) return here;
  const above = units.blocks[block.index - 1];
  return units.of(above?.heading ? above : block, "sentence")[0] ?? here;
}

/** Where it was still clear: the last place read steadily when that is some way back, else where this sitting began. */
export function clearPlace(units: Units, o: { steady: number | null; place: number; from: number }): number {
  const back = o.steady !== null && o.place - o.steady > NEAR ? o.steady : Math.min(o.from, o.place);
  return units.blockAt(back)?.start ?? 0;
}
