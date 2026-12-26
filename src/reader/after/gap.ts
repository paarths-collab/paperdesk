// A sentence with words left out, as the words someone can tap to hide or show. The sentence is kept the way cards
// keep it: "Attention is a limited {{resource}}."
import { fillGap } from "../../lib/recall";
import type { Place } from "../../lib/search";
import { words } from "../../lib/sentences";

export interface GapWords { text: string; at: Place[]; hidden: boolean[] }

/** The words of a sentence, and which of them are hidden. */
export function gapWords(front: string, lang?: string): GapWords {
  const text = fillGap(front), holes: Place[] = [];
  let marks = 0;
  for (const m of front.matchAll(/\{\{(.+?)\}\}/g)) { const a = m.index - marks; holes.push([a, a + m[1].length]); marks += 4; }
  const at = words(text, lang);
  return { text, at, hidden: at.map(([a, b]) => holes.some(([x, y]) => x < b && y > a)) };
}

/** The sentence with these words hidden. Neighbours become one gap; the punctuation at its ends stays outside. */
export function withGaps({ text, at, hidden }: GapWords): string {
  let out = "", done = 0;
  for (let i = 0; i < at.length; i++) {
    if (!hidden[i]) continue;
    let j = i;
    while (hidden[j + 1]) j++;
    const run = text.slice(at[i][0], at[j][1]);
    const a = at[i][0] + /^[^\p{L}\p{M}\p{N}]*/u.exec(run)![0].length, b = at[j][1] - /[^\p{L}\p{M}\p{N}%°]*$/u.exec(run)![0].length;
    if (b > a) { out += `${text.slice(done, a)}{{${text.slice(a, b)}}}`; done = b; }
    i = j;
  }
  return out + text.slice(done);
}

/** The sentence after a tap on one of its words. */
export function toggleWord(front: string, i: number, lang?: string): string {
  const w = gapWords(front, lang);
  return withGaps({ ...w, hidden: w.hidden.map((h, j) => (j === i ? !h : h)) });
}

/** What is hidden, for the answer side. */
export const hiddenWords = (front: string) => [...front.matchAll(/\{\{(.+?)\}\}/g)].map((m) => m[1]).join(", ");
/** Something is hidden, and something is left to go by. */
export function gapReady(front: string, lang?: string): boolean {
  const { hidden } = gapWords(front, lang);
  return hidden.includes(true) && hidden.includes(false);
}
