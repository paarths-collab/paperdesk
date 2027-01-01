// The ideas that run through a library: one name however it is written, what joins them, and what the person changes.
import { describe, expect, it } from "vitest";
import { buildGraph, conceptKey, grams, mention, related, resolve, themes, type AiIdeas, type IdeaEdit, type Input } from "./concepts";

const item = (id: string, tags: string[] = []) => ({ id, tags });
const library = (over: Partial<Input> = {}): Input => ({ items: [], terms: new Map(), ai: new Map(), highlights: [], notes: [], edits: new Map(), ...over });
const marked = (id: string, docId: string, text: string, tags?: string[]) => ({ id, docId, text, note: "", tags });

describe("one name, however it is written", () => {
  it("pays no heed to case, accents, hyphens, plurals or British and American spelling", () => {
    for (const [a, b] of [["Habits", "habit"], ["Self-control", "self control"], ["Café", "cafe"], ["Behaviour", "behaviors"], ["Organisation", "organization"],
      ["colour", "Color"], ["Modelling", "modeling"], ["memories", "Memory"], ["working  memory", "Working Memories"], ["the centre", "the center"]]) expect(conceptKey(a), a).toBe(conceptKey(b));
  });
  it("keeps different words apart", () => {
    for (const [a, b] of [["analysis", "analyse"], ["news", "new"], ["filling", "filing"], ["focus", "focu"], ["adoption", "adaption"]]) expect(conceptKey(a), a).not.toBe(conceptKey(b));
  });
  it("keeps the vowel signs of Hindi", () => {
    expect(conceptKey("आदत")).not.toBe(conceptKey("अदत"));
    expect(grams("अच्छी आदत बनती है।").has(conceptKey("आदत"))).toBe(true);
  });
  it("finds the first sentence that mentions one", () => {
    const text = "Nothing here.\nWe wait. Good habits grow slowly. Habit is all.";
    expect(text.slice(...mention(text, [conceptKey("habit")])!)).toBe("Good habits grow slowly.");
    expect(mention(text, [conceptKey("sleep")])).toBeNull();
  });
});

describe("the map", () => {
  it("is empty for an empty library, and a term of one item alone is no idea", () => {
    expect(buildGraph(library()).ideas.size).toBe(0);
    expect(buildGraph(library({ items: [item("a")], terms: new Map([["a", ["memory"]]]) })).ideas.size).toBe(0);
  });
  it("takes tags, shared terms and what the AI named, and joins highlights and notes that mention them", () => {
    const ai: AiIdeas = { by: "Model", concepts: [{ name: "testing effect", what: "Recalling helps memory.", quote: "q" }], links: [{ from: "testing effects", to: "Memory", how: "helps" }] };
    const g = buildGraph(library({
      items: [item("a", ["Memory"]), item("b")], terms: new Map([["a", ["sleep", "Habits"]], ["b", ["memory", "habit"]]]), ai: new Map([["b", ai]]),
      highlights: [marked("h", "a", "The testing effect is strong")],
      notes: [{ id: "n", title: "Ideas", text: "about habits", links: [] }],
    }));
    expect([...g.ideas.keys()].sort()).toEqual(["habit", "memory", "testingeffect"]);
    expect(g.ideas.get("memory")).toMatchObject({ name: "Memory", items: ["a", "b"] });
    expect(g.ideas.get("testingeffect")).toMatchObject({ items: ["b", "a"], highlights: ["h"] });
    expect(g.ideas.get("habit")!.notes).toEqual(["n"]);
    expect(g.ideas.get("testingeffect")!.near.get("memory")!.how).toBe("helps");
  });
  it("leaves out a term that stands in most of a large library", () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`${i}`));
    const g = buildGraph(library({ items, terms: new Map(items.map((x, i) => [x.id, i < 9 ? ["chapter", ...(i < 2 ? ["sleep"] : [])] : []])) }));
    expect([...g.ideas.keys()]).toEqual(["sleep"]);
  });
  it("renames, joins, separates and hides as the person says", () => {
    const base = library({ items: [item("a", ["focus"]), item("b", ["attention"])] });
    const edits = new Map<string, IdeaEdit>([["focus", { into: "attention" }], ["attention", { name: "Paying attention" }]]);
    const joined = buildGraph({ ...base, edits }).ideas.get("attention")!;
    expect(joined).toMatchObject({ name: "Paying attention", items: ["a", "b"], also: [{ key: "focus", name: "focus" }] });
    expect(buildGraph({ ...base, edits: new Map([["focus", { into: "" }]]) }).ideas.size).toBe(2);
    const hidden = buildGraph({ ...base, edits: new Map([["focus", { hidden: true }]]) });
    expect([...hidden.ideas.keys()]).toEqual(["attention"]);
    expect(hidden.hidden).toEqual([{ key: "focus", name: "focus" }]);
    expect(hidden.byItem.get("a") ?? []).toEqual([]);
  });
  it("joins them all into one when joins go round in a circle", () => {
    const two = new Map([["a", { into: "b" }], ["b", { into: "a" }]]);
    expect(["a", "b"].map((k) => resolve(k, two))).toEqual(["a", "a"]);
    const three = new Map([["c", { into: "a" }], ["a", { into: "b" }], ["b", { into: "c" }], ["d", { into: "b" }]]);
    expect(["a", "b", "c", "d"].map((k) => resolve(k, three))).toEqual(["a", "a", "a", "a"]);
    // As after two devices each joined the other way: one idea with both items, not two that swapped names.
    const g = buildGraph({ ...library({ items: [item("x", ["focus"]), item("y", ["attention"])] }), edits: new Map([["focus", { into: "attention" }], ["attention", { into: "focus" }]]) });
    expect([...g.ideas.values()].map((c) => [c.key, c.name, c.items])).toEqual([["attention", "attention", ["x", "y"]]]);
  });
  it("forgets items that are gone", () => {
    const g = buildGraph(library({ items: [item("a", ["x-ray"])], highlights: [marked("h", "gone", "x ray")] }));
    expect(g.ideas.get("xray")).toMatchObject({ items: ["a"], highlights: [] });
  });
  it("lists the items that share a rare idea before those that share a common one", () => {
    const g = buildGraph(library({ items: [item("me", ["rare", "common"]), item("r", ["rare"]), item("c1", ["common"]), item("c2", ["common"]), item("none")] }));
    expect(related(g, "me").map((r) => [r.docId, r.idea.key])).toEqual([["r", "rare"], ["c1", "common"], ["c2", "common"]]);
    expect(related(g, "none")).toEqual([]);
    expect(themes(g)[0].key).toBe("common");
  });
  it("is worked out quickly for 2,000 items and 5,000 highlights", () => {
    const names = Array.from({ length: 600 }, (_, i) => `term${i}x`), pick = (i: number, k: number) => names[(i * 7 + k * 131) % names.length];
    const items = Array.from({ length: 2000 }, (_, i) => item(`${i}`));
    const start = performance.now();
    const g = buildGraph(library({
      items, terms: new Map(items.map((x, i) => [x.id, Array.from({ length: 12 }, (_, k) => pick(i, k))])),
      highlights: Array.from({ length: 5000 }, (_, i) => marked(`h${i}`, `${i % 2000}`, `some words about ${pick(i, 1)} and more of them here to make a passage`)),
    }));
    expect(g.ideas.size).toBeGreaterThan(100);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
