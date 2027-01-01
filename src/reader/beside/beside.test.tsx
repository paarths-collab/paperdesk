// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { hrefBeside, parseBeside, targetOfLink } from "./open";
import { anchorFrom, blockAt, blocksOf, indexOf, itemHtml, locate, together } from "./text";

beforeEach(() => { location.hash = ""; document.body.innerHTML = ""; });

describe("what stands beside, in the address", () => {
  it("is read back as it was written", () => {
    location.hash = "#/read/a";
    for (const t of [{ kind: "item", id: "b c" }, { kind: "item", id: "a", at: 40 }, { kind: "item", id: "b", h: "h1" }, { kind: "note", id: "n1" }, { kind: "note", id: "" }] as const) {
      expect(parseBeside(hrefBeside("a", t))).toEqual(t);
    }
    expect(parseBeside("#/read/a")).toBeNull();
    expect(parseBeside("#/read/a?beside=i:")).toBeNull();
  });
  it("keeps the rest of the address, and drops a place that was asked for once", () => {
    location.hash = "#/read/a?preset=tired&at=5&x=words&beside=i%3Ab&bat=9";
    expect(hrefBeside("a", null)).toBe("#/read/a?preset=tired");
    expect(hrefBeside("a", { kind: "item", id: "c" }, { offset: 7, snippet: "two  words" })).toBe("#/read/a?preset=tired&beside=i%3Ac&at=7&x=two+words");
    expect(hrefBeside("other", { kind: "item", id: "a" })).toBe("#/read/other?beside=i%3Aa");
  });
  it("knows which links name something that can stand there", () => {
    expect(targetOfLink("#/read/a?h=h1")).toEqual({ kind: "item", id: "a", h: "h1" });
    expect(targetOfLink("#/read/a?at=12&x=w")).toEqual({ kind: "item", id: "a", at: 12 });
    expect(targetOfLink("#/item/a%20b")).toEqual({ kind: "item", id: "a b" });
    expect(targetOfLink("#/notes/n1")).toEqual({ kind: "note", id: "n1" });
    for (const href of ["#/settings", "#/inbox", "#rd-note", "https://example.org/#/read/a", "#/notes"]) expect(targetOfLink(href)).toBeNull();
  });
});

const draw = (html: string) => { document.body.innerHTML = `<article>${html}</article>`; return document.querySelector<HTMLElement>("article")!; };

describe("places in the side text", () => {
  it("counts a text without HTML as the reader draws it", () => {
    expect(itemHtml({ html: "", text: "One <b>.\n\nTwo." })).toBe("<p>One &lt;b&gt;.</p><p>Two.</p>");
  });
  it("makes a highlight's place from a selection, across elements, without the space around it", () => {
    const root = draw("<h2>Part</h2><p>The <em>lamp</em> was out.</p>"), x = indexOf(root);
    const r = document.createRange();
    r.setStart(root.querySelector("p")!.firstChild!, 3);
    r.setEnd(root.querySelector("p")!.lastChild!, 4);
    const a = anchorFrom(root, x, r)!;
    expect(a).toMatchObject({ text: "lamp was", section: "Part", prefix: "PartThe ", suffix: " out." });
    expect(x.rangeAt(a.start, a.end)!.toString()).toBe("lamp was");
    r.setEnd(r.startContainer, 3);
    expect(anchorFrom(root, x, r)).toBeNull();
    r.selectNode(document.body);
    expect(anchorFrom(root, x, r)).toBeNull();
  });
  it("finds words again when the text has moved, by what stood around them", () => {
    const h = { start: 0, end: 4, text: "lamp", prefix: "second ", suffix: " lit" };
    expect(locate("first lamp out, second lamp lit", h)).toEqual([23, 27]);
    expect(locate("no such word", h)).toBeNull();
    expect(locate("lamp", h)).toEqual([0, 4]);
  });
});

/** Gives an element a place on a page that isn't laid out. */
const at = (el: Element, top: number, height: number) => { el.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect; };

describe("scrolling together", () => {
  const side = (heights: number[], top: number) => {
    const root = draw(heights.map(() => "<p>x</p>").join("")), blocks = blocksOf(root);
    let y = top;
    blocks.forEach((b, i) => { at(b, y, heights[i]); y += heights[i]; });
    at(root, top, y - top);
    return { root, blocks, line: 0 };
  };
  it("shows the same paragraph when both have as many", () => {
    const a = side([100, 100, 100], -150), b = side([300, 40, 300], 0);
    expect(blockAt(a.blocks, 0)).toEqual({ i: 1, into: 0.5 });
    expect(together(a, b)).toBe(320);
  });
  it("goes by the share of the way when they don't", () => {
    const a = side([100, 100], -50), b = side([200, 200, 200, 200], 0);
    expect(together(a, b)).toBe(200);
  });
  it("counts a list's items once, not also the paragraphs inside them", () => {
    expect(blocksOf(draw("<ul><li><p>a</p></li><li>b</li></ul><blockquote><p>c</p></blockquote>")).map((b) => b.tagName)).toEqual(["LI", "LI", "BLOCKQUOTE"]);
  });
});
