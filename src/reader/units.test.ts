// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "./kit";
import { installDomStubs } from "./test-env";
import { unitsOf } from "./units";

let api: KitApi;
beforeEach(() => {
  installDomStubs();
  document.body.innerHTML = `<article lang="en"><h2>On walking</h2><p>Dr. Lund walked on the hill by the sea. It rained!</p>\n<p> </p><ul><li>One thing, and another.</li></ul></article>`;
  api = create({ root: document.querySelector("article")!, docId: "d" });
});
afterEach(() => api.destroy());

describe("the text in units", () => {
  it("lists paragraphs, headings and list items, and cuts them into sentences and phrases", () => {
    const u = unitsOf(api);
    expect(u.blocks.map((b) => [b.heading, u.text([b.start, b.end])])).toEqual([[true, "On walking"], [false, "Dr. Lund walked on the hill by the sea. It rained!"], [false, "One thing, and another."]]);
    const sentences = u.of(u.blocks[1], "sentence");
    expect(sentences.map(u.text)).toEqual(["Dr. Lund walked on the hill by the sea.", "It rained!"]);
    expect(api.text().slice(...sentences[1])).toBe("It rained!");
    expect(u.of(u.blocks[1], "phrase", 3).map(u.text)).toEqual(["Dr. Lund walked", "on the hill", "by the sea.", "It rained!"]);
    expect(u.of(u.blocks[2], "paragraph").map(u.text)).toEqual(["One thing, and another."]);
  });

  it("finds the unit at a place, and the next and previous ones across paragraphs", () => {
    const u = unitsOf(api), at = api.text().indexOf("hill");
    expect(u.text(u.at(at, "sentence")!)).toBe("Dr. Lund walked on the hill by the sea.");
    const next = u.step(at, 1, "sentence")!;
    expect(u.text(next)).toBe("It rained!");
    expect(u.text(u.step(next[0], 1, "sentence")!)).toBe("One thing, and another.");
    expect(u.text(u.step(at, -1, "sentence")!)).toBe("On walking");
    expect(u.step(0, -1, "sentence")).toBeNull();
    expect(u.step(api.text().length - 1, 1, "sentence")).toBeNull();
    expect(u.text(u.at(api.text().length + 50, "sentence")!)).toBe("One thing, and another.");
  });

  it("isn't led astray by footnote marks", () => {
    api.destroy();
    document.body.innerHTML = `<article lang="en"><p>Small.<sup>1</sup> The second was larger.<sup>2</sup> Nobody saw it.[1] Then it left.</p></article>`;
    api = create({ root: document.querySelector("article")!, docId: "d" });
    const u = unitsOf(api);
    expect(u.of(u.blocks[0], "sentence").map(u.text)).toEqual(["Small.1", "The second was larger.2", "Nobody saw it.[1]", "Then it left."]);
  });

  it("is kept until the text changes", async () => {
    const first = unitsOf(api);
    expect(unitsOf(api)).toBe(first);
    api.root.insertAdjacentHTML("beforeend", "<p>New words.</p>");
    expect(unitsOf(api).blocks).toHaveLength(4);
  });
});
