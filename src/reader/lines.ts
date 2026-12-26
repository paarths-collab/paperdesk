// Stretches of the item with a paragraph to a line (its own text runs on from one paragraph to the next), and the way
// from a place in them back to the item.
import type { Place } from "../lib/search";
import { firstWhere } from "../lib/values";
import type { KitApi } from "./kit";
import { unitsOf } from "./units";

export interface Lines {
  text: string;
  /** A place in `text` as a place in the item. */
  back(p: Place): Place;
}

/** Pieces of the item, one to a line. */
export function gather(pieces: readonly { at: number; words: string }[]): Lines {
  const from: number[] = [], to: number[] = [];
  let text = "";
  for (const { at, words } of pieces) {
    if (!words.trim()) continue;
    from.push(text.length); to.push(at);
    text += `${words.replace(/\s/g, " ")}\n`;
  }
  const back = (o: number) => { const i = Math.max(0, firstWhere(0, from.length, (k) => from[k] > o) - 1); return to[i] + o - from[i]; };
  return { text, back: ([a, b]) => [back(a), back(Math.max(a, b - 1)) + 1] };
}

/** The paragraphs of these stretches, and the headings if wanted. Only those are walked through, also in a long book. */
export function linesOf(api: KitApi, spans: readonly Place[], headings = true): Lines {
  const all = api.text(), units = unitsOf(api);
  return gather(spans.flatMap(([from, to]) => {
    const out: { at: number; words: string }[] = [];
    for (let b = units.blockAt(from); b && b.start < to; b = units.blocks[b.index + 1] ?? null) {
      const at = Math.max(from, b.start), end = Math.min(to, b.end);
      if (end > at && (headings || !b.heading)) out.push({ at, words: all.slice(at, end) });
    }
    return out;
  }));
}
