// Gives a test page a shape, so places on it, scrolling and jumping behave as in a browser: every letter of the
// text is `perLetter` pixels high, below a title of `top` pixels. Not a test file itself.
import type { KitApi } from "../kit";

export function layOut(api: KitApi, { perLetter = 1, top = 200, height = 800 } = {}) {
  let y = 0;
  const letters = api.text().length, tall = top + letters * perLetter + 200;
  const box = (a: number, b: number) => ({ top: top + a * perLetter - y, bottom: top + b * perLetter - y, height: (b - a) * perLetter, left: 20, right: 320, width: 300, x: 20, y: top + a * perLetter - y, toJSON() {} }) as DOMRect;
  const set = (o: object, name: string, get: () => unknown) => Object.defineProperty(o, name, { configurable: true, get });
  const go = (to: number) => { y = Math.max(0, Math.min(tall - height, to)); window.dispatchEvent(new Event("scroll")); };
  set(window, "innerHeight", () => height);
  set(window, "scrollY", () => y);
  set(document.documentElement, "scrollHeight", () => tall);
  window.scrollTo = ((a: ScrollToOptions | number, b?: number) => go(typeof a === "number" ? b ?? 0 : a.top ?? 0)) as typeof window.scrollTo;
  api.root.getBoundingClientRect = () => box(0, letters);
  Range.prototype.getBoundingClientRect = function () { return box(api.offsetOf(this.startContainer, this.startOffset), api.offsetOf(this.endContainer, this.endOffset)); };
  Range.prototype.getClientRects = function () { return [this.getBoundingClientRect()] as unknown as DOMRectList; };
  (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint = (_x: number, at: number) => {
    const o = Math.floor((at + y - top) / perLetter), r = o >= 0 && o < letters ? api.rangeAt(o, o + 1) : null;
    return r && { offsetNode: r.startContainer, offset: r.startOffset };
  };
  return {
    /** Where some of the text is in the window. */
    box,
    /** Scrolls, as a person does. */
    scroll: go,
    get y() { return y; },
    /** How far down the window a place in the text is. */
    seen: (offset: number) => top + offset * perLetter - y,
  };
}

const LINES = "Reading is easier when the page stays still and the next step is small. ";
/** `n` chapters of a few paragraphs, each letter counting for the layout above. */
export const chapters = (n: number, lines = 12) =>
  Array.from({ length: n }, (_, i) => `<h2>Chapter ${i + 1}: ${["The harbour", "A letter", "The long road", "Night"][i % 4]}</h2>${`<p>${LINES.repeat(lines / 4)}</p>`.repeat(4)}`).join("\n");
