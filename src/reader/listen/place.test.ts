// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Attention } from "../attention";
import { create, type CreateOptions, type KitApi } from "../kit";
import { installDomStubs, installHighlightAPI, removeHighlightAPI } from "../test-env";
import { startAt } from "./place";
import { now, putVoicesIn, takeVoicesOut } from "./test-voice";

// Forty paragraphs of two sentences.
const WORDS = Array.from({ length: 40 }, (_, i) => `<p>Paragraph number ${i + 1} begins here. It ends with these words.</p>`).join("");
let api: KitApi, root: HTMLElement, y = 0;
/** jsdom has no layout, so every letter gets 5 pixels of its own: letter n is n × 5 pixels down the page. */
const TALL = 5;
const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 300, width: 300, x: 0, y: top, toJSON() {} }) as DOMRect;
function layOut() {
  y = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.spyOn(window, "scrollTo").mockImplementation(((o: ScrollToOptions | number, top?: number) => { y = typeof o === "object" ? o.top ?? 0 : top ?? 0; }) as typeof window.scrollTo);
  // (Counted from the page itself: the engine asks for places while it is still being made.)
  const letters = (r: Range) => { const before = document.createRange(); before.setStart(root, 0); before.setEnd(r.startContainer, r.startOffset); return before.toString().length; };
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) { return box(letters(this) * TALL - y, 18); });
  Range.prototype.getClientRects = function (this: Range) { return [this.getBoundingClientRect()] as unknown as DOMRectList; };
  vi.spyOn(root, "getBoundingClientRect").mockImplementation(() => box(-y, root.textContent!.length * TALL));
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(root.textContent!.length * TALL + 400);
  (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = (_x: number, py: number) => {
    const at = Math.max(0, Math.round((py + y) / TALL)), r = api.rangeAt(at, at + 1);
    return r && { offsetNode: r.startContainer, offset: r.startOffset };
  };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const open = async (o: Partial<CreateOptions> = {}) => { api = create({ root, docId: "d", ...o }); await wait(100); };
const scroll = async (to: number) => { y = to; window.dispatchEvent(new Event("scroll")); await wait(400); };
const start = (guide: number | null = null) => startAt({ api, attention: { exact: () => guide } as Attention });
const words = (offset: number | null) => offset === null ? null : api.text().slice(offset, offset + 40);
const paragraph = (n: number) => api.text().indexOf(`Paragraph number ${n} `);
const finish = async () => { now().onstart?.(); await wait(100); now().onend?.(); await wait(500); };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  installDomStubs(); installHighlightAPI(); putVoicesIn();
  document.body.innerHTML = `<article lang="en">${WORDS}</article>`;
  root = document.querySelector("article")!;
  layOut();
});
afterEach(() => {
  api.destroy();
  delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
  removeHighlightAPI(); takeVoicesOut(); vi.restoreAllMocks(); vi.useRealTimers();
});

describe("where listening starts", () => {
  it("at the beginning, as long as the beginning is in sight", async () => {
    await open();
    expect(start()).toBe(0);
  });

  it("at the line being looked at further down", async () => {
    await open();
    await scroll(paragraph(20) * TALL - 200);
    expect(Math.abs(start()! - paragraph(20))).toBeLessThan(40);
  });

  it("at the line the item was opened at, until someone scrolls", async () => {
    await open({ position: { offset: paragraph(30), snippet: "Paragraph number 30" } });
    expect(words(start())).toMatch(/^Paragraph number 30/);
    await scroll(y + 900);
    expect(words(start())).not.toMatch(/^Paragraph number 30/);
  });

  it("at the paused sentence while it is in sight, else where the eyes are now", async () => {
    await open();
    api.narrator.playAt(paragraph(2));
    api.narrator.pause();
    expect(start()).toBeNull();
    await scroll(paragraph(20) * TALL - 200);
    expect(Math.abs(start()! - paragraph(20))).toBeLessThan(40);
  });

  it("at the guide's line, which goes before the paused sentence once it has moved on", async () => {
    await open();
    expect(start(paragraph(3))).toBe(paragraph(3));
    api.narrator.playAt(paragraph(4));
    api.narrator.pause();
    expect(start(paragraph(4) + 5)).toBeNull();
    expect(start(paragraph(5))).toBe(paragraph(5));
  });

  it("at the selected words before anything else", async () => {
    await open();
    api.narrator.playAt(paragraph(4));
    api.narrator.pause();
    const p = root.querySelectorAll("p")[6].firstChild!;
    window.getSelection()!.setBaseAndExtent(p, 10, p, 16);
    expect(words(start(0))).toMatch(/^number/);
    window.getSelection()!.removeAllRanges();
  });
});

describe("the place in the text goes along with the voice", () => {
  const onPosition = vi.fn(), onProgress = vi.fn();
  const place = () => onPosition.mock.lastCall![0] as { offset: number; snippet: string; progress: number };
  beforeEach(() => { onPosition.mockClear(); onProgress.mockClear(); });

  it("saves the sentence that is heard and counts it as read, though the page stands still", async () => {
    await open({ onPosition, onProgress });
    api.narrator.playAt(paragraph(20));
    expect(place()).toMatchObject({ offset: paragraph(20), snippet: expect.stringMatching(/^Paragraph number 20 begins/) });
    expect(place().progress).toBeCloseTo(0.5, 1);
    expect(api.progress).toBeCloseTo(0.5, 1);
    // The time left is the voice's.
    expect(onProgress.mock.lastCall![1]).toBe(api.narrator.state().minutesLeft);
    // Not a write for every sentence, but one when it starts and one when it pauses.
    const before = onPosition.mock.calls.length;
    await finish();
    expect(onPosition.mock.calls.length).toBe(before);
    api.narrator.pause();
    expect(place().snippet).toMatch(/^It ends with these words/);
  });

  it("is where the eyes are again once they have moved on from a paused voice", async () => {
    await open({ onPosition });
    api.narrator.playAt(paragraph(2));
    api.narrator.pause();
    await scroll(60);
    expect(place().offset).toBe(paragraph(2));
    await scroll(paragraph(20) * TALL);
    expect(place().offset).toBeGreaterThan(paragraph(18));
    // Back at it, it is the place to go on from again, until the voice is put away.
    await scroll(60);
    expect(place().offset).toBe(paragraph(2));
    api.narrator.stop();
    await scroll(paragraph(20) * TALL);
    await scroll(60);
    expect(place().offset).toBeLessThan(paragraph(2));
  });

  it("is saved when the reader closes while it speaks, and is all of it at the end", async () => {
    await open({ onPosition });
    api.narrator.playAt(paragraph(39));
    await finish(); await finish();
    onPosition.mockClear();
    api.destroy();
    expect(place().offset).toBe(paragraph(40));
    await open({ onPosition });
    api.narrator.playAt(paragraph(40));
    await finish(); await finish();
    expect(place().progress).toBe(1);
  });
});
