// "This part", for its main points: the section someone is in, or the one they have just finished, as far as they have
// read it. A long text without headings has no sections: there it is the pages just read.
import { countWords, type KitApi } from "../kit";
import { linesOf, type Lines } from "../lines";
import { unitsOf } from "../units";

export interface ThisPart extends Lines {
  start: number;
  /** How far of it has been read. */
  end: number;
  /** The heading ("" when it has none). */
  title: string;
  /** What it is, in a few words. */
  name: string;
}
/** A section that has only just begun is not yet "this part": the one before it is. */
const LITTLE = 120;
/** About the last five pages. */
const PAGES = 12_000;

/** `upTo`: nothing from here on has been read. `offset`: a part picked by hand, in the contents. */
export function thisPart(api: KitApi, at: number, upTo: number, offset?: number): ThisPart {
  const all = api.sections(), length = api.text().length;
  const make = (start: number, end: number, title: string, name: string): ThisPart => ({ start, end, title, name, ...linesOf(api, [[start, end]], false) });
  if (all.length < 2 && !all[0]?.el) {
    const whole = upTo <= PAGES, start = whole ? 0 : unitsOf(api).blockAt(upTo - PAGES)?.start ?? 0;
    return make(start, Math.min(upTo, length), "", whole ? "What you’ve read" : "The pages you just read");
  }
  const found = (to: number) => Math.max(0, all.findLastIndex((s) => s.start <= to));
  let i = found(offset ?? at), before = false;
  if (offset === undefined && i > 0 && countWords(api.text().slice(all[i].start, Math.min(all[i].end, upTo))) < LITTLE) { i--; before = true; }
  const s = all[i], end = Math.max(s.start, Math.min(s.end, upTo)), title = s.el ? s.title : "";
  const where = offset !== undefined && found(at) !== i ? "" : before ? "the part you just finished" : end < s.end - 2 ? "as far as you’ve read" : "the part you’re in";
  return make(s.start, end, title, [title ? `“${title}”` : "The beginning", where].filter(Boolean).join(", "));
}
