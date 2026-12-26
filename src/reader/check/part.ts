// What a check is about: the words someone selected, the part they just read, everything so far, or their highlights.
// Its text is put together with a paragraph to a line (the item's own text runs on from one to the next), and with the
// way back to places in the item. Nothing from beyond what was read is in it, so no question gives anything away.
import type { CommandArg } from "../../lib/commands";
import type { Place } from "../../lib/search";
import { firstWhere } from "../../lib/values";
import { countWords, type EngineHighlight, type KitApi } from "../kit";
import { justRead, lookingAt, readSoFar, selected, sectionHere, type Here } from "../passage";
import type { Reader } from "../reader";
import { unitsOf } from "../units";

export type PartKind = "picked" | "here" | "all" | "marks";
export interface Part {
  kind: PartKind;
  /** What it is called on the screen. */
  name: string;
  /** The heading it is under ("" when there is none, or more than one). */
  title: string;
  /** From where to where it goes in the item. */
  start: number;
  end: number;
  /** Its paragraphs, one to a line. */
  text: string;
  /** A place in `text` as a place in the item. */
  back(p: Place): Place;
}
/** A part to choose; its text is only put together once it is chosen. */
export interface Choice extends Pick<Part, "kind" | "name" | "start" | "end"> { make(): Part }

type Eyes = Pick<Reader, "api" | "attention" | "doc">;
/** Where someone was when they asked, noted before a window covers the page. */
export interface Spot {
  at: number;
  /** How far they have read. */
  upTo: number;
  /** The words they had selected. */
  picked: Place | null;
  /** The item was only just opened, at its first lines. */
  fresh: boolean;
}

/** About as much as fits in the mind at once: the last three pages or so of a long chapter. */
const WORDS = 700;
/** With fewer words than this a section has only just begun: the one before it is what was just read. */
const LITTLE = 60;
/** So much of a long book is looked at (and sent) at most, from this many places in it. */
const MOST = 35_000, STOPS = 5;
/** A few words picked on the way are no part to ask about. */
const FEWEST_PICKED = 8;
/** Someone who has looked at the first page for this long has read some of it. */
const LOOKED_MS = 20_000, HEARD_MS = 10_000;

const quoted = (title: string) => `“${title}”`;

export function spotNow(r: Eyes, arg: CommandArg = {}): Spot {
  const api = r.api!, { attention, doc } = r, exact = attention?.exact() ?? null, tall = document.documentElement.scrollHeight;
  // At the bottom of the page (or when all of it fits on the screen) the last words are there to be read as well.
  const atEnd = (tall > 0 && window.innerHeight >= tall - 2) || api.progress >= 0.995;
  const at = arg.offset ?? (atEnd && exact === null ? Math.max(0, api.text().trimEnd().length - 1) : lookingAt(r));
  const sel = arg.offset === undefined ? selected(api) : null;
  const picked: Place | null = arg.offset !== undefined && arg.end !== undefined && arg.end > arg.offset ? [arg.offset, arg.end] : sel ? [sel.start, sel.end] : null;
  const moved = window.scrollY > 80 || atEnd || ((exact ?? arg.offset ?? 0) >= (unitsOf(api).blocks[0]?.end ?? 0));
  const looked = !!attention && (attention.steady() !== null || attention.read.ms >= LOOKED_MS || attention.heard.ms >= HEARD_MS);
  return {
    at, picked: picked && countWords(api.text().slice(...picked)) >= FEWEST_PICKED ? picked : null, fresh: !moved && !looked,
    upTo: doc.done ? api.text().length : Math.max(readSoFar(r), unitsOf(api).blockAt(at)?.end ?? 0),
  };
}

/** Pieces of the item, one to a line, and the way from a place in them back to the item. */
function gather(pieces: { at: number; words: string }[]): Pick<Part, "text" | "back"> {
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
/** The paragraphs of these stretches (only those are walked through, also in a long book). */
function linesOf(api: KitApi, spans: readonly Place[]): Pick<Part, "text" | "back"> {
  const all = api.text(), units = unitsOf(api);
  return gather(spans.flatMap(([from, to]) => {
    const out: { at: number; words: string }[] = [];
    for (let b = units.blockAt(from); b && b.start < to; b = units.blocks[b.index + 1] ?? null) { const at = Math.max(from, b.start); out.push({ at, words: all.slice(at, Math.min(to, b.end)) }); }
    return out;
  }));
}

/** The part just read. When a section has only just begun, that is the one before it; a very short one that is over goes together with what came before. */
function justNow(r: Eyes, at: number): Here | null {
  const here = justRead(r, WORDS, at), short = (p: Here) => countWords(p.text) < LITTLE;
  if (!here || !short(here) || !here.start) return here;
  const over = !r.api!.text().slice(here.end, sectionHere(r, at)?.end).trim();
  let start = here.start;
  for (let k = 0; k < 6 && start > 0; k++) {
    const before = justRead(r, WORDS, start - 1);
    if (!before || before.start >= start) break;
    if (!k && !over && !short(before)) return before;
    start = before.start;
    if (countWords(r.api!.text().slice(start, here.end)) >= LITTLE) break;
  }
  return { ...here, start, text: r.api!.text().slice(start, here.end), section: "" };
}

/** Everything up to a place. Of a long book a few pages from several places in it, the last ones just read. */
export function soFar(api: KitApi, end: number): Place[] {
  if (end <= MOST) return [[0, end]];
  const size = MOST / STOPS, last = STOPS - 1;
  const starts = Array.from({ length: STOPS }, (_, i) => {
    const near = Math.round(((end - size) * i) / last), start = unitsOf(api).blockAt(near)?.start ?? near;
    return near - start < size / 4 ? start : near; // where a paragraph begins, unless that is far back
  });
  return starts.map((from, i): Place => [from, i < last ? Math.min(from + size, starts[i + 1]) : end]);
}

/** The highlights that are in the text, in reading order. */
export function marksIn(api: KitApi): (EngineHighlight & { _pos: Place })[] {
  // (Where the browser can't draw them, the engine hasn't looked for their places yet.)
  for (const h of api.highlights) if (h._pos === undefined) api.rangeOf(h);
  return api.highlights.filter((h): h is EngineHighlight & { _pos: Place } => !!h._pos && !h.deleted);
}
function marks(api: KitApi, list: ReturnType<typeof marksIn>, name: string): Part {
  let room = MOST;
  const pieces = list.filter((h) => (room -= h.text.length) > 0).map((h) => ({ at: h._pos[0], words: api.text().slice(...h._pos) }));
  return { kind: "marks", name, title: "", start: list[0]._pos[0], end: list[list.length - 1]._pos[1], ...gather(pieces) };
}

export const partOf = (api: KitApi, kind: PartKind, name: string, spans: Place[], title = ""): Part =>
  ({ kind, name, title, start: spans[0][0], end: spans[spans.length - 1][1], ...linesOf(api, spans) });

/** What someone can be asked about now, the most likely first. Never empty while the item has text. */
export function choicesFor(r: Eyes, spot: Spot): Choice[] {
  const api = r.api!, out: Choice[] = [], list = marksIn(api), here = justNow(r, spot.at);
  const add = (kind: PartKind, name: string, spans: Place[], title = "") => out.push({ kind, name, start: spans[0][0], end: spans[spans.length - 1][1], make: () => partOf(api, kind, name, spans, title) });
  const all = () => add("all", r.doc.done ? "All of it" : "Everything so far", soFar(api, spot.upTo));
  if (spot.picked) add("picked", "The words you selected", [spot.picked], sectionHere(r, spot.picked[0])?.el ? sectionHere(r, spot.picked[0])!.title : "");
  // Opened again after it was finished: then the whole of it is what there is to remember.
  const again = spot.fresh && r.doc.done;
  if (again) all();
  if (here) add("here", !here.section ? "What you just read" : here.start > (sectionHere(r, here.start)?.start ?? 0) ? `The last pages of ${quoted(here.section)}` : quoted(here.section), [[here.start, here.end]], here.section);
  if (!again && !(here && here.start === 0 && here.end >= spot.upTo)) all();
  if (list.length) { const name = list.length > 1 ? `Your ${list.length} highlights` : "Your highlight"; out.push({ kind: "marks", name, start: list[0]._pos[0], end: list[list.length - 1]._pos[1], make: () => marks(api, list, name) }); }
  return out;
}
