// Finding quoted words in a text again: what an AI says an answer rests on, or a highlight brought in from another
// app. Forgiving about capitals, accents, spaces, line breaks and punctuation, because all of those change when a
// quote is copied; strict about the words themselves, so a made-up quote is not found.
import { fold, type Place } from "./search";

const WORD = /[\p{L}\p{N}]+/gu;
const between = "[^\\p{L}\\p{N}]+";
// Chinese, Japanese, Korean, Thai and the like have no spaces or stick endings to words: a quote may start and stop inside a run of them.
const JOINED = "[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}\\p{scx=Thai}\\p{scx=Lao}\\p{scx=Khmer}\\p{scx=Myanmar}]";
const joined = new RegExp(JOINED, "u"), letter = `(?!${JOINED})[\\p{L}\\p{N}]`;

/** Where the quote is in the text (the place nearest `near` when it is there more than once), or null. */
export function findQuote(text: string, quote: string, near = 0): Place | null {
  return quotePlaces(text, quote).reduce<Place | null>((best, p) => (!best || Math.abs(p[0] - near) < Math.abs(best[0] - near) ? p : best), null);
}

/** Every place where the quote is in the text, for a caller that has more than nearness to choose by. */
export function quotePlaces(text: string, quote: string): Place[] {
  const folded = fold(text), q = fold(quote);
  const words = q.match(WORD) ?? [];
  if (!words.length) return [];
  const all = (ws: readonly string[]): Place[] => Array.from(folded.matchAll(new RegExp(`${joined.test(ws[0].charAt(0)) ? "" : `(?<!${letter})`}${ws.join(between)}${joined.test(ws[ws.length - 1].slice(-1)) ? "" : `(?!${letter})`}`, "gu")), (m): Place => [m.index, m.index + m[0].length]);
  const whole = all(words);
  if (whole.length || words.length < 8) return whole;
  // A long quote with a word changed or left out: six words in a row are enough to know the place.
  const last = words.length - 6;
  for (const from of [0, last, Math.floor(last / 2)]) { const part = all(words.slice(from, from + 6)); if (part.length) return part; }
  return [];
}
