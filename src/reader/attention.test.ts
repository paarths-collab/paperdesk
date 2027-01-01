// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS, makeAttention, type Attention } from "./attention";

const TEXT = Array.from({ length: 4000 }, (_, i) => `word${i}`.padEnd(9)).join(""); // each word takes 9 letters
let offset = 0, playing = false, heardAt: [number, number] | null = null, a: Attention;
let progress = 0;
const api = { position: () => ({ offset, snippet: "" }), text: () => TEXT, get progress() { return progress; }, narrator: { state: () => ({ playing }), at: () => heardAt } } as never;
const word = (n: number) => n * 9;
/** Reads for some seconds, then moves on to a word. */
const readThen = (seconds: number, n: number) => { vi.advanceTimersByTime(seconds * 1000); scrollTo(n); vi.advanceTimersByTime(2000); };
const scrollTo = (n: number) => { offset = word(n); window.dispatchEvent(new Event("scroll")); };

beforeEach(() => { vi.useFakeTimers(); offset = 0; progress = 0; playing = false; heardAt = null; a = makeAttention(api); });
afterEach(() => { a.stop(); vi.useRealTimers(); });

describe("how the reading is going", () => {
  it("gives the words scrolled past the time spent before moving on", () => {
    readThen(60, 250);
    readThen(60, 500);
    expect(a.read.words).toBe(500);
    expect(Math.round(a.read.ms / 1000)).toBe(124);
    expect(a.pace()).toBeGreaterThan(220);
    expect(a.pace()).toBeLessThan(260);
    expect(a.heard).toEqual({ ms: 0, words: 0 });
  });

  it("counts a word that a line cuts in half once", () => {
    for (let s = 1; s <= 30; s++) { offset = word(s * 10) + 3; window.dispatchEvent(new Event("scroll")); vi.advanceTimersByTime(3000); }
    expect(a.read.words).toBe(301); // words 0 to 300
  });

  it("doesn't count skimming, and remembers where steady reading ended", () => {
    readThen(60, 250);
    expect(a.steady()).toBe(word(250));
    readThen(1, 1500); // off to somewhere else
    readThen(1, 3000);
    expect(a.read.words).toBe(250);
    expect(a.steady()).toBe(word(250));
    readThen(40, 3150); // reading again
    expect(a.steady()).toBe(word(3150));
    expect(a.read.words).toBe(400);
  });

  it("counts the last screen as time goes by, because nothing is left to scroll", () => {
    scrollTo(3900); vi.advanceTimersByTime(2000);
    const before = a.read.words;
    progress = 1;
    vi.advanceTimersByTime(20_000);
    expect(a.read.words - before).toBeGreaterThan(60);
    expect(a.read.words - before).toBeLessThan(95);
    vi.advanceTimersByTime(60_000);
    expect(a.read.words - before).toBe(100);
  });

  it("does the same for a text that fits on one screen", () => {
    const tall = vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(window.innerHeight);
    vi.advanceTimersByTime(20_000);
    expect(a.read.words).toBeGreaterThan(60);
    expect(a.read.words).toBeLessThan(95);
    tall.mockRestore();
  });

  it("follows text that moves along by itself", () => {
    for (let s = 1; s <= 30; s++) { scrollTo(s * 4); vi.advanceTimersByTime(1000); }
    expect(a.read.words).toBeGreaterThan(100);
    expect(a.pace()).toBe(0); // not a minute yet
  });

  it("stops the clock when nothing moves for a while, or the page is hidden", () => {
    vi.advanceTimersByTime(IDLE_MS * 3);
    expect(a.active()).toBe(false);
    expect(Math.round(a.read.ms / 1000)).toBeLessThanOrEqual(IDLE_MS / 1000);
    scrollTo(10);
    expect(a.active()).toBe(true);
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const before = a.read.ms;
    vi.advanceTimersByTime(10_000);
    expect(a.read.ms).toBe(before);
    visible.mockRestore();
  });

  it("counts listening apart, also while the page is hidden", () => {
    playing = true;
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    for (let s = 1; s <= 60; s++) { heardAt = [word(s * 3), word(s * 3) + 5]; vi.advanceTimersByTime(1000); }
    visible.mockRestore();
    expect(a.heard.words).toBeGreaterThan(150);
    expect(a.read.words).toBe(0);
    expect(a.steady()).toBeGreaterThan(word(100));
  });

  it("believes a part that knows the exact place, and tells followers every second", () => {
    let place = word(5);
    const off = a.follow(() => place), seen = vi.fn(), stop = a.on(seen);
    expect(a.here()).toBe(word(5));
    for (let s = 0; s < 20; s++) { place += word(4); window.dispatchEvent(new Event("keydown")); vi.advanceTimersByTime(1000); }
    expect(a.read.words).toBeGreaterThan(60);
    expect(seen).toHaveBeenCalledTimes(20);
    off(); stop();
    expect(a.here()).toBe(0);
  });
});
