import type { Attention } from "../attention";
import { countWords, type KitApi } from "../kit";
import { unitsOf } from "../units";

/** Long chapters and heading-free books need a stopping point too. Require
 * sustained forward reading and end at a paragraph the reader has passed. */
export function watchParagraphs(api: KitApi, attention: Attention, ready: (from: number, end: number) => void) {
  let start = -1, previous = 0, ticks = 0, held = 0;
  return attention.on(() => {
    const at = attention.here();
    const reset = () => { start = previous = at; ticks = held = 0; };
    if (start < 0 || at < previous || at - previous > 8000) return reset();
    held++;
    ticks++;
    if (at === previous) return;
    const moved = countWords(api.text().slice(previous, at));
    if (moved > Math.max(55, held * 12)) return reset();
    previous = at; held = 0;
    if (ticks < 240 || at - start < 600) return;
    const section = api.sections().find(s => s.start <= at && at < s.end);
    if (!section || section.start > start) return reset();
    const units = unitsOf(api), here = units.blockAt(at);
    const end = here && units.blocks[here.index - 1]?.end;
    if (!end || end > at || end <= start || countWords(api.text().slice(start, end)) < 300) return;
    ready(start, end);
    reset();
  });
}
