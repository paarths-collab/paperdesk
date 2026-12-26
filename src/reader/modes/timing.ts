// How long the guide stays somewhere when it moves by itself. Not a metronome: long words take longer than short
// ones, and eyes rest for a moment at a comma, at the end of a sentence and before a new paragraph. Over a page of
// ordinary prose it comes to about the speed that was chosen.
import { words } from "../../lib/sentences";

/** The speeds that "faster" and "slower" step through, about a tenth apart. */
export const SPEEDS = [80, 100, 120, 140, 160, 180, 200, 230, 250, 275, 300, 330, 360, 400, 450, 500, 550, 600, 700, 800, 900];
export function nextSpeed(wpm: number, by: 1 | -1): number {
  return (by > 0 ? SPEEDS.find((s) => s > wpm) : [...SPEEDS].reverse().find((s) => s < wpm)) ?? (by > 0 ? SPEEDS[SPEEDS.length - 1] : SPEEDS[0]);
}

const SENTENCE_END = /[.!?…।॥。！？]["'”’»)\]]*$/, CLAUSE_END = /[,;:—–،、，；：]["'”’»)\]]*$/;
/** Rests, counted in words. */
const REST = { clause: 0.3, sentence: 0.7, paragraph: 1, heading: 1.2 };
/** Shorter than this, a mark only flickers. */
const SHORTEST = 200;

/** One word's share of the time: 1 for five letters, less for "of", more for "understanding". */
const weight = (word: string) => 0.6 + 0.08 * Math.min(16, (word.match(/[\p{L}\p{N}]/gu) ?? []).length);

export interface UnitTime { lang?: string; heading?: boolean; /** It is the last one of its paragraph. */ last?: boolean }
/** Milliseconds for a unit's text at this many words a minute. */
export function timeFor(text: string, wpm: number, { lang, heading, last }: UnitTime = {}): number {
  let n = heading ? REST.heading : last ? REST.paragraph : 0;
  for (const [a, b] of words(text, lang)) {
    const word = text.slice(a, b);
    n += weight(word) + (SENTENCE_END.test(word) ? REST.sentence : CLAUSE_END.test(word) ? REST.clause : 0);
  }
  return Math.max(SHORTEST, Math.round((n * 60_000) / wpm));
}
