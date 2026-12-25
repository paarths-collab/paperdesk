// A simple layout for the tests of the reading aids: jsdom draws nothing, so here every line of text gets a height.
// The paragraphs lie under each other in lines of 40 letters, and scrolling moves them. Not a test file itself.
import { vi } from "vitest";
import { readingBlocks, type KitApi } from "../kit";
import type { FakeHighlight } from "../test-env";

export const LINE = 30, HEIGHT = 600;
const ACROSS = 40, LETTER = 10, GAP = 20;
/** The title above the text, and the empty page below it. */
const BEFORE = 100, AFTER = 300;

export interface Layout {
  /** Scrolls as a person would, and lets the browser say so. */
  scroll(y: number): void;
  /** Where these words are in the window. */
  point(words: string): { x: number; y: number };
  /** How far down the window these words, or this offset into the text, are. */
  top(at: string | number): number;
  /** How the page was asked to move, in order. */
  moves: { top: number; behavior?: string }[];
}

export function layOut(api: KitApi): Layout {
  const { root } = api, moves: Layout["moves"] = [];
  let y = BEFORE, scrolled = 0;
  const boxes = readingBlocks(root).map((el) => {
    const start = api.offsetOf(el, 0), length = (el.textContent ?? "").length, top = y;
    y += Math.max(1, Math.ceil(length / ACROSS)) * LINE;
    const b = { el, start, end: start + length, top, bottom: y };
    y += GAP;
    return b;
  });
  const tall = y + AFTER;
  const rect = (top: number, bottom: number, left = 0, right = ACROSS * LETTER) => ({ top: top - scrolled, bottom: bottom - scrolled, left, right, x: left, y: top - scrolled, width: right - left, height: bottom - top, toJSON() {} }) as DOMRect;
  /** The top of the line with this offset. */
  const lineOf = (offset: number) => { const b = boxes.find((x) => offset < x.end) ?? boxes[boxes.length - 1]; return b.top + Math.floor(Math.max(0, offset - b.start) / ACROSS) * LINE; };
  const rangeBox = (r: Range) => {
    const a = api.offsetOf(r.startContainer, r.startOffset), z = api.offsetOf(r.endContainer, r.endOffset);
    if (z <= a) return rect(0, 0, 0, 0);
    const top = lineOf(a), b = boxes.find((x) => a < x.end), left = b ? ((a - b.start) % ACROSS) * LETTER : 0;
    // Words on one line are as wide as they are; over several lines it is the whole width.
    return top === lineOf(z - 1) ? rect(top, top + LINE, left, left + (z - a) * LETTER) : rect(top, lineOf(z - 1) + LINE);
  };
  const set = (to: number) => {
    const next = Math.max(0, Math.min(tall - HEIGHT, to));
    if (next === scrolled) return;
    scrolled = next;
    window.dispatchEvent(new Event("scroll"));
  };

  root.style.lineHeight = `${LINE}px`;
  window.innerHeight = HEIGHT;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrolled });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => tall });
  window.scrollTo = vi.fn((a: ScrollToOptions | number, b?: number) => { const to = typeof a === "object" ? { top: a.top!, behavior: a.behavior } : { top: b! }; moves.push(to); set(to.top); }) as unknown as typeof window.scrollTo;
  Range.prototype.getBoundingClientRect = function (this: Range) { return rangeBox(this); };
  Range.prototype.getClientRects = function (this: Range) { return [rangeBox(this)] as unknown as DOMRectList; };
  root.getBoundingClientRect = () => rect(BEFORE, y);
  for (const b of boxes) b.el.getBoundingClientRect = () => rect(b.top, b.bottom);
  (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint = (px: number, py: number) => {
    const at = py + scrolled, b = boxes.find((x) => x.top <= at && at < x.bottom);
    if (!b) return null;
    const line = Math.floor((at - b.top) / LINE), o = Math.min(b.end, b.start + line * ACROSS + Math.max(0, Math.min(ACROSS - 1, Math.floor(px / LETTER)))), r = api.rangeAt(o, o);
    return r && { offsetNode: r.startContainer, offset: r.startOffset };
  };
  const offset = (words: string) => { const i = api.text().indexOf(words); if (i < 0) throw new Error(`Not in the text: ${words}`); return i; };
  const top = (at: string | number) => lineOf(typeof at === "number" ? at : offset(at)) - scrolled;
  return {
    moves, top, scroll: set,
    point(words) { const o = offset(words), b = boxes.find((x) => o < x.end)!; return { x: ((o - b.start) % ACROSS) * LETTER + 2, y: top(words) + LINE / 2 }; },
  };
}
/** jsdom as it was. */
export function clearLayout(): void {
  delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
  delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
  Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
}

/** The words a mark lies on, one entry for each stretch. */
export function marked(api: KitApi, name: string): string[] {
  const mark = (CSS.highlights as unknown as Map<string, FakeHighlight>).get(name);
  return (mark?.ranges ?? []).map((r) => api.text().slice(api.offsetOf(r.startContainer, r.startOffset), api.offsetOf(r.endContainer, r.endOffset)));
}
