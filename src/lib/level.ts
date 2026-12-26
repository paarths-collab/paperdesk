// How hard a passage is to read, from what can be counted: how long its sentences are, how many of its words are long
// (long words are mostly the rarer ones), and how thick it is with figures and brackets. It is a rough guide, said in
// words, and nothing is said when it can't be told: too little text, a script these counts say nothing about, verse,
// a play, older English, or a language that builds long words out of short ones. A wrong "Easy" hurts someone who
// finds it hard, so that word is kept for what is clearly so.
import { sentences, words } from "./sentences";

export type Level = "easy" | "ordinary" | "effort";
export const LEVEL_WORDS: Record<Level, string> = { easy: "Easy", ordinary: "Ordinary", effort: "Takes some effort" };

/** Scripts whose words and sentences can be counted this way. */
const JUDGED = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Devanagari}]/gu;
/** As much is looked at of a long text. */
const SAMPLE = 30_000;
const FEWEST_WORDS = 30, FEWEST_SENTENCES = 2;
/** "Easy" only well below the middle, and with hardly any sentence longer than this many words. */
const EASY_BELOW = -0.5, LONG_SENTENCE = 25, LONG_SENTENCES_MOST = 0.1;
/** Their everyday words are long, so counting letters says nothing. */
const COMPOUNDS = /^(?:de|nl|af|fi|et|hu|sv|da|no|nb|nn|is|tr)\b/i;
const OLD_ENGLISH = /(?<![\p{L}])(?:thou|thee|thy|thine|hath|doth|hast|dost|saith|begat|unto|shalt|verily|wherefore|perchance|['’]tis|['’]twas|o['’]er|e['’]en)(?![\p{L}])/giu;
/** Older Bibles begin sentence after sentence with "And"; a few words of theirs beside that tell them apart. */
const AND_FIRST = /(?:^|[.!?]["'”’)\]]*\s+)(?:\d+(?::\d+)?\s+)?And\b/gmu;
const AND_SHARE = 0.3, AND_FEWEST = 3;
const SCRIPTURE = /(?<![\p{L}])(?:ye|yea|behold|upon the face of|came to pass|thereof|wherein|whither|brethren|firmament)(?![\p{L}])/iu;
/** A name at the start of a line, in ordinary letters, as many plays are printed: "Algernon. Did you hear?" */
const NAMED = /^\s*((?:(?:Mr|Mrs|Ms|Dr|St|Rev)\.\s)?\p{Lu}[\p{L}’'-]+(?:\s\p{Lu}[\p{L}’'-]*){0,2})[.:](?:\s|$)/u;
/** "Mr. Bennet replied" opens a line of a novel, not a speech. */
const TITLES = /^(?:Mr|Mrs|Ms|Dr|St|Rev|Prof|Fig)$/;
/** A speaker's name in capitals before what they say. */
const SPEAKER = /^\s*\p{Lu}{2,}(?:[ '’-]\p{Lu}+)*[.:](?:\s|$)/u;

/** Verse, a play or older English, where short words and short lines look easier than they are. */
function cannotTell(part: string): boolean {
  const lines = part.split("\n").filter((l) => l.trim());
  // Verse: most lines are short and end without ending a sentence.
  const open = lines.filter((l) => l.length < 80 && !/[.!?…।]["'”’»)\]]*\s*$/.test(l)).length;
  if (open >= 4 && open > lines.length / 2) return true;
  if (lines.filter((l) => SPEAKER.test(l)).length >= 3) return true;
  const names = lines.flatMap((l) => { const name = NAMED.exec(l)?.[1]; return name && !TITLES.test(name) ? [name] : []; });
  // One of them comes back, as speakers do.
  if (names.length >= 3 && new Set(names).size < names.length) return true;
  const ands = part.match(AND_FIRST)?.length ?? 0;
  if (ands >= AND_FEWEST && SCRIPTURE.test(part) && ands >= (part.match(/[.!?](?=\s|$)/g)?.length ?? 0) * AND_SHARE) return true;
  return (part.match(OLD_ENGLISH)?.length ?? 0) >= Math.max(2, part.length / 3000);
}

/** A number for how hard it is (below -0.5 for short plain sentences, about 0 for a story, 4 for a research paper), or null. */
export function hardness(text: string, lang?: string): number | null {
  return counted(text, lang)?.score ?? null;
}

function counted(text: string, lang?: string): { score: number; longSentences: number } | null {
  const part = text.slice(0, SAMPLE), letters = part.match(/\p{L}/gu)?.length ?? 0;
  if (!letters || (part.match(JUDGED)?.length ?? 0) < letters * 0.8 || COMPOUNDS.test(lang ?? "") || cannotTell(part)) return null;
  // In Devanagari the vowel signs don't count, and a word of five letters is already a long one.
  const indic = (part.match(/\p{Script=Devanagari}/gu)?.length ?? 0) > letters / 2;
  const LONG = indic ? 5 : 7, VERY = indic ? 7 : 11;
  let count = 0, long = 0, very = 0, said = 0, thick = 0, winding = 0;
  for (const line of part.split("\n")) {
    for (const [a, b] of sentences(line, lang)) {
      const s = line.slice(a, b), ws = words(s, lang).map(([x, y]) => s.slice(x, y).match(/\p{L}/gu)?.length ?? 0);
      // Headings and labels aren't sentences.
      if (ws.length < 5 && !/[.!?…।]["'”’)\]]*$/.test(s)) continue;
      said++;
      if (ws.length > LONG_SENTENCE) winding++;
      count += ws.length;
      long += ws.filter((n) => n >= LONG).length;
      very += ws.filter((n) => n >= VERY).length;
      thick += (s.match(/\d[\d.,]*|[([]/g)?.length ?? 0);
    }
  }
  if (count < FEWEST_WORDS || said < FEWEST_SENTENCES) return null;
  return { score: (count / said - 14) / 8 + (long / count - 0.22) / 0.1 + (very / count - 0.04) / 0.1 + Math.min(2, thick / said) * 0.5, longSentences: winding / said };
}

export function level(text: string, lang?: string): Level | null {
  const n = counted(text, lang);
  if (!n) return null;
  return n.score < EASY_BELOW && n.longSentences < LONG_SENTENCES_MOST ? "easy" : n.score < 2.4 ? "ordinary" : "effort";
}
