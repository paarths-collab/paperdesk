// Turning pages instead of scrolling. The text stays as it is; a page is what fits between the top and the bottom of the
// window, cut between two lines. Turning moves the page on by exactly that much, and what would be cut in half is
// covered. So everything that goes by the place in the text (highlights, search, the voice, resume) works as ever.
import { useSyncExternalStore } from "react";

/** A line of text, a picture or a row, in the document's own heights. */
export interface Line { top: number; bottom: number; heading?: boolean }

/** Pieces that share a height (words of a line, cells of a row) are one line. */
export function joinLines(rects: Line[]): Line[] {
  const out: Line[] = [];
  for (const r of [...rects].sort((a, b) => a.top - b.top)) {
    const last = out.at(-1);
    if (last && r.top < last.bottom - Math.min(r.bottom - r.top, last.bottom - last.top) * 0.4) { last.bottom = Math.max(last.bottom, r.bottom); last.heading ||= r.heading; }
    else out.push({ ...r });
  }
  return out;
}

/** Where the page after the one that begins at `top` begins: its first line that isn't wholly shown. A heading doesn't
 *  stay behind at the foot of a page. */
export function nextTop(lines: Line[], top: number, height: number): number | null {
  const first = lines.findIndex((l) => l.bottom > top + 1);
  let i = lines.findIndex((l) => l.bottom > top + height + 1);
  if (i < 0) return null;
  // One thing taller than the page: it is gone through a page at a time.
  if (lines[i].top <= top + 1) return top + height;
  while (i - 1 > first && lines[i - 1].heading) i--;
  return lines[i].top;
}

/** Where the page before begins: the first line from which everything down to `top` fits. */
export function previousTop(lines: Line[], top: number, height: number): number {
  if (top <= height + 1) return 0;
  const found = lines.find((l) => l.top >= top - height - 1 && l.top < top - 1);
  return found ? found.top : Math.max(0, top - height);
}

/** The foot of the page that begins at `top`: nothing below it is shown. */
export const footOf = (lines: Line[], top: number, height: number) => nextTop(lines, top, height) ?? top + height;

/** The line that is at `y`, else the next one. */
export function lineAt(lines: Line[], y: number): number {
  const l = lines.find((x) => x.bottom > y + 1);
  return l ? l.top : y;
}

// ── What this device does: scroll or turn pages ──
export type Way = "scroll" | "pages";
const KEY = "paperdesk:turn";
const watchers = new Set<() => void>();
let way: Way | null = null, rolling = false;
const tell = () => watchers.forEach((f) => f());
const read = (): Way => { try { return localStorage.getItem(KEY) === "pages" ? "pages" : "scroll"; } catch { return "scroll"; } };
export const wayNow = (): Way => (way ??= read());
export function setWay(next: Way) {
  way = next;
  if (next === "pages") rolling = false;
  try { localStorage.setItem(KEY, next); } catch { /* kept until the app is closed */ }
  tell();
}
const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
export const useWay = () => useSyncExternalStore(watch, wayNow, wayNow);
/** "Scroll slowly for me" is on. */
export const setRolling = (on: boolean) => { rolling = on; tell(); };
export const useRolling = () => useSyncExternalStore(watch, () => rolling, () => false);

/** What the parts that move the page by themselves ask (the voice): where the page's words are, and to turn to a place. */
export const paging: { view(): { top: number; bottom: number } | null; show(offset: number): number | null } = { view: () => null, show: () => null };
