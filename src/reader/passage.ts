// "This part": what someone means when they ask for help without selecting anything. The words that came with the
// command, else the selected ones, else the paragraph being read: the one being heard or marked, or the one about a
// third of the way down the window, where most people's eyes are.
import type { CommandArg } from "../lib/commands";
import type { Place } from "../lib/search";
import type { KitApi, Section } from "./kit";
import type { Reader } from "./reader";
import { unitsOf, type UnitKind } from "./units";

export interface Here {
  start: number; end: number; text: string;
  /** The heading it is under ("" before the first one). */
  section: string;
  /** Taken from a table or a piece of code, which are no paragraphs. */
  what?: "table" | "code";
}
type Eyes = Pick<Reader, "api" | "attention">;

const here = (api: KitApi, [start, end]: Place): Here => ({ start, end, text: api.text().slice(start, end).trim(), section: api.sections().find((s) => s.start <= start && s.end > start && s.el)?.title ?? "" });

/** The words selected in the article, or null. */
export function selected(api: KitApi): Here | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !api.root.contains(sel.anchorNode)) return null;
  const a = api.anchorFrom(sel.getRangeAt(0));
  return a && here(api, [a.start, a.end]);
}

/** The place in the text someone is most likely looking at. */
export function lookingAt({ api, attention }: Eyes): number {
  if (!api) return 0;
  const exact = attention?.exact();
  if (exact != null) return exact;
  const box = api.root.getBoundingClientRect(), x = Math.max(0, Math.min(window.innerWidth - 1, box.left + Math.min(box.width / 2, 300)));
  // Lower towards the end, where the page can't scroll the last lines up any more.
  const y = window.innerHeight * (0.3 + 0.4 * Math.min(1, api.progress || 0));
  for (let d = 0; d < window.innerHeight * 0.4; d += 24) for (const at of [y + d, y - d]) {
    if (at < 60 || at > window.innerHeight) continue;
    const offset = api.textAt(x, at);
    if (offset >= 0) return offset;
  }
  // The text ends high up in the window: the last words are the nearest to where the eyes are.
  if (box.height && box.bottom < y) return Math.max(0, api.text().trimEnd().length - 1);
  return api.position().offset;
}

/** What a request for help is about. Null only when the item has no text. */
export function passageHere(r: Eyes, arg: CommandArg = {}, kind: UnitKind = "paragraph"): Here | null {
  const { api } = r;
  if (!api) return null;
  if (arg.offset !== undefined && arg.end !== undefined && arg.end > arg.offset) return here(api, [arg.offset, arg.end]);
  const sel = arg.offset === undefined ? selected(api) : null;
  if (sel) return sel;
  const u = unitsOf(api).at(arg.offset ?? lookingAt(r), kind);
  return u && here(api, u);
}

/** The section being read. */
export function sectionHere(r: Eyes, at = lookingAt(r)): Section | null {
  const all = r.api?.sections() ?? [];
  return all.find((s) => s.start <= at && s.end > at) ?? all[all.length - 1] ?? null;
}

/** About a word's length with its space, for "the last few hundred words" without counting them. */
const LETTERS = 6;
/** The part just read: from the start of the section (or, in a long one, about `words` words back) to the end of the paragraph being read. */
export function justRead(r: Eyes, words = 700, at = lookingAt(r)): Here | null {
  const { api } = r, s = sectionHere(r, at);
  if (!api || !s) return null;
  const units = unitsOf(api), block = units.blockAt(at), end = Math.min(s.end, block?.end ?? s.end);
  const from = Math.max(s.start, end - words * LETTERS), first = from > s.start ? units.blockAt(from) : null;
  return here(api, [first ? Math.min(first.start, end) : s.start, end]);
}

/** Everything from here on may still be a surprise: the end of the furthest paragraph read. For answers without spoilers. */
export function readSoFar(r: Eyes): number {
  if (!r.api) return 0;
  const at = Math.max(lookingAt(r), r.attention?.steady() ?? 0);
  const block = unitsOf(r.api).blockAt(at);
  // In a table or a piece of code the block found is the one after it, which hasn't been reached.
  const reached = block && (block.start <= at || !r.api.text().slice(at, block.start).trim());
  return Math.max(at, reached ? block.end : 0);
}
