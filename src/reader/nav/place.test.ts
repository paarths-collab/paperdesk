// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAttention, type Attention } from "../attention";
import { create, type KitApi } from "../kit";
import { inParts } from "../parts";
import { installDomStubs, settle } from "../test-env";
import { outlineOf, toEntries } from "./outline";
import { placeNow, sectionFrom, sectionLine, stepSection } from "./place";
import { chapters, layOut } from "./test-page";

let api: KitApi, attention: Attention, page: ReturnType<typeof layOut>;
async function open(html: string, o?: Parameters<typeof layOut>[1]) {
  installDomStubs();
  const root = document.createElement("article");
  root.innerHTML = html;
  document.body.append(root);
  api = create({ root });
  attention = makeAttention(api);
  page = layOut(api, o);
  await settle(20);
}
const here = () => { const at = placeNow({ api, attention }), list = outlineOf(api); return [...list].reverse().find((e) => e.start <= at)?.title ?? list[0]?.title; };
const step = (by: 1 | -1) => stepSection({ api, attention }, by)?.title ?? null;
beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { attention?.stop(); api?.destroy(); api?.root.remove(); vi.useRealTimers(); });

describe("the line that decides the current section", () => {
  it("is a little way down, and moves down over the last screen so the last headings get their turn", () => {
    expect(sectionLine(0, 800, 10_000)).toBe(240);
    expect(sectionLine(8000, 800, 10_000)).toBe(240);
    expect(sectionLine(9200, 800, 10_000)).toBe(800);
    expect(sectionLine(8800, 800, 10_000)).toBeCloseTo(520);
  });
  it("is still below a heading that was gone to when the window is low, like a phone on its side", () => { expect(sectionLine(0, 340, 10_000)).toBeGreaterThan(88); });
  it("works for a page that hardly scrolls or doesn’t", () => {
    expect(sectionLine(0, 800, 700)).toBe(240);
    expect(sectionLine(0, 800, 900)).toBe(240);
    expect(sectionLine(100, 800, 900)).toBe(800);
  });
});

describe("next and previous section, as a rule", () => {
  const el = document.createElement("h2");
  const list = toEntries([{ title: "Introduction", level: 1, start: 0, el: null }, { title: "One", level: 1, start: 100, el }, { title: "Two", level: 1, start: 900, el }], 2000);
  const go = (at: number, into: boolean, by: 1 | -1, l = list) => sectionFrom(l, { at, into }, by)?.title ?? null;
  it("goes on to the next heading and back to the one before", () => {
    expect(go(120, false, 1)).toBe("Two");
    expect(go(120, false, -1)).toBe("Introduction");
  });
  it("goes to the start of this section first, when well into it", () => { expect(go(800, true, -1)).toBe("One"); });
  it("stops at both ends", () => {
    expect(go(1500, true, 1)).toBeNull();
    expect(go(0, false, -1)).toBeNull();
    expect(go(0, false, 1, [])).toBeNull();
  });
  it("goes to the first heading from the title above it", () => {
    expect(go(-1, false, 1, list.slice(1))).toBe("One");
    expect(go(-1, false, -1, list.slice(1))).toBeNull();
  });
});

describe("moving through a page", () => {
  it("walks through the chapters, however fast", async () => {
    await open(chapters(6));
    expect(here()).toBe("Chapter 1: The harbour");
    expect([step(1), step(1), step(1)]).toEqual(["Chapter 2: A letter", "Chapter 3: The long road", "Chapter 4: Night"]);
    expect(step(-1)).toBe("Chapter 3: The long road");
    expect(page.seen(outlineOf(api)[2].start)).toBe(88);
  });
  it("counts a chapter once its heading is near the top of the window", async () => {
    await open(chapters(6));
    const two = outlineOf(api)[1];
    page.scroll(200 + two.start - 400);
    expect(here()).toBe("Chapter 1: The harbour");
    page.scroll(200 + two.start - 230);
    expect(here()).toBe(two.title);
    // Its heading can still be seen, so "previous" is the chapter before it.
    expect(step(-1)).toBe("Chapter 1: The harbour");
  });
  it("goes to the start of a chapter first when someone has read into it", async () => {
    await open(chapters(6));
    const two = outlineOf(api)[1];
    page.scroll(200 + two.start + 300);
    expect(here()).toBe(two.title);
    expect(step(-1)).toBe(two.title);
    await settle(20);
    expect(step(-1)).toBe("Chapter 1: The harbour");
  });
  it("reaches the last headings, which can’t come to the top any more", async () => {
    await open(`${chapters(3)}<h2>Afterword</h2><p>Short.</p><h2>Thanks</h2><p>Also short.</p>`);
    page.scroll(1e6);
    expect(here()).toBe("Thanks");
    expect(step(1)).toBeNull();
    expect([step(-1), step(-1), step(1), step(1), step(1)]).toEqual(["Afterword", "Chapter 3: The long road", "Afterword", "Thanks", null]);
  });
  it("keeps the way back to where the reading was, not to each chapter passed on the way", async () => {
    await open(chapters(8));
    page.scroll(700);
    const from = page.y;
    step(1); step(1); step(1);
    await settle(20);
    expect(api.back()).toBe(true);
    expect(Math.abs(page.y - from)).toBeLessThan(10);
    expect(api.canGoBack()).toBe(false);
  });
  it("says so at the ends, and when there are no headings", async () => {
    await open("<p>Only words here.</p>");
    expect([step(1), step(-1)]).toEqual([null, null]);
  });
  it("takes the words before the first heading as the very top of the page", async () => {
    await open(`<p>${"Welcome. ".repeat(100)}</p>${chapters(3)}`);
    page.scroll(2000);
    while (step(-1)) await settle(5);
    expect(page.y).toBe(0);
    expect(here()).toBe("Introduction");
  });
  it("gives the heading the focus for a while, and leaves nothing behind on it", async () => {
    await open(chapters(3));
    step(1);
    await settle(90);
    const h = outlineOf(api)[1].el!;
    expect(document.activeElement).toBe(h);
    h.blur();
    expect(h.hasAttribute("tabindex")).toBe(false);
  });
});

describe("the place being read while a sheet lies over the words", () => {
  it("is the same one, found without measuring a long book from its beginning", async () => {
    await open(inParts(chapters(60, 24)));
    const blocks = [...api.root.querySelectorAll("h2, p")], parts = api.root.querySelectorAll(".rd-part");
    expect(parts.length).toBeGreaterThan(4);
    const measured = new Set<Element>();
    const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      measured.add(this);
      const from = api.offsetOf(this, 0);
      return page.box(from, from + this.textContent!.length);
    });
    try {
      (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint = () => null;
      // In the middle of a block, then just past the end of a part.
      for (const [i, further] of [[201, 100], [blocks.indexOf(parts[3].firstElementChild!), 1]] as const) {
        const start = api.offsetOf(blocks[i], 0);
        page.scroll(200 + start + further - 72);
        measured.clear();
        expect(api.position().offset).toBe(start);
        expect([...measured].filter((el) => blocks.includes(el)).length).toBeLessThan(60);
      }
    } finally { boxes.mockRestore(); }
  });
});
