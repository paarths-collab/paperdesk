// The moment someone asks for help: what it is about, and how far they have read. It is written down before anything
// covers the page, because afterwards neither the selected words nor the line being read can be told any more.
import { pieceAround } from "../../lib/aiContext";
import type { CommandArg } from "../../lib/commands";
import type { Place } from "../../lib/search";
import type { Highlight } from "../../lib/types";
import type { KitApi } from "../kit";
import { wordsOf } from "../../lib/words";
import { justRead, lookingAt, passageHere, readSoFar, sectionHere, selected, type Here } from "../passage";
import type { Reader } from "../reader";
import { unitsOf, type Block } from "../units";
import { PASSAGE_MAX } from "./ask";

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

/** A passage as it is read: paragraphs, rows and lines on lines of their own, cells parted. */
const passageOf = (api: KitApi, p: Here): Here => ({ ...p, text: wordsOf(api.root, p.start, p.end).trim() || p.text });
const whole = (api: KitApi, b: Block): Here | null => { const p = passageHere({ api, attention: null }, { offset: b.start, end: b.end }); return p?.text ? passageOf(api, p) : null; };

// ── Tables and code ──
/** What units.ts makes no paragraphs of, so that help in one doesn't go to the paragraph after it. */
const APART = "table, pre";
const spanOf = (api: KitApi, el: Element): Place => { const start = api.offsetOf(el, 0); return [start, start + (el.textContent || "").length]; };
const onScreen = (box: DOMRect | undefined) => !box?.height || (box.bottom > 0 && box.top < window.innerHeight);
/** The rows of a table, or the lines of a piece of code: where each is, and whether it is in the window. */
function rowsOf(api: KitApi, el: Element): { place: Place; seen(): boolean }[] {
  if (el instanceof HTMLTableElement) return [...el.rows].map((row) => ({ place: spanOf(api, row), seen: () => onScreen(row.getBoundingClientRect()) }));
  const [start] = spanOf(api, el);
  return [...(el.textContent || "").matchAll(/[^\n]+/g)].map((m) => {
    const place: Place = [start + m.index, start + m.index + m[0].length];
    return { place, seen: () => onScreen(api.rangeAt(...place)?.getBoundingClientRect?.()) };
  });
}
const sectionAt = (api: KitApi, at: number) => api.sections().find((s) => s.start <= at && s.end > at && s.el)?.title ?? "";

// ── A row too big to be explained whole ──
// A newsletter is often laid out as a table with all its text in one cell. Such a row is taller than the window or
// longer than a passage: its top may be far off the screen, so it is taken a paragraph at a time.
const tooBig = (row: Element) => (row.textContent || "").length > PASSAGE_MAX || row.getBoundingClientRect().height > window.innerHeight;
const isLayout = (el: Element): el is HTMLTableElement => el instanceof HTMLTableElement && [...el.rows].some(tooBig);
/** What begins a line of its own in a cell. */
const LINE = "p, div, li, blockquote, h1, h2, h3, h4, h5, h6, pre, tr, td, th, dt, dd, figcaption, caption, section, article, center";
/** The paragraphs of a table, or the pieces its line breaks make, without the headings. */
function piecesIn(api: KitApi, el: Element): Place[] {
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), out: { place: Place; block: Element }[] = [];
  let broke = true;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeType === 1) { broke ||= (n as Element).tagName === "BR"; continue; }
    const { data, parentElement } = n as Text;
    if (!data.trim()) continue;
    const block = parentElement!.closest(LINE) ?? el, start = api.offsetOf(n, 0), last = out[out.length - 1];
    if (broke || last.block !== block) out.push({ place: [start, start + data.length], block });
    else last.place[1] = start + data.length;
    broke = false;
  }
  return out.filter((x) => !/^H\d$/.test(x.block.tagName)).map((x) => x.place);
}
/** One of those as a passage, or of a very long one the part around `at`. */
function pieceOf(api: KitApi, [from, to]: Place, at: number): Here | null {
  const p = pieceAround(api.text().slice(from, to), at - from, PASSAGE_MAX), start = from + p.start, end = from + p.end;
  const text = wordsOf(api.root, start, end).trim();
  return text ? { start, end, text, section: sectionAt(api, start) } : null;
}
const rowAt = (api: KitApi, el: Element, at: number) =>
  el instanceof HTMLTableElement ? [...el.rows].find((row) => { const [a, b] = spanOf(api, row); return a <= at && at < b; }) : undefined;

/** A table or a piece of code as a passage: all of it, or of the one in the window the rows that can be seen. */
function setApart(api: KitApi, el: Element, inView: boolean): Here | null {
  const table = el instanceof HTMLTableElement;
  // A row too big for one passage doesn't come along just because its end can still be seen.
  const all = rowsOf(api, el), seen = inView ? all.filter((x, i) => x.seen() && !(table && tooBig(el.rows[i]))) : [], rows = seen.length ? seen : all;
  if (!rows.length) return null;
  const start = rows[0].place[0], end = Math.min(rows[rows.length - 1].place[1], start + PASSAGE_MAX);
  // The headings of the columns go along, however far down the table they are.
  const head = table && el.rows[0]?.querySelector("th") && spanOf(api, el.rows[0]);
  const text = [head && head[1] <= start ? wordsOf(api.root, ...head) : "", wordsOf(api.root, start, end)].join("\n").trim();
  return text ? { start, end, text, section: sectionAt(api, start), what: table ? "table" : "code" } : null;
}
const apartOf = (api: KitApi, at: number) => {
  const el = api.rangeAt(at, at + 1)?.startContainer.parentElement?.closest(APART);
  return el && api.root.contains(el) ? el : null;
};
/** The outermost table around a place that has such a row. */
function layoutOf(api: KitApi, at: number): HTMLTableElement | null {
  let out: HTMLTableElement | null = null;
  for (let el = apartOf(api, at); el && api.root.contains(el); el = el.parentElement!.closest(APART)) if (isLayout(el)) out = el;
  return out;
}
function apartAt(api: KitApi, at: number): Here | null {
  const el = apartOf(api, at);
  if (!el) return null;
  const row = rowAt(api, el, at);
  if (!row || !tooBig(row)) return setApart(api, el, true);
  const pieces = piecesIn(api, el), here = pieces.find((p) => p[1] > at) ?? pieces[pieces.length - 1];
  return here ? pieceOf(api, here, at) : null;
}

/** Null when there is no text to help with. `held` are words that were selected when the button was pressed (some browsers let go of them then). */
export function momentOf(r: Eyes, arg: CommandArg = {}, held: Here | null = null): Moment | null {
  const { api } = r;
  if (!api) return null;
  const units = unitsOf(api), at = lookingAt(r), given = arg.offset !== undefined && arg.end !== undefined && arg.end > arg.offset;
  const mine = given ? passageHere(r, arg) : arg.offset === undefined ? selected(api) ?? held : null;
  const block = units.blockAt(arg.offset ?? at), passage = mine?.text ? passageOf(api, mine) : apartAt(api, arg.offset ?? at) ?? (block && whole(api, paragraphFrom(units, block)));
  if (!passage) return null;
  // They are looking at what they ask about, so the paragraph it ends in has been read, also low in the window.
  const last = units.blockAt(Math.max(0, passage.end - 1)), seen = last && last.start < passage.end ? Math.max(last.end, passage.end) : passage.end;
  return { at, upTo: Math.max(readSoFar(r), seen), passage, picked: !!mine?.text };
}

/** The paragraph (or table, or code) before or after a passage, or null at the ends of the text. */
export function besides(api: KitApi, p: Here, by: 1 | -1): Here | null {
  // Inside a table with a row that is too big, on to the next paragraph of that table.
  const around = layoutOf(api, p.start);
  if (around) {
    const pieces = piecesIn(api, around), to = by > 0 ? pieces.find((x) => x[0] >= p.end) : pieces.filter((x) => x[1] <= p.start).pop();
    // A very long one is gone through a part at a time.
    const within = pieces.find((x) => x[0] <= p.start && x[1] >= p.end);
    if (within && (by > 0 ? within[1] > p.end : within[0] < p.start)) return pieceOf(api, within, by > 0 ? p.end + PASSAGE_MAX / 2 : p.start - PASSAGE_MAX / 2);
    if (to) return pieceOf(api, to, by > 0 ? to[0] : to[1]);
  }
  const { blocks } = unitsOf(api), beyond = ([a, b]: Place) => (by > 0 ? a >= p.end : b <= p.start), nearer = (a: number, b: number) => (by > 0 ? a < b : a > b);
  const block = (by > 0 ? blocks : [...blocks].reverse()).find((b) => isText(b) && beyond([b.start, b.end]));
  const aside = [...api.root.querySelectorAll(APART)].filter((el) => !el.parentElement!.closest(APART) && !blocks.some((b) => b.el.contains(el)) && el.textContent!.trim());
  if (by < 0) aside.reverse();
  const el = aside.find((x) => beyond(spanOf(api, x)));
  if (el && (!block || nearer(spanOf(api, el)[0], block.start))) {
    if (!isLayout(el)) return setApart(api, el, false);
    const pieces = piecesIn(api, el), to = by > 0 ? pieces[0] : pieces[pieces.length - 1];
    return to ? pieceOf(api, to, by > 0 ? to[0] : to[1]) : null;
  }
  return block ? whole(api, block) : null;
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
