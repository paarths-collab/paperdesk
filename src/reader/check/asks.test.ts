// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Highlight } from "../../lib/types";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { askAbout, cameUp, gapAsks, nothing, pointAsks } from "./asks";
import { marksIn, partOf, type Part } from "./part";
import { mark, TEXT } from "./test-check";

let api: KitApi;
function text(html: string, marks: Highlight[] = []): Part {
  installDomStubs();
  document.body.innerHTML = `<article>${html}</article>`;
  api = create({ root: document.querySelector("article")!, docId: "d", highlights: marks });
  if (!marks.length) return partOf(api, "here", "", [[0, api.text().length]]);
  const own = marksIn(api);
  return { ...partOf(api, "marks", "", own.map((h) => h._pos)), text: own.map((h) => `${h.text}\n`).join("") };
}
beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(1); });
afterEach(() => { api?.destroy(); document.body.innerHTML = ""; vi.restoreAllMocks(); });

describe("a sentence as a question", () => {
  it("hides its most telling words, and no punctuation with them", () => {
    expect(askAbout("In the first, light splits water molecules and releases oxygen.", "Plants need oxygen. Oxygen is a gas.", "en")).toEqual({ kind: "cloze", front: "In the first, light splits water molecules and releases {{oxygen}}.", back: "oxygen" });
    for (const s of ["Good tea takes about four minutes.", "He called it “the testing effect”, and so do we.", "About 70% of the air is nitrogen."]) {
      const q = askAbout(s, s, "en")!;
      expect(q.back).toMatch(/^[\p{L}\p{N}].*[\p{L}\p{M}\p{N}%]$/u);
      expect(q.front.replace(/\{\{|\}\}/g, "")).toBe(s);
    }
  });
  it("else asks how it goes on, and nothing when it is too short", () => {
    expect(askAbout("It was what it was and so it is with us all.", "", "en")).toEqual({ kind: "basic", front: "How does this go on?\n“It was what it was and …”", back: "… so it is with us all." });
    expect(askAbout("Oh no.", "", "en")).toBeNull();
  });
});

describe("the main points of a part", () => {
  it("are three to five of its own sentences, in the order of the text", () => {
    const part = text(TEXT), points = pointAsks(api, "d", part);
    expect(points).toHaveLength(4);
    const places = points.map((q) => q.at![0]);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const q of points) expect(api.text().slice(...q.at!)).toBe(q.point);
  });
  it("bring the sentence before along when they lean on it", () => {
    const part = text("<p>The process has a name. It is called photosynthesis, and it turns light into sugar in every green leaf.</p><p>Nothing else matters here at all today.</p>");
    expect(pointAsks(api, "d", part).find((q) => q.point!.startsWith("It is called"))!.lead).toBe("The process has a name.");
  });
  it("are its longer lines where a text has no sentences", () => {
    const part = text("<ul><li>Flour, butter, sugar and three eggs</li><li>Salt</li><li>A round tin with a loose bottom</li></ul>");
    expect(pointAsks(api, "d", part).map((q) => q.point)).toEqual(["Flour, butter, sugar and three eggs", "A round tin with a loose bottom"]);
  });
});

describe("sentences with a gap", () => {
  it("ask for what stands out, nothing twice, and others the next time", () => {
    const part = text(TEXT), before = nothing(), seen: string[] = [];
    for (let go = 0; go < 2; go++) {
      const asks = gapAsks(api, "d", part, before);
      expect(asks).toHaveLength(4);
      expect(new Set(asks.map((q) => q.card.back.toLowerCase())).size).toBe(4);
      cameUp(before, asks);
      seen.push(...asks.map((q) => q.card.front));
    }
    expect(new Set(seen).size).toBe(8);
    // What something is called says more than a word of it in the sentence before.
    expect(seen.slice(0, 4).join()).toContain("{{mind wandering}}");
    expect(seen.slice(0, 4).join()).not.toContain("{{mind}}");
  });
  it("come again only when there is nothing else left", () => {
    const part = text("<p>Good tea takes about four minutes. Warm the pot first, then pour the water just after it boils.</p>"), before = nothing();
    const first = gapAsks(api, "d", part, before);
    expect(first).toHaveLength(2);
    cameUp(before, first);
    expect(gapAsks(api, "d", part, before).map((q) => q.card.front)).toEqual(first.map((q) => q.card.front));
  });
});

describe("highlights as questions", () => {
  it("ask for a few marked words in their sentence, and for the first full sentence of a longer passage", () => {
    const part = text(TEXT, [mark("few", "only a few ideas"), mark("more", "with. It makes a small area bright, but it leaves the rest of the room in the dark. When the light moves away from the page, reading carries on"), mark("two", "Working memory is the other half of the story. It holds")]);
    // (“with.” isn't in the text, so that highlight has no place and isn't asked about.)
    const asks = gapAsks(api, "d", part);
    expect(asks.map((q) => q.card.highlightId)).toEqual(expect.arrayContaining(["few", "two"]));
    expect(asks.map((q) => q.card.highlightId)).not.toContain("more");
    expect(asks.find((q) => q.card.highlightId === "few")!.card.front).toMatch(/^It holds \{\{only a few ideas\}\} at once/);
    expect(asks.find((q) => q.card.highlightId === "two")!.card.context).toBe("Working memory is the other half of the story.");
  });
  it("ask once for two marks in one sentence, and for others the next time", () => {
    const marks = ["spotlight", "small area", "understanding stops", "Working memory", "perhaps four", "strongest", "a week later", "Spacing helps", "three days", "The gaps", "further"].map((t, i) => mark(`h${i}`, t));
    const part = text(TEXT, [...marks, mark("same", "works like")]), before = nothing();
    const first = pointAsks(api, "d", part, before);
    expect(first).toHaveLength(5);
    expect(new Set(first.map((q) => q.card.context)).size).toBe(5);
    cameUp(before, first);
    const next = pointAsks(api, "d", part, before);
    expect(next.filter((q) => first.some((x) => x.card.highlightId === q.card.highlightId))).toEqual([]);
  });
});
