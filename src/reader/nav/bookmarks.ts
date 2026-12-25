// Marked places: which paragraph a bookmark goes on, finding it again when the text has changed, putting one on
// and taking it away.
import { useMemo } from "react";
import { addBookmark, listBookmarks, removeBookmark, updateBookmark } from "../../lib/study";
import type { Bookmark } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import type { KitApi } from "../kit";
import { lookingAt, selected } from "../passage";
import { useReader, type Reader } from "../reader";
import { unitsOf } from "../units";
import { indexAt, outlineOf } from "./outline";
import { arrived, justGoneTo, setOff } from "./place";

/** A bookmark with where it is in the text now. */
export interface Placed extends Bookmark { at: number }

const SNIPPET = 90;
/** Does a paragraph fill more than half the window (a long one, or large text)? Then its beginning is too far from the words someone means. Counted in letters when it can't be measured. */
function isTall(api: KitApi, start: number, end: number): boolean {
  const from = api.yOf(start), to = api.yOf(Math.max(start, end - 1));
  return from !== null && to !== null && to > from ? to - from > window.innerHeight / 2 : end - start > 700;
}

/** What a bookmark on this place marks: the start of the paragraph (or, in a tall one, of the sentence), its first words exactly as they are in the text (they find it again), and the heading above it. */
function spotFor(api: KitApi, offset: number): { offset: number; end: number; snippet: string; section: string } | null {
  const units = unitsOf(api), block = units.blockAt(offset);
  if (!block) return null;
  const place = units.at(Math.max(offset, block.start), isTall(api, block.start, block.end) ? "sentence" : "paragraph");
  if (!place) return null;
  const [start, end] = place, words = api.text().slice(start, Math.min(end, start + SNIPPET));
  const entries = outlineOf(api), entry = entries[indexAt(entries, start)];
  return { offset: start, end, snippet: end - start > SNIPPET ? words.replace(/\s+\S*$/, "") : words, section: entry?.el ? entry.title : "" };
}

/** Where the bookmarks are in the text now, in reading order. */
export const placed = (api: KitApi, rows: Bookmark[]): Placed[] => rows.map((b) => ({ ...b, at: api.findSpot(b) })).sort((a, b) => a.at - b.at);

const NONE: Bookmark[] = [];
/** This item's bookmarks, as they change. */
export function useBookmarks(): Placed[] {
  const { api, doc } = useReader();
  // A list that can't be read (private browsing without storage) is an empty one: reading goes on.
  const rows = useLive(() => listBookmarks(doc.id).catch(() => NONE), [doc.id], NONE);
  return useMemo(() => (api ? placed(api, rows) : []), [api, rows]);
}

/** The bookmark someone means with "again at the same place": the one in this paragraph or, when the place is only what their eyes are probably on, one that begins a few lines away. */
function sameAs(api: KitApi, list: Placed[], spot: { offset: number; end: number }, byEye: boolean): Placed | undefined {
  const inside = list.find((b) => b.at >= spot.offset && b.at < spot.end);
  if (inside || !byEye) return inside;
  const line = window.scrollY + window.innerHeight * (0.3 + 0.4 * (api.progress || 0));
  const off = (b: Placed) => { const y = api.yOf(b.at); return y === null ? Infinity : Math.abs(y - line); };
  const near = list.map((b) => ({ b, d: off(b) })).filter((x) => x.d < window.innerHeight * 0.18).sort((x, y) => x.d - y.d);
  return near[0]?.b;
}

/** The place `bookmark` is about now: what came with the command, else the selected words, else a heading gone to a moment ago, else what is being heard, marked or looked at. */
export interface MarkPlace { at: number; byEye: boolean }
export function placeToMark(r: Reader, offset?: number): MarkPlace {
  const known = offset ?? (r.api && (selected(r.api)?.start ?? justGoneTo(r.api))) ?? r.attention?.exact() ?? null;
  return known === null ? { at: lookingAt(r), byEye: true } : { at: known, byEye: false };
}

/** Is there a bookmark on this place already? */
export function bookmarkAt({ api }: Reader, list: Placed[], { at, byEye }: MarkPlace): Placed | undefined {
  const spot = api && spotFor(api, at);
  return spot ? sameAs(api, list, spot, byEye) : undefined;
}

// Presses are dealt with one after the other: two quick ones put a bookmark on and take it away again.
let last: Promise<unknown> = Promise.resolve();
const failed = (r: Reader) => () => r.toast("Couldn’t save the bookmark. Try again.", true);

/** Bookmarks a place, or takes the bookmark there away. */
export function toggleBookmark(r: Reader, { at, byEye }: MarkPlace): Promise<unknown> {
  const { api, doc } = r, spot = api && spotFor(api, at);
  if (!spot) { r.toast("There is nothing to bookmark here"); return Promise.resolve(); }
  last = last.then(async () => {
    const old = sameAs(api, placed(api, await listBookmarks(doc.id)), spot, byEye);
    if (old) return takeAway(r, old.id);
    const made = await addBookmark({ docId: doc.id, offset: spot.offset, snippet: spot.snippet, section: spot.section });
    r.toast("Bookmarked", false, { label: "Undo", run: () => { removeBookmark(made.id).catch(failed(r)); } });
  }).catch(failed(r));
  return last;
}

/** Removes a bookmark; Undo puts it back with its name. */
export const takeAway = (r: Reader, id: string): Promise<void> =>
  removeBookmark(id).then(() => r.toast("Bookmark removed", false, { label: "Undo", run: () => { updateBookmark(id, {}).catch(failed(r)); } })).catch(failed(r));

export const nameBookmark = (r: Reader, id: string, note: string): Promise<unknown> => updateBookmark(id, { note: note.trim() }).catch(failed(r));

/** Goes to a bookmark and shows which words it is on. */
export function goToBookmark(r: Reader, b: Placed): void {
  if (!r.api) return;
  setOff(r.api);
  r.api.revealRange(b.at, Math.min(r.api.text().length, b.at + Math.max(1, b.snippet.length)));
  arrived(r.api, b.at);
}

/** What to call it in a list: its name, else its words. */
export const bookmarkTitle = (b: Bookmark): string => b.note || b.snippet.replace(/\s+/g, " ").trim() || "Marked place";
