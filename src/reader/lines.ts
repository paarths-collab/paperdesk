// Stretches of the item with a paragraph to a line (its own text runs on from one paragraph to the next), and the way
// from a place in them back to the item.
import type { Place } from "../lib/search";
import { firstWhere } from "../lib/values";
import { written, type Written } from "./formulas";
import type { KitApi } from "./kit";
import { unitsOf } from "./units";

export interface Lines {
  text: string;
  /** A place in `text` as a place in the item. */
  back(p: Place): Place;
}

/** Pieces of the item, one to a line. */
export function gather(pieces: readonly Written[]): Lines {
  const from: number[] = [], to: Written[] = [];
  let text = "";
  for (const piece of pieces) {
    const { words } = piece;
    if (!words.trim()) continue;
    from.push(text.length); to.push(piece);
    text += `${words.replace(/\s/g, " ")}\n`;
  }
  const back = (o: number) => { const i = Math.max(0, firstWhere(0, from.length, (k) => from[k] > o) - 1); const n = o - from[i]; return to[i].at + (to[i].back?.(n) ?? n); };
  return { text, back: ([a, b]) => [back(a), back(Math.max(a, b - 1)) + 1] };
}

/** The paragraphs of these stretches, and the headings if wanted. Only those are walked through, also in a long book. */
export function linesOf(api: KitApi, spans: readonly Place[], headings = true): Lines {
  const units = unitsOf(api);
  return gather(spans.flatMap(([from, to]) => {
    const out: Written[] = [];
    for (let b = units.blockAt(from); b && b.start < to; b = units.blocks[b.index + 1] ?? null) {
      const at = Math.max(from, b.start), end = Math.min(to, b.end);
      if (end > at && (headings || !b.heading)) out.push(written(api, at, end));
    }
    return out;
  }));
}
