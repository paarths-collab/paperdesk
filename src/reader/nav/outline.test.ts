// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { chapterOf, countIn, hasHeadings, inMinutes, indexAt, minutesIn, outlineOf, toEntries, toShow } from "./outline";
import { chapters } from "./test-page";

let api: KitApi | null = null;
function open(html: string): KitApi {
  installDomStubs();
  const root = document.createElement("article");
  root.innerHTML = html;
  document.body.append(root);
  return (api = create({ root }));
}
afterEach(() => { api?.root.remove(); api?.destroy(); api = null; });
const shape = (a: KitApi) => outlineOf(a).map((e) => `${"  ".repeat(e.level - 1)}${e.title}`);

describe("the contents of an item", () => {
  it("lists sections with the smaller headings inside them, and where each part ends", () => {
    const a = open("<p>Hello there.</p><h2>One</h2><p>First.</p><h3>One, part a</h3><p>Aaa.</p><h3>One, part b</h3><p>Bbb.</p><h2>Two</h2><p>Second.</p>");
    expect(shape(a)).toEqual(["Introduction", "One", "  One, part a", "  One, part b", "Two"]);
    const text = a.text(), parts = outlineOf(a).map((e) => text.slice(e.start, e.end));
    expect(parts[0]).toBe("Hello there.");
    expect(parts[1]).toBe("OneFirst.One, part aAaa.One, part bBbb.");
    expect(parts[2]).toBe("One, part aAaa.");
    expect(parts[4]).toBe("TwoSecond.");
  });
  it("lists a text that has only smaller headings", () => {
    expect(shape(open("<h3>Dough</h3><p>Mix.</p><h3>Baking</h3><p>Bake.</p>"))).toEqual(["Dough", "Baking"]);
  });
  it("knows when there is nothing to list", () => {
    for (const html of ["<p>One.</p><p>Two.</p>", "<p>Only one paragraph.</p>", ""]) {
      const a = open(html);
      expect(hasHeadings(outlineOf(a))).toBe(false);
      a.root.remove();
    }
  });
  it("leaves out headings without words, and what is under them belongs to the part before", () => {
    const a = open("<h2>One</h2><p>First.</p><h2><img alt=''></h2><p>More.</p><h2>Two</h2><p>Second.</p>");
    expect(shape(a)).toEqual(["One", "Two"]);
    expect(a.text().slice(outlineOf(a)[0].start, outlineOf(a)[0].end)).toBe("OneFirst.More.");
  });
  it("doesn’t show Introduction twice", () => {
    expect(shape(open("<p>By way of welcome.</p><h2>Introduction</h2><p>Text.</p>"))).toEqual(["Beginning", "Introduction"]);
  });
  it("takes headings in any order", () => {
    const list = toEntries([{ title: " B \n b ", level: 1, start: 50, el: null }, { title: "a", level: 2, start: 20, el: null }, { title: "A", level: 1, start: 0, el: null }], 100);
    expect(list.map((e) => [e.title, e.start, e.end])).toEqual([["A", 0, 50], ["a", 20, 50], ["B b", 50, 100]]);
  });
  it("is made once for a text", () => {
    const a = open(chapters(3));
    expect(outlineOf(a)).toBe(outlineOf(a));
  });
});

describe("finding a place in the contents", () => {
  const long = toEntries(Array.from({ length: 60 }, (_, i) => [
    { title: `Chapter ${i + 1}${i === 40 ? " Café" : ""}`, level: 1 as const, start: i * 100, el: document.createElement("h2") },
    { title: `Part of ${i + 1}`, level: 2 as const, start: i * 100 + 50, el: document.createElement("h3") },
  ]).flat(), 6000);
  it("knows the part a place is in, and its chapter", () => {
    expect(indexAt(long, 0)).toBe(0);
    expect(indexAt(long, 49)).toBe(0);
    expect(indexAt(long, 50)).toBe(1);
    expect(indexAt(long, 5999)).toBe(119);
    expect(indexAt(long, -1)).toBe(0);
    expect(chapterOf(long, 119)).toBe(118);
  });
  it("shows a long list as chapters, with the parts of the one you are in", () => {
    const list = toShow(long, indexAt(long, 760)).map((i) => long[i].title);
    expect(list).toHaveLength(61);
    expect(list.slice(6, 10)).toEqual(["Chapter 7", "Chapter 8", "Part of 8", "Chapter 9"]);
  });
  it("shows everything when the list is short", () => { expect(toShow(long.slice(0, 20), 0)).toHaveLength(20); });
  it("finds words in any title, whatever the accents", () => {
    expect(toShow(long, 0, "cafe").map((i) => long[i].title)).toEqual(["Chapter 41 Café"]);
    expect(toShow(long, 0, "part 12").map((i) => long[i].title)).toEqual(["Part of 12"]);
    expect(toShow(long, 0, "dragon")).toEqual([]);
  });
});

describe("how long and how much", () => {
  it("shares the minutes of the item out by length", () => {
    expect(minutesIn({ title: "One", start: 0, end: 5000 }, 10_000, 20)).toBe(10);
    expect(minutesIn({ title: "One", start: 0, end: 100 }, 10_000, 20)).toBe(1);
    expect(minutesIn({ title: "Only a heading", start: 0, end: 20 }, 10_000, 20)).toBe(0);
    expect(minutesIn({ title: "One", start: 0, end: 0 }, 0, 1)).toBe(0);
  });
  it("says hours when there are some", () => {
    expect([inMinutes(4), inMinutes(60), inMinutes(95)]).toEqual(["4 min", "1 h", "1 h 35 min"]);
  });
  it("counts highlights where they are, a chapter with its parts", () => {
    const list = toEntries([{ title: "A", level: 1, start: 0, el: null }, { title: "a", level: 2, start: 50, el: null }, { title: "B", level: 1, start: 100, el: null }], 200);
    expect(countIn(list, [0, 10, 60, 99, 100])).toEqual([4, 2, 1]);
    expect(countIn(list, [])).toEqual([0, 0, 0]);
  });
});
