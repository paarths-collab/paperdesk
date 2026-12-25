// The moment someone asks for help: what it is about, and how far they have read. It is written down before anything
// covers the page, because afterwards neither the selected words nor the line being read can be told any more.
import type { CommandArg } from "../../lib/commands";
import type { Place } from "../../lib/search";
import type { Highlight } from "../../lib/types";
import type { KitApi } from "../kit";
import { justRead, lookingAt, passageHere, readSoFar, sectionHere, selected, type Here } from "../passage";
import type { Reader } from "../reader";
import { unitsOf, type Block } from "../units";
import { linesOf } from "./pieces";

type Eyes = Pick<Reader, "api" | "attention">;
export interface Moment {
  /** The place being read. */
  at: number;
  /** What comes from here on hasn't been read yet, so nothing of it may be given away. */
  upTo: number;
  passage: Here;
  /** They picked these words themselves: selected them, or pressed a button on them. */
  picked: boolean;
}

const isText = (b: Block) => !b.heading && b.end > b.start;
/** The nearest paragraph from this block on, or else before it. A heading alone gives nothing to explain. */
function paragraphFrom({ blocks }: { blocks: Block[] }, from: Block): Block {
  for (let i = from.index; i < blocks.length; i++) if (isText(blocks[i])) return blocks[i];
  for (let i = from.index; i >= 0; i--) if (isText(blocks[i])) return blocks[i];
  return from;
}

/** A passage with its paragraphs on lines of their own (words selected in a table or a caption have none). */
const passageOf = (api: KitApi, p: Here): Here => ({ ...p, text: linesOf(api, p.start, p.end, true).text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim() || p.text });
const whole = (api: KitApi, b: Block): Here | null => { const p = passageHere({ api, attention: null }, { offset: b.start, end: b.end }); return p?.text ? passageOf(api, p) : null; };

/** Null when there is no text to help with. `held` are words that were selected when the button was pressed (some browsers let go of them then). */
export function momentOf(r: Eyes, arg: CommandArg = {}, held: Here | null = null): Moment | null {
  const { api } = r;
  if (!api) return null;
  const units = unitsOf(api), at = lookingAt(r), given = arg.offset !== undefined && arg.end !== undefined && arg.end > arg.offset;
  const mine = given ? passageHere(r, arg) : arg.offset === undefined ? selected(api) ?? held : null;
  const block = units.blockAt(arg.offset ?? at), passage = mine?.text ? passageOf(api, mine) : block && whole(api, paragraphFrom(units, block));
  return passage && { at, upTo: readSoFar(r), passage, picked: !!mine?.text };
}

/** The paragraph before or after a passage, or null at the ends of the text. */
export function besides(api: KitApi, p: Here, by: 1 | -1): Here | null {
  const units = unitsOf(api), from = units.blockAt(by > 0 ? Math.max(p.start, p.end - 1) : p.start);
  for (let b = from && units.blocks[from.index + by]; b; b = units.blocks[b.index + by]) if (isText(b)) return whole(api, b);
  return null;
}

/** Lights a passage up for a moment, without moving the page. */
export function showPlace(api: KitApi, p: Here): void {
  const range = api.rangeAt(p.start, p.end), anchor = range && api.anchorFrom(range);
  if (anchor) api.flash(anchor as Highlight);
}

// ── The way back ──
export interface WayBack {
  place: Place;
  /** How it was found: they read steadily up to there, a section starts there, or it is just a bit further up. */
  why: "steady" | "start" | "up";
  /** The heading it is under. */
  section: string;
}
/** About a minute of reading. */
const A_BIT = 250;
const under = (api: KitApi, at: number) => { const s = sectionHere({ api, attention: null }, at); return s?.el ? s.title : ""; };
const wayTo = (api: KitApi, b: Block, why: WayBack["why"]): WayBack => ({ place: [b.start, b.end], why, section: under(api, b.start) });

/** Where to take someone who lost the thread: always somewhere before the paragraph they are on, unless a section starts with it. */
export function wayBack(r: Eyes, at: number): WayBack | null {
  const { api } = r;
  if (!api) return null;
  const units = unitsOf(api), now = units.blockAt(at), steady = r.attention?.steady() ?? null;
  if (!now) return null;
  // While it is read aloud, the "steady" place is simply where the voice is.
  if (steady !== null && !api.narrator.state().playing) {
    const b = paragraphFrom(units, units.blockAt(steady)!);
    if (b.index < now.index) return wayTo(api, b, "steady");
  }
  const from = justRead(r, A_BIT, at)?.start ?? 0, start = sectionHere(r, at)?.start ?? 0;
  return wayTo(api, paragraphFrom(units, units.blockAt(from)!), from <= start ? "start" : "up");
}
/** Further back still: the start of that section, then of the one before it. Null at the very beginning. */
export function furtherBack(api: KitApi, from: number): WayBack | null {
  const units = unitsOf(api), starts = api.sections().map((s) => paragraphFrom(units, units.blockAt(s.start)!)), b = starts.filter((x) => x.start < from).pop();
  return b ? wayTo(api, b, "start") : null;
}
/** What to say on arriving there. */
export const backWords = ({ why, section }: WayBack): string =>
  why === "steady" ? "You were reading steadily up to here." : why === "up" ? "This is about a minute further up." : section ? `“${section}” starts here.` : "This is the beginning.";
