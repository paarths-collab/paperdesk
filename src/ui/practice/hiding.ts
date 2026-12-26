// Choosing which words of a sentence to hide by tapping them, so nobody has to type brackets: the sentence as words that
// are hidden or not, and back to the way a gap card is kept ("Psychologists call this the {{testing effect}}.").
import { fillGap, hasGap } from "../../lib/recall";
import { words } from "../../lib/sentences";
import { gapPieces } from "./grade";

export interface Hiding { text: string; /** Which words are hidden, by their number in the sentence. */ hidden: ReadonlySet<number> }

export function hidingFrom(front: string): Hiding {
  const text = fillGap(front), gaps: [number, number][] = [];
  let at = 0;
  for (const p of gapPieces(front)) {
    const s = "gap" in p ? p.gap : p.text;
    if ("gap" in p) gaps.push([at, at + s.length]);
    at += s.length;
  }
  return { text, hidden: new Set(words(text).flatMap(([a, b], i) => (gaps.some(([x, y]) => a < y && b > x) ? [i] : []))) };
}

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** A stretch without the signs around it ("effect." is "effect"), unless it is nothing but signs. */
function core(text: string, a: number, b: number): [number, number] {
  if (LETTER.test(text.slice(a, b))) { while (!LETTER.test(text[a])) a++; while (!LETTER.test(text[b - 1])) b--; }
  return [a, b];
}
/** The sentence with its hidden words marked. Neighbours on one line make one gap, and a full stop or a comma after them stays in sight. */
export function frontOf({ text, hidden }: Hiding): string {
  const ws = words(text);
  let out = "", from = 0;
  for (let i = 0; i < ws.length; i++) {
    if (!hidden.has(i)) continue;
    const start = ws[i][0];
    while (hidden.has(i + 1) && i + 1 < ws.length && !text.slice(ws[i][1], ws[i + 1][0]).includes("\n")) i++;
    const [a, b] = core(text, start, ws[i][1]);
    out += `${text.slice(from, a)}{{${text.slice(a, b)}}}`;
    from = b;
  }
  return out + text.slice(from);
}
export const gapAnswer = (h: Hiding) => gapPieces(frontOf(h)).flatMap((p) => ("gap" in p ? [p.gap] : [])).join(", ");

export function toggled({ text, hidden }: Hiding, i: number): Hiding {
  const next = new Set(hidden);
  if (!next.delete(i)) next.add(i);
  return { text, hidden: next };
}
/** The sentence after someone typed in it: hidden words stay hidden, also when others came before them. */
export function retyped(h: Hiding, next: string): Hiding {
  if (hasGap(next)) return hidingFrom(next); // someone who knows the brackets
  const cut = (s: string) => words(s).map(([a, b]) => s.slice(...core(s, a, b))), was = cut(h.text), is = cut(next), short = Math.min(was.length, is.length);
  let head = 0, tail = 0;
  while (head < short && was[head] === is[head]) head++;
  while (tail < short - head && was.at(-1 - tail) === is.at(-1 - tail)) tail++;
  const more = is.length - was.length, hidden = new Set<number>();
  for (const i of h.hidden) if (i < head || (!more && i < was.length)) hidden.add(i); else if (i >= was.length - tail) hidden.add(i + more);
  return { text: next, hidden };
}
