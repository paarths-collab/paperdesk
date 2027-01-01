import { describe, expect, it } from "vitest";
import { DEFAULT_MEANINGS } from "../../lib/meanings";
import { DEFAULT_COLORS } from "../../lib/palette";
import type { Card, Highlight, Task } from "../../lib/types";
import type { Section } from "../kit";
import { addTags, bySection, cameOf, hasTag, isKind, kindsOf, tagsOf, withoutCard } from "./list";

const h = (id: string, color: string, o: Partial<Highlight> = {}) => ({ id, color, text: id, tags: [], start: 0, ...o }) as unknown as Highlight;
const settings = { meanings: DEFAULT_MEANINGS, colors: DEFAULT_COLORS };

describe("what the colours in use stand for", () => {
  it("counts them, in the order of the menu, with colours that left the menu last", () => {
    const list = [h("a", "pink"), h("b", "orange"), h("c", "yellow"), h("d", "yellow")];
    expect(kindsOf(list, settings).map((k) => [k.label, k.count, k.colors, k.does])).toEqual([["Important", 2, ["yellow"], "important"], ["New vocabulary", 1, ["orange"], "word"], ["Pink", 1, ["pink"], undefined]]);
    expect(kindsOf([], settings)).toEqual([]);
  });
  it("two colours that mean the same are one; two names for the same effect are two", () => {
    const meanings = { yellow: { label: "", does: "new" as const }, blue: { label: "", does: "new" as const }, lime: { label: "Facts", does: "new" as const } };
    const list = [h("a", "yellow"), h("b", "blue"), h("c", "lime")], kinds = kindsOf(list, { meanings, colors: ["lime", "yellow", "blue"] });
    expect(kinds.map((k) => [k.label, k.count])).toEqual([["Facts", 1], ["New knowledge", 2]]);
    expect(list.filter((x) => isKind(x, kinds[1], meanings)).map((x) => x.id)).toEqual(["a", "b"]);
  });
});

describe("tags", () => {
  it("are counted whatever their capitals, most used first", () => {
    const list = [h("a", "yellow", { tags: ["Exam", "sleep"] }), h("b", "blue", { tags: ["exam"] }), h("c", "blue", { tags: undefined })];
    expect(tagsOf(list)).toEqual([{ name: "Exam", count: 2 }, { name: "sleep", count: 1 }]);
    expect(list.filter((x) => hasTag(x, "EXAM"))).toHaveLength(2);
  });
  it("can be typed with a #, several at once, and never twice", () => {
    expect(addTags(["exam"], " #memory,  Exam , long   term,, #")).toEqual(["exam", "memory", "long term"]);
    expect(addTags(undefined, "x".repeat(90))[0]).toHaveLength(40);
    expect(addTags(["exam"], "  ")).toEqual(["exam"]);
  });
});

describe("by section", () => {
  it("goes by where a highlight is now, not by the heading it was saved with", () => {
    const sections = [{ title: "Introduction", start: 0, end: 100 }, { title: "One", start: 100, end: 200 }, { title: "Two", start: 200, end: 300 }] as Section[];
    const list = [h("a", "yellow", { start: 10 }), h("b", "yellow", { start: 210, section: "Old name" }), h("c", "yellow", { start: 299 }), h("d", "yellow", { start: 900 })];
    expect(bySection(list, sections, (x) => x.start).map((p) => [p.section.title, p.items.map((x) => x.id)])).toEqual([["Introduction", ["a"]], ["Two", ["b", "c", "d"]]]);
  });
});

describe("what came of them", () => {
  const card = (id: string, highlightId: string, o: Partial<Card> = {}) => ({ id, highlightId, kind: "basic", front: id, ...o }) as Card;
  it("is found by the highlight", () => {
    const came = cameOf({ cards: [card("1", "a"), card("2", "a"), card("3", "")], tasks: [{ id: "t", highlightId: "b" } as Task] });
    expect([came.size, came.get("a")?.cards.length, came.get("b")?.tasks.length, came.get("c")]).toEqual([2, 2, 1, undefined]);
  });
  it("the ones with a card meaning and no card are left to make; a word that is known is not", () => {
    const list = [h("new", "blue"), h("had", "blue"), h("word", "orange", { text: "Ennui" }), h("known", "orange", { text: " mind wandering " }), h("plain", "pink"), h("important", "yellow")];
    const cards = [card("1", "had"), card("2", "elsewhere", { kind: "word", front: "Mind wandering" })];
    expect(withoutCard(list, cards, DEFAULT_MEANINGS).map((x) => x.id)).toEqual(["new", "word"]);
  });
});
