// Finding quoted words in a text again: what an AI says an answer rests on, or a highlight brought in from another
// app. Forgiving about capitals, accents, spaces, line breaks and punctuation, because all of those change when a
// quote is copied; strict about the words themselves, so a made-up quote is not found.
import { fold, type Place } from "./search";

const WORD = /[\p{L}\p{N}]+/gu;
const between = "[^\\p{L}\\p{N}]+";

/** Where the quote is in the text (the place nearest `near` when it is there more than once), or null. */
export function findQuote(text: string, quote: string, near = 0): Place | null {
  const folded = fold(text), q = fold(quote);
  const words = q.match(WORD) ?? [];
  if (!words.length) return null;
  const nearest = (ws: readonly string[]): Place | null => {
    let best: Place | null = null;
    for (const m of folded.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${ws.join(between)}(?![\\p{L}\\p{N}])`, "gu"))) {
      if (!best || Math.abs(m.index - near) < Math.abs(best[0] - near)) best = [m.index, m.index + m[0].length];
    }
    return best;
  };
  const whole = nearest(words);
  if (whole || words.length < 8) return whole;
  // A long quote with a word changed or left out: six words in a row are enough to know the place.
  const last = words.length - 6;
  for (const from of [0, last, Math.floor(last / 2)]) { const part = nearest(words.slice(from, from + 6)); if (part) return part; }
  return null;
}
