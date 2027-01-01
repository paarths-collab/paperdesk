// Which letter of a word the eyes rest on in speed reading, and how words are put together in twos and threes.
// "Letter" means what a reader sees as one: क्षि or é is one letter, however many characters it takes to write.
import type { Place } from "../../lib/search";

/** After one of these, a sign of an Indian script is written joined to the next one (क् + ष = क्ष). */
const JOINS = /[\u094d\u09cd\u0acd\u0b4d\u0c4d\u0d4d]\u200d?$/;
/** Arabic writes lam and alef as one shape. */
const LAM = /\u0644\p{M}*$/u, ALEF = /^[\u0622\u0623\u0625\u0627]/;

/** The letters of a text as people see them, with everything that belongs to each. */
export function letters(text: string, lang?: string): Place[] {
  let found: Place[];
  try { found = [...new Intl.Segmenter(lang || undefined, { granularity: "grapheme" }).segment(text)].map((s) => [s.index, s.index + s.segment.length]); }
  catch { found = [...text.matchAll(/[^\p{M}\u200d][\p{M}\u200d]*/gu)].map((m) => [m.index, m.index + m[0].length]); }
  const out: Place[] = [];
  for (const [a, b] of found) {
    const last = out[out.length - 1], before = last && text.slice(...last);
    if (last && (JOINS.test(before) || (LAM.test(before) && ALEF.test(text.slice(a, b))))) last[1] = b; else out.push([a, b]);
  }
  return out;
}

/** The letter to look at: a little before the middle, where a word is recognised best. Quotes and brackets around the word don't count. */
export function lookAt(text: string, lang?: string): Place {
  const all = letters(text, lang), real = all.filter(([a, b]) => /[\p{L}\p{N}]/u.test(text.slice(a, b)));
  const list = real.length ? real : all, n = list.length;
  return list[n > 13 ? Math.round(n * 0.34) : Math.ceil((n - 1) / 4)] ?? [0, 0];
}

/** No more letters than this at once, however much room there is: more can't be taken in with one look. */
const MOST = 40, GROUP = 24;
/** How many letters fit side by side without getting much smaller than the text someone reads (`size`, in px). */
export const lettersThatFit = (width: number, size: number): number => Math.max(12, Math.min(MOST, Math.round(width / (0.4 * size))));

/** The words of a sentence in groups of up to `size`, never across a comma or another pause, and none longer than `most` letters. */
export function groupWords(text: string, words: readonly Place[], size: number, lang?: string, most = MOST): Place[][] {
  const out: Place[][] = [];
  let open = false;
  for (const w of words.flatMap((p) => shorter(text, p, most, lang))) {
    const group = out[out.length - 1];
    if (open && group.length < size && w[1] - group[0][0] <= Math.min(GROUP, most)) group.push(w); else out.push([w]);
    open = !/[\p{Po}\p{Pe}\p{Pf}\p{Pd}]$/u.test(text.slice(...w));
  }
  return out;
}
/** A word that doesn't fit, or an address, in as few parts as possible: cut after a slash, dot or dash where there is one. */
function shorter(text: string, [a, b]: Place, most: number, lang?: string): Place[] {
  const out: Place[] = [];
  while (b - a > most) {
    const part = Math.ceil((b - a) / Math.ceil((b - a) / most)), all = letters(text.slice(a, a + most + 10), lang).map(([, e]) => a + e), ends = all.filter((e) => e - a <= part);
    const to = ends.filter((e) => e - a > part / 2 && /[^\p{L}\p{M}\p{N}]$/u.test(text.slice(a, e))).pop() ?? ends.pop() ?? all[0];
    out.push([a, to]);
    a = to;
  }
  return [...out, [a, b]];
}

export const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Is the item read from right to left? Most letters of its beginning say so (it can still start with a name in Latin ones). */
export function itemIsRightToLeft(text: string): boolean {
  const all = text.slice(0, 2000).match(/\p{L}/gu) ?? [];
  return all.filter((l) => RIGHT_TO_LEFT.test(l)).length > all.length / 2;
}
