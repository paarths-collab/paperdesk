// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODES } from "../../lib/reading";
import type { ReadingModes } from "../../lib/types";
import { create, type KitApi } from "../kit";
import { installDomStubs, stubMatchMedia } from "../test-env";
import { unitsOf } from "../units";
import { makeGuide, NOTHING, type Guide, type Reading } from "./guide";
import { clearLayout, HEIGHT, layOut, type Layout } from "./test-layout";
import { timeFor } from "./timing";

const PARTS = Array.from({ length: 12 }, (_, i) => `<h2>Part ${i + 1}</h2><p>Sentence one of part ${i + 1} is here. Sentence two of part ${i + 1} is a little longer than that, and it goes on. Sentence three of part ${i + 1}.</p><p>Another paragraph in part ${i + 1}. It has a second sentence.</p>`).join("");

let api: KitApi, guide: Guide, page: Layout, modes: ReadingModes, now: Reading, ends: number[], busy: boolean;
const show = (html = PARTS) => {
  installDomStubs();
  document.body.innerHTML = `<article lang="en">${html}</article>`;
  api = create({ root: document.querySelector("article")!, docId: "d" });
  page = layOut(api);
  now = NOTHING; ends = []; busy = false;
  guide = makeGuide({ api, modes: () => modes, onChange: (n) => { now = n; }, onEnd: (by) => ends.push(by), busy: () => busy });
};
const words = () => now.unit && unitsOf(api).text(now.unit);
/** Scrolling by hand: a wheel or a finger first, then the page moves, a bit in every frame. */
const scroll = (y: number) => { guide.taken(); page.scroll(y); guide.moved(); };

beforeEach(() => { vi.useFakeTimers(); modes = { ...DEFAULT_MODES, guide: "sentence" }; show(); });
afterEach(() => { guide.stop(); api.destroy(); clearLayout(); vi.useRealTimers(); });

describe("dynamic highlighting", () => {
  it("starts where someone is reading, not at the top of the item", () => {
    page.scroll(900);
    guide.tune();
    const top = page.top(now.unit![0]);
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(HEIGHT * 0.6);
    expect(guide.place()).toBe(api.text().indexOf(words()!));
  });
  it("goes sentence by sentence into the next paragraph and the next part, and back", () => {
    guide.put(api.text().indexOf("Sentence three of part 1"));
    const seen = [1, 1, 1, 1, 1].map((by) => { guide.step(by as 1); return words(); });
    expect(seen).toEqual(["Another paragraph in part 1.", "It has a second sentence.", "Part 2", "Sentence one of part 2 is here.", "Sentence two of part 2 is a little longer than that, and it goes on."]);
    guide.step(-1); guide.step(-1);
    expect(words()).toBe("Part 2");
  });
  it("marks phrases of the chosen size, or whole paragraphs", () => {
    guide.put(api.text().indexOf("Sentence two of part 3"));
    modes = { ...modes, guide: "phrase", phrase: 3 };
    guide.tune();
    expect(words()!.split(" ").length).toBeLessThanOrEqual(4);
    expect(words()).toMatch(/^Sentence two/);
    modes = { ...modes, guide: "paragraph" };
    guide.tune();
    expect(words()).toMatch(/^Sentence one of part 3 .* Sentence three of part 3\.$/);
  });
  it("keeps the page still while the next sentence is in the comfortable band, then glides on", () => {
    guide.put(api.text().indexOf("Sentence one of part 1"));
    for (let i = 0; i < 40; i++) {
      guide.step(1);
      const top = page.top(now.unit![0]);
      expect(top).toBeGreaterThanOrEqual(60);
      expect(top).toBeLessThan(HEIGHT * 0.62);
    }
    expect(page.moves.length).toBeGreaterThan(3);
    expect(page.moves.length).toBeLessThan(20);
    expect(page.moves.every((m) => m.behavior === "smooth")).toBe(true);
  });
  it("jumps instead of gliding for people who don’t want movement", () => {
    stubMatchMedia((q) => q.includes("reduced-motion"));
    guide.put(0);
    for (let i = 0; i < 20; i++) guide.step(1);
    expect(page.moves.length).toBeGreaterThan(0);
    expect(page.moves.every((m) => m.behavior === "auto")).toBe(true);
  });
  it("says when there is nothing before or after", () => {
    guide.put(0);
    expect(guide.step(-1)).toBeNull();
    guide.put(api.text().length - 2);
    expect(guide.step(1)).toBeNull();
    expect(ends).toEqual([-1, 1]);
    expect(words()).toBe("It has a second sentence.");
  });
  it("comes along when the page is scrolled by hand, once the scrolling rests", () => {
    guide.put(0);
    for (let y = 200; y <= 1400; y += 200) { scroll(y); vi.advanceTimersByTime(50); }
    expect(words()).toBe("Part 1");
    vi.advanceTimersByTime(300);
    expect(words()).not.toBe("Part 1");
    expect(page.top(now.unit![0])).toBeGreaterThan(60);
    expect(page.top(now.unit![0])).toBeLessThan(HEIGHT * 0.6);
  });
  it("stays on its sentence when the page is only nudged, or scrolled away and back", () => {
    guide.put(api.text().indexOf("Sentence two of part 1"));
    const was = words();
    scroll(60); vi.advanceTimersByTime(400);
    expect(words()).toBe(was);
    scroll(1500); vi.advanceTimersByTime(100); scroll(40); vi.advanceTimersByTime(400);
    expect(words()).toBe(was);
  });
  it("goes along with a jump to a chapter, and on from there", () => {
    guide.put(0);
    const at = api.text().indexOf("Part 9");
    guide.jump(at);
    page.scroll(3000); guide.moved();
    expect(words()).toBe("Part 9");
    vi.advanceTimersByTime(3000);
    guide.step(1);
    expect(words()).toBe("Sentence one of part 9 is here.");
  });
  it("puts the place back in sight when a new text size has moved it away", () => {
    guide.put(api.text().indexOf("Sentence one of part 1"));
    page.scroll(1200); // the page grew
    api.root.style.fontSize = "30px";
    guide.reshaped(); guide.moved();
    vi.advanceTimersByTime(600);
    expect(words()).toBe("Sentence one of part 1 is here.");
    expect(page.top(now.unit![0])).toBeGreaterThan(60);
  });
  it("has nothing to say about a text without words, and one sentence is both the first and the last", () => {
    guide.stop(); api.destroy(); show("<p> </p>");
    guide.tune(); guide.play();
    expect(guide.step(1)).toBeNull();
    expect(now.unit).toBeNull();
    guide.stop(); api.destroy(); show("<p>All there is.</p>");
    guide.tune();
    expect(words()).toBe("All there is.");
    expect(guide.step(1)).toBeNull();
    expect(ends).toEqual([1]);
  });
  it("walks through Hindi sentence by sentence", () => {
    guide.stop(); api.destroy(); show("<p>ध्यान एक टॉर्च है। यह रोशन करता है। बाकी अँधेरे में है।</p>");
    api.root.lang = "hi";
    guide.put(0);
    guide.step(1);
    expect(words()).toBe("यह रोशन करता है।");
  });
});

describe("a paragraph taller than the window", () => {
  it("is read a windowful at a time before the next one", () => {
    guide.stop(); api.destroy();
    show(`<p>${"Many words follow each other here. ".repeat(40)}</p><p>The next one.</p>`);
    modes = { ...modes, guide: "paragraph" };
    guide.put(0);
    let steps = 0;
    while (words() !== "The next one." && steps < 10) { guide.step(1); steps++; }
    expect(steps).toBeGreaterThan(1);
    expect(steps).toBeLessThan(6);
  });
});

describe("moving on by itself", () => {
  it("stays on each sentence for as long as its words need", () => {
    guide.put(api.text().indexOf("Sentence one of part 2"));
    guide.play();
    expect(now.moving).toBe(true);
    const first = timeFor(words()!, 230);
    vi.advanceTimersByTime(first);
    expect(words()).toMatch(/^Sentence one/); // a moment to look up from the button
    vi.advanceTimersByTime(800);
    expect(words()).toMatch(/^Sentence two/);
    vi.advanceTimersByTime(timeFor(words()!, 230) - 200);
    expect(words()).toMatch(/^Sentence two/);
    vi.advanceTimersByTime(250);
    expect(words()).toMatch(/^Sentence three/);
    guide.pause();
    vi.advanceTimersByTime(60_000);
    expect(words()).toMatch(/^Sentence three/);
  });
  it("goes on at a new speed at once", () => {
    guide.put(api.text().indexOf("Sentence two of part 2"));
    guide.play();
    modes = { ...modes, wpm: 900 };
    guide.tune();
    vi.advanceTimersByTime(timeFor("Sentence two of part 2 is a little longer than that, and it goes on.", 900) + 60);
    expect(words()).toMatch(/^Sentence three/);
  });
  it("stops at the end, and when someone does something else", () => {
    guide.put(api.text().indexOf("It has a second sentence.", api.text().indexOf("part 12")));
    guide.play();
    vi.advanceTimersByTime(20_000);
    expect(now.moving).toBe(false);
    expect(ends).toEqual([1]);
    guide.put(0); guide.play();
    busy = true;
    vi.advanceTimersByTime(20_000);
    expect(now.moving).toBe(false);
    expect(words()).toBe("Part 1");
  });
  it("stops when the page is scrolled away from it, but not for a nudge", () => {
    guide.put(api.text().indexOf("Sentence one of part 1"));
    guide.play();
    scroll(40); vi.advanceTimersByTime(300);
    expect(now.moving).toBe(true);
    scroll(2000); vi.advanceTimersByTime(300);
    expect(now.moving).toBe(false);
    expect(page.top(now.unit![0])).toBeGreaterThan(0);
  });
  it("starts from where someone is after scrolling away", () => {
    guide.put(0);
    scroll(2000);
    guide.play();
    expect(page.top(now.unit![0])).toBeGreaterThan(60);
    expect(page.top(now.unit![0])).toBeLessThan(HEIGHT * 0.62);
  });
});

describe("listening", () => {
  it("follows the voice, and reading goes on from there", () => {
    guide.put(0);
    const at = api.text().indexOf("little longer");
    guide.hear([at, at + 6]);
    expect(now).toMatchObject({ voice: true, moving: false });
    expect(words()).toMatch(/^Sentence two of part 1/);
    guide.step(1);
    expect(now.voice).toBe(false);
    expect(words()).toBe("Sentence three of part 1.");
  });
  it("lights the sentence being heard when only the spotlight is on, then the paragraph again", () => {
    modes = { ...modes, guide: "off", spotlight: true };
    const at = api.text().indexOf("little longer");
    guide.hear([at, at + 6]);
    expect(words()).toMatch(/^Sentence two of part 1 .* goes on\.$/);
    guide.hush();
    expect(words()).toMatch(/^Sentence one of part 1 .* part 1\.$/);
  });
  it("isn’t followed when no aid needs it", () => {
    modes = { ...modes, guide: "off" };
    guide.hear([200, 206]);
    expect(now).toEqual(NOTHING);
  });
});

describe("paragraph by paragraph, without the guide", () => {
  it("brings the next or previous one to the same place in the window every time", () => {
    modes = { ...modes, guide: "off" };
    page.scroll(500); guide.moved();
    const seen: number[] = [];
    for (const by of [1, 1, 1, 1, -1, -1] as const) { const to = guide.step(by)!; seen.push(to[0]); expect(Math.abs(page.top(to[0]) - HEIGHT * 0.3)).toBeLessThan(2); }
    expect(seen).toEqual([...seen.slice(0, 4), seen[2], seen[1]]);
    expect([...seen.slice(0, 4)].sort((a, b) => a - b)).toEqual(seen.slice(0, 4));
  });
});

describe("the spotlight without the guide", () => {
  beforeEach(() => { modes = { ...modes, guide: "off", spotlight: true }; });
  it("lights the paragraph at the reading place, also while scrolling", () => {
    guide.tune();
    const first = words();
    scroll(700);
    expect(words()).not.toBe(first);
    expect(page.top(now.unit![0])).toBeLessThan(HEIGHT * 0.6);
  });
  it("keeps the paragraph that was picked while the page is only nudged", () => {
    const at = api.text().indexOf("Another paragraph in part 1");
    guide.put(at);
    scroll(30); vi.advanceTimersByTime(300);
    expect(words()).toMatch(/^Another paragraph in part 1/);
    scroll(700); vi.advanceTimersByTime(300);
    expect(words()).not.toMatch(/^Another paragraph in part 1/);
  });
});
