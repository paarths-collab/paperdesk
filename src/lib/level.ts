// How hard a passage is to read, from what can be counted: how long its sentences are, how many of its words are long
// (long words are mostly the rarer ones), and how thick it is with figures and brackets. It is a rough guide, said in
// words, and nothing is said when it can't be told: too little text, or a script these counts say nothing about.
import { sentences, words } from "./sentences";

export type Level = "easy" | "ordinary" | "effort";
export const LEVEL_WORDS: Record<Level, string> = { easy: "Easy", ordinary: "Ordinary", effort: "Takes some effort" };

/** Scripts whose words and sentences can be counted this way. */
const JUDGED = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Devanagari}]/gu;
/** As much is looked at of a long text. */
const SAMPLE = 30_000;
const FEWEST_WORDS = 30, FEWEST_SENTENCES = 2;

/** A number for how hard it is (about 0 for a children's story, 1.5 for a newspaper, 4 for a research paper), or null. */
export function hardness(text: string, lang?: string): number | null {
  const part = text.slice(0, SAMPLE), letters = part.match(/\p{L}/gu)?.length ?? 0;
  if (!letters || (part.match(JUDGED)?.length ?? 0) < letters * 0.8) return null;
  // In Devanagari the vowel signs don't count, and a word of five letters is already a long one.
  const indic = (part.match(/\p{Script=Devanagari}/gu)?.length ?? 0) > letters / 2;
  const LONG = indic ? 5 : 7, VERY = indic ? 7 : 11;
  let count = 0, long = 0, very = 0, said = 0, thick = 0;
  for (const line of part.split("\n")) {
    for (const [a, b] of sentences(line, lang)) {
      const s = line.slice(a, b), ws = words(s, lang).map(([x, y]) => s.slice(x, y).match(/\p{L}/gu)?.length ?? 0);
      // Headings and labels aren't sentences.
      if (ws.length < 5 && !/[.!?…।]["'”’)\]]*$/.test(s)) continue;
      said++;
      count += ws.length;
      long += ws.filter((n) => n >= LONG).length;
      very += ws.filter((n) => n >= VERY).length;
      thick += (s.match(/\d[\d.,]*|[([]/g)?.length ?? 0);
    }
  }
  if (count < FEWEST_WORDS || said < FEWEST_SENTENCES) return null;
  return (count / said - 14) / 8 + (long / count - 0.22) / 0.1 + (very / count - 0.04) / 0.1 + Math.min(2, thick / said) * 0.5;
}

export function level(text: string, lang?: string): Level | null {
  const n = hardness(text, lang);
  return n === null ? null : n < 0.3 ? "easy" : n < 2.4 ? "ordinary" : "effort";
}
