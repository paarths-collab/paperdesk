// Which letters of each word stand out with "bold beginnings": about the first 40%, so the eyes have a place to land
// and the rest of the word follows.
import type { Place } from "../../lib/search";

/** Scripts written without spaces between words (Chinese, Japanese, Thai, Lao, Khmer, Burmese) have no beginnings to mark. */
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
/** Signs that can't be seen and stand inside a word: soft hyphens, joiners and spaces without a width. */
const UNSEEN = /^[\u00ad\u200b-\u200d\u2060]+$/;
/** A word, or each half of "well-known". Numbers are read whole. */
const WORD = /[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}\u00ad\u200b-\u200d\u2060]*[\p{L}\p{M}\p{N}])?(?:['’][\p{L}\p{M}]+(?:[\u00ad\u200b-\u200d\u2060]+[\p{L}\p{M}]+)*)*/gu;
/** Signs that join a letter to the next one in Indian scripts: "स्" is only half of "स्त". */
const JOINS = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0c4d\u0ccd\u0d4d\u0dca]\u200d?$/;

/** How many letters of a word stand out. */
export const stressed = (letters: number): number => (letters < 4 ? 1 : Math.round(letters * 0.4));

let cutter: Intl.Segmenter | null = null;
/** A word cut into what people see as letters: "é" and "स्ते" are one each. */
export function letters(word: string): string[] {
  if (/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}'’]*$/u.test(word) && !/\p{M}/u.test(word)) return [...word];
  let parts: string[];
  try { parts = [...(cutter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" })).segment(word)].map((s) => s.segment); }
  catch { parts = word.match(/\P{M}\p{M}*/gu) ?? [...word]; }
  return parts.reduce<string[]>((out, p) => { if (out.length && (UNSEEN.test(p) || JOINS.test(out[out.length - 1]))) out[out.length - 1] += p; else out.push(p); return out; }, []);
}

/** The beginning of every word in a text. */
export function beginnings(text: string): Place[] {
  const out: Place[] = [];
  for (const m of text.matchAll(WORD)) {
    const word = m[0], from = m.index;
    if (/^\p{N}/u.test(word) || UNSPACED.test(word)) continue;
    const parts = letters(word);
    out.push([from, from + parts.slice(0, stressed(parts.length)).join("").length]);
  }
  return out;
}
