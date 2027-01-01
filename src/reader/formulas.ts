// The reader's own text has only a formula's bare letters ("12" for ½). Where words are handed on, to the AI or to a
// card, each formula is written out instead, with the way back to the place in the text.
import { flatFormula } from "../lib/extract/formula";
import { firstWhere } from "../lib/values";
import type { KitApi } from "./kit";

interface Formula { start: number; end: number; el: Element }
const found = new WeakMap<KitApi, { text: string; list: Formula[] }>();

/** Where the formulas are, looked up once for a text. */
function formulas(api: KitApi): Formula[] {
  const text = api.text(), old = found.get(api);
  if (old?.text === text) return old.list;
  const list = [...api.root.querySelectorAll("math")].map((el) => { const start = api.offsetOf(el, 0); return { start, end: start + (el.textContent || "").length, el }; });
  found.set(api, { text, list });
  return list;
}

export interface Written {
  /** Where it starts in the item's text. */
  at: number;
  words: string;
  /** A place in `words`, as a place in the item's text counted from `at`. Left out when the two are the same. */
  back?(o: number): number;
}

/** The text between two places, formulas written out. A formula goes whole when any of it is inside. */
export function written(api: KitApi, from: number, to: number): Written {
  const all = api.text(), list = formulas(api), first = firstWhere(0, list.length, (i) => list[i].end > from);
  if (!(first < list.length && list[first].start < to)) return { at: from, words: all.slice(from, to) };
  /** Where each formula stands in `words`, and in the text (counted from `from`). */
  const cuts: { w: number; size: number; start: number; end: number }[] = [];
  let words = "", at = from;
  for (let i = first; i < list.length && list[i].start < to; i++) {
    const { start, end, el } = list[i], said = flatFormula(el);
    words += all.slice(at, Math.max(at, start));
    cuts.push({ w: words.length, size: said.length, start: start - from, end: end - from });
    words += said;
    at = end;
  }
  words += all.slice(at, Math.max(at, to));
  return {
    at: from, words,
    back(o) {
      const cut = cuts[firstWhere(0, cuts.length, (i) => cuts[i].w > o) - 1];
      if (!cut) return o;
      if (o < cut.w + cut.size) return o === cut.w ? cut.start : cut.end - 1;
      return cut.end + o - cut.w - cut.size;
    },
  };
}
