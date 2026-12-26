// "This part": what someone means when they ask for help without selecting anything. The words that came with the
// command, else the selected ones, else the paragraph being read: the one being heard or marked, or the one about a
// third of the way down the window, where most people's eyes are.
import type { CommandArg } from "../lib/commands";
import type { Place } from "../lib/search";
import type { KitApi, Section } from "./kit";
import type { Reader } from "./reader";
import { PASSAGE_MAX } from "./rescue/ask";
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
  // Just opened and nobody has scrolled: the place they stopped at is the line at the top, not one further down.
  const opened = api.openedAt();
  if (opened !== null) return opened;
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

// ── Tables and code ──
/** What units.ts makes no paragraphs of, so that help in one doesn't go to the paragraph after it. */
export const APART = "table, pre";
export const spanOf = (api: KitApi, el: Element): Place => { const start = api.offsetOf(el, 0); return [start, start + (el.textContent || "").length]; };
const onScreen = (box: DOMRect | undefined) => !box?.height || (box.bottom > 0 && box.top < window.innerHeight);
/** The rows of a table, or the lines of a piece of code: where each is, and whether it is in the window. */
export function rowsOf(api: KitApi, el: Element): { place: Place; seen(): boolean }[] {
  if (el instanceof HTMLTableElement) return [...el.rows].map((row) => ({ place: spanOf(api, row), seen: () => onScreen(row.getBoundingClientRect()) }));
  const [start] = spanOf(api, el);
  return [...(el.textContent || "").matchAll(/[^\n]+/g)].map((m) => {
    const place: Place = [start + m.index, start + m.index + m[0].length];
    return { place, seen: () => onScreen(api.rangeAt(...place)?.getBoundingClientRect?.()) };
  });
}
// ── A row too big to be explained whole ──
// A newsletter is often laid out as a table with all its text in one cell. Such a row is taller than the window or
// longer than a passage: its top may be far off the screen, so it is taken a paragraph at a time.
export const tooBig = (row: Element) => (row.textContent || "").length > PASSAGE_MAX || row.getBoundingClientRect().height > window.innerHeight;
/** What begins a line of its own in a cell. */
const LINE = "p, div, li, blockquote, h1, h2, h3, h4, h5, h6, pre, tr, td, th, dt, dd, figcaption, caption, section, article, center";
/** The paragraphs of a table, or the pieces its line breaks make, without the headings. */
export function piecesIn(api: KitApi, el: Element): Place[] {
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
export const apartOf = (api: KitApi, at: number) => {
  const el = api.rangeAt(at, at + 1)?.startContainer.parentElement?.closest(APART);
  return el && api.root.contains(el) ? el : null;
};
/** Where what is being looked at in one of those ends: with its last row or line in the window, and in a row too big for one passage with the paragraph being read. */
function lookedTo(api: KitApi, el: Element, at: number): number {
  const all = rowsOf(api, el), table = el instanceof HTMLTableElement, mine = all.findIndex((x) => x.place[1] > at);
  if (table && mine >= 0 && tooBig(el.rows[mine])) return piecesIn(api, el).find((p) => p[1] > at)?.[1] ?? at;
  return Math.max(at, ...all.filter((x, i) => i === mine || (x.seen() && !(table && tooBig(el.rows[i])))).map((x) => x.place[1]));
}

/** Everything from here on may still be a surprise: the end of the furthest paragraph read, or of what is looked at in a table or a piece of code. For answers without spoilers. */
export function readSoFar(r: Eyes): number {
  if (!r.api) return 0;
  const at = Math.max(lookingAt(r), r.attention?.steady() ?? 0);
  const block = unitsOf(r.api).blockAt(at);
  if (block && block.start <= at && at < block.end) return block.end;
  // In a table or a piece of code the block found is the one after it, which hasn't been reached.
  const el = apartOf(r.api, at);
  if (el) return lookedTo(r.api, el, at);
  const reached = block && !r.api.text().slice(at, block.start).trim();
  return Math.max(at, reached ? block.end : 0);
}
