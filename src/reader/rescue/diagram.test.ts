import { describe, expect, it } from "vitest";
import { arrange, tell, tidy, type Drawing, type DrawingKind } from "./arrange";
import { dated, layout, wrap, type Look, type Plan, type Rect } from "./diagram";

const measure: Look["measure"] = (text, size, bold) => [...text].length * size * (bold ? 0.58 : 0.52);
const node = (id: string, label: string, note = "") => ({ id, label, note });
const link = (from: string, to: string, label = "") => ({ from, to, label });
const drawing = (kind: DrawingKind, nodes: Drawing["nodes"], links: Drawing["links"] = []): Drawing => ({ kind, title: "A drawing", nodes, links, says: "What it shows." });

const WORDS = ["Your mind wanders", "You notice it", "Donaudampfschifffahrtsgesellschaftskapitän", "Go back one paragraph", "https://example.com/a/very/long/address/without/spaces", "Read it again, slowly and out loud", "Rest"];
/** A drawing as the AI would make one, with `n` boxes. */
function made(kind: DrawingKind, n: number): Drawing {
  const nodes = Array.from({ length: n }, (_, i) => node(`n${i}`, (kind === "timeline" ? `${1900 + i}: ` : "") + WORDS[i % WORDS.length], i % 2 ? "" : "A short sentence that says a little more about this box, and then some."));
  const ids = nodes.map((x) => x.id), next = ids.slice(1).map((id, i) => link(ids[i], id, i % 2 ? "" : "leads to this next"));
  const links = kind === "steps" || kind === "timeline" ? next
    : kind === "cycle" ? (n > 1 ? [...next, link(ids[n - 1], ids[0], "and round again")] : [])
    : kind === "map" ? ids.slice(1).map((id, i) => (i > 3 && i % 3 === 0 ? link(ids[i], id, "for example") : link(ids[0], id, "is part of")))
    : ids.slice(2).map((id, i) => link(ids[i % 2], id, i % 3 ? "" : "is always"));
  if (kind === "compare" && n > 4) links.push(link(ids[1], ids[2], "too"));
  return drawing(kind, nodes, links);
}

const cross = (a: Rect, b: Rect, by = 0.5) => a.x + by < b.x + b.w && b.x + by < a.x + a.w && a.y + by < b.y + b.h && b.y + by < a.y + a.h;
/** What is wrong with a plan, in words. */
function faults(plan: Plan, look: Look): string[] {
  const out: string[] = [], { boxes, lines } = plan;
  boxes.forEach((b, i) => {
    if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > plan.width + 0.5 || b.y + b.h > plan.height + 0.5) out.push(`${b.id} sticks out`);
    boxes.slice(i + 1).forEach((o) => { if (cross(b, o)) out.push(`${b.id} lies on ${o.id}`); });
    for (const w of b.words) {
      const wide = look.measure(w.text, w.size, w.bold), left = w.middle ? w.x - wide / 2 : w.x;
      if (left < b.x - 0.5 || left + wide > b.x + b.w + 0.5) out.push(`“${w.text}” runs out of ${b.id}`);
      if (w.y - w.size * 0.8 < b.y - 0.5 || w.y > b.y + b.h) out.push(`“${w.text}” lies above or below ${b.id}`);
    }
  });
  lines.forEach((l, i) => {
    l.points.slice(1).forEach(([x2, y2], k) => {
      const [x1, y1] = l.points[k], seg = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
      if (Math.min(x1, x2) < -0.5 || Math.max(x1, x2) > plan.width + 0.5 || Math.max(y1, y2) > plan.height + 0.5) out.push(`line ${i} leaves the picture`);
      if (x1 !== x2 && y1 !== y2) out.push(`line ${i} runs askew`);
      for (const b of boxes) if (cross({ ...seg, w: Math.max(seg.w, 0.01), h: Math.max(seg.h, 0.01) }, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 }, 0)) out.push(`line ${i} runs through ${b.id}`);
    });
    if (!l.plate) return;
    for (const b of boxes) if (cross(l.plate, b)) out.push(`the words on line ${i} lie on ${b.id}`);
    lines.slice(i + 1).forEach((o) => { if (o.plate && cross(l.plate!, o.plate)) out.push(`words on lines ${i} and later overlap`); });
    if (l.plate.x < -0.5 || l.plate.x + l.plate.w > plan.width + 0.5 || l.plate.y < -0.5) out.push(`the words on line ${i} stick out`);
  });
  return out;
}

describe("the layout of a drawing", () => {
  const kinds: DrawingKind[] = ["steps", "cycle", "map", "compare", "timeline"];
  for (const kind of kinds) {
    it(`keeps every ${kind} apart, inside and readable, for any number of boxes, width and size of letters`, () => {
      for (const n of [1, 2, 3, 4, 5, 9, 12]) for (const width of [276, 316, 346, 520, 716]) for (const size of [14, 15.2, 26]) {
        const look = { width, size, measure }, d = made(kind, n), plan = layout(d, look)!;
        expect({ n, width, size, faults: faults(plan, look) }).toEqual({ n, width, size, faults: [] });
        expect(new Set(plan.boxes.map((b) => b.id)).size, `${kind} ${n} ${width} ${size}`).toBe(n);
        // Every word is in it somewhere.
        const words = plan.boxes.flatMap((b) => b.words.map((w) => w.text)).join(" ").replace(/-? /g, "");
        for (const x of d.nodes) expect(words).toContain(dated(x.label).label.replace(/-? /g, "").slice(0, 20));
      }
    });
  }
  it("has nothing to draw without boxes", () => {
    for (const kind of kinds) expect(layout(drawing(kind, []), { width: 346, size: 15, measure })).toBeNull();
    expect(layout(drawing("map", [node("a", " ", "")]), { width: 346, size: 15, measure })).toBeNull();
  });

  const at = (plan: Plan, id: string) => plan.boxes.find((b) => b.id === id)!;
  it("puts steps down the page with numbers and arrows", () => {
    const plan = layout(made("steps", 3), { width: 346, size: 15, measure })!;
    expect(plan.marks.map((m) => m.text)).toEqual(["1", "2", "3"]);
    expect(at(plan, "n0").y < at(plan, "n1").y && at(plan, "n1").y < at(plan, "n2").y).toBe(true);
    expect(plan.lines.map((l) => [l.head, l.words.map((w) => w.text).join(" ")])).toEqual([[true, "leads to this next"], [true, ""]]);
  });
  it("draws a cycle as a ring where there is room, else as steps that come back up", () => {
    const d = made("cycle", 5), wide = layout(d, { width: 346, size: 15, measure })!, narrow = layout(d, { width: 346, size: 26, measure })!;
    expect(at(wide, "n1").x).toBeGreaterThan(at(wide, "n0").x);
    expect(at(wide, "n4").x).toBe(at(wide, "n0").x);
    expect(at(wide, "n4").y).toBeGreaterThan(at(wide, "n0").y);
    // One arrow into every box.
    expect(wide.lines).toHaveLength(5);
    expect(wide.lines.every((l) => l.head)).toBe(true);
    expect(new Set(narrow.boxes.map((b) => b.x)).size).toBe(1);
    expect(narrow.lines).toHaveLength(5);
    expect(at(narrow, "n4").words.map((w) => w.text).join(" ")).toMatch(/Then it starts again$/);
  });
  it("puts the idea of a map in the middle on a wide screen and on top on a phone", () => {
    const d = made("map", 5), wide = layout(d, { width: 716, size: 15, measure })!, phone = layout(d, { width: 346, size: 15, measure })!;
    const mid = at(wide, "n0"), sides = wide.boxes.filter((b) => b.id !== "n0");
    expect(mid.look).toBe("main");
    expect(sides.some((b) => b.x + b.w < mid.x) && sides.some((b) => b.x > mid.x + mid.w)).toBe(true);
    expect(phone.boxes[0].id).toBe("n0");
    expect(phone.boxes.slice(1).every((b) => b.x > phone.boxes[0].x)).toBe(true);
    // The line down the side is drawn once: each branch goes on where the one before it turned off.
    const starts = phone.lines.filter((l) => l.points[0][0] < phone.boxes[1].x).map((l) => l.points[0][1]);
    expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b));
  });
  it("compares in columns whose rows line up, or one after the other where there is no room", () => {
    const d = drawing("compare", [node("a", "Reading"), node("b", "Listening"), node("a1", "Eyes on the page", "A longer note that takes more than one line here."), node("b1", "Hands free"), node("s", "Both need attention")],
      [link("a", "a1"), link("b", "b1"), link("a", "s"), link("b", "s")]);
    const plan = layout(d, { width: 346, size: 15, measure })!, small = layout(d, { width: 346, size: 26, measure })!;
    expect(at(plan, "a").y).toBe(at(plan, "b").y);
    expect([at(plan, "a1").y, at(plan, "a1").h]).toEqual([at(plan, "b1").y, at(plan, "b1").h]);
    expect(at(plan, "s").w).toBeGreaterThan(at(plan, "a").w * 2 - 1);
    expect(at(plan, "s").words[0].text).toBe("Both");
    expect(small.boxes.map((b) => b.id)).toEqual(["a", "a1", "b", "b1", "s"]);
    expect(at(small, "b").y).toBeGreaterThan(at(small, "a1").y);
  });
  it("puts the date of an event above it", () => {
    expect(dated("1905: Special relativity")).toEqual({ date: "1905", label: "Special relativity" });
    expect(dated("12 March 1930 – The Salt March begins")).toEqual({ date: "12 March 1930", label: "The Salt March begins" });
    expect(dated("1905 Special relativity")).toEqual({ date: "1905", label: "Special relativity" });
    expect(dated("After lunch: rest")).toEqual({ date: "", label: "After lunch: rest" });
    const plan = layout(made("timeline", 2), { width: 346, size: 15, measure })!;
    expect(plan.boxes[0].words[0]).toMatchObject({ text: "1900", tone: "muted", bold: true });
    expect(plan.lines).toHaveLength(1);
  });
});

describe("words in a box", () => {
  const lines = (text: string, width: number) => wrap(text, width, 10, false, measure);
  it("wrap between words, and cut a word only when it doesn't fit by itself", () => {
    expect(lines("one two three", 40)).toEqual(["one two", "three"]);
    expect(lines("Donaudampfschiff ahoi", 42)).toEqual(["Donauda-", "mpfschi-", "ff ahoi"]);
    expect(lines("https://example.com", 42)).toEqual(["https://", "example.", "com"]);
    expect(lines("注意力是有限的資源", 42)).toEqual(["注意力是有限的資", "源"]);
    expect(lines("", 40)).toEqual([]);
  });
  it("keep the vowel signs of other scripts with their letters", () => {
    for (const l of lines("स्वास्थ्यकर्मियों", 26)) expect(l).toMatch(/^\p{L}/u);
  });
});

describe("a drawing that isn't quite right", () => {
  it("loses what can't be drawn, but no box", () => {
    const d = tidy(drawing("steps", [node("a", "**First**"), node("a", "Same id, other box"), node("", "No id"), node("x", "", "Only a note"), node("y", "", "")],
      [link("a", "nowhere"), link("a", "a"), link("a", "x", "`then`"), link("a", "x", "twice"), link("no id", "x")]))!;
    expect(d.nodes.map((n) => [n.label, n.note])).toEqual([["First", ""], ["Same id, other box", ""], ["No id", ""], ["", "Only a note"]]);
    expect(new Set(d.nodes.map((n) => n.id)).size).toBe(4);
    expect(d.links).toEqual([{ from: "a", to: "x", label: "then" }, { from: d.nodes[2].id, to: "x", label: "" }]);
  });
  it("follows the arrows of steps, and tells in words where else they lead", () => {
    const rows = arrange(drawing("steps", [node("c", "Third"), node("a", "First"), node("b", "Second")], [link("a", "b"), link("b", "c"), link("c", "a", "if it slips"), link("a", "c")]))!.rows;
    // The arrows go round here, so the first box given comes first.
    expect(rows.map((r) => r.item.label)).toEqual(["Third", "First", "Second"]);
    expect(rows.map((r) => [r.via, r.also])).toEqual([["", []], ["if it slips", ["Back to “Third”"]], ["", ["Back to “Third”"]]]);
    const straight = arrange(drawing("steps", [node("c", "Third"), node("a", "First"), node("b", "Second")], [link("a", "b"), link("b", "c", "so"), link("a", "c")]))!.rows;
    expect(straight.map((r) => [r.item.label, r.from, r.via, r.also])).toEqual([["First", -1, "", ["Also leads to “Third”"]], ["Second", 0, "", []], ["Third", 1, "so", []]]);
  });
  it("draws no arrow between steps that only stand next to each other", () => {
    const rows = arrange(drawing("steps", [node("a", "Fork"), node("b", "Left"), node("c", "Right")], [link("a", "b"), link("a", "c", "or")]))!.rows;
    expect(rows.map((r) => r.from)).toEqual([-1, 0, -1]);
    expect(rows[0].also).toEqual(["Or: “Right”"]);
    expect(arrange(drawing("steps", [node("a", "One"), node("b", "Two")]))!.rows[1].from).toBe(0);
  });
  it("hangs lost boxes of a map on the middle, and nothing deeper than two", () => {
    const rows = arrange(drawing("map", ["a", "b", "c", "d", "e"].map((x) => node(x, x.toUpperCase())), [link("a", "b"), link("b", "c"), link("c", "d", "gives"), link("e", "a", "causes")]))!.rows;
    expect(rows.map((r) => [r.item.id, r.depth])).toEqual([["a", 0], ["b", 1], ["c", 2], ["d", 2], ["e", 1]]);
    expect(rows[2].also).toEqual(["Gives: “D”"]);
    expect(rows[4].also).toEqual(["Causes: “A”"]);
    const loose = arrange(drawing("map", ["a", "b", "c"].map((x) => node(x, x))))!.rows;
    expect(loose.map((r) => r.depth)).toEqual([0, 1, 1]);
  });
  it("finds the things in a comparison whichever way the arrows point, and makes a map when there are none", () => {
    const nodes = [node("a", "Tea"), node("b", "Coffee"), node("t", "Mild"), node("c", "Strong"), node("d", "Hot")];
    const there = arrange(drawing("compare", nodes, [link("a", "t"), link("b", "c"), link("a", "d"), link("b", "d")]))!, back = arrange(drawing("compare", nodes, [link("t", "a"), link("c", "b"), link("d", "a"), link("d", "b")]))!;
    for (const x of [there, back]) {
      expect(x.kind).toBe("compare");
      expect(x.rows.map((r) => [r.item.id, r.sides])).toEqual([["a", [0]], ["t", [0]], ["b", [1]], ["c", [1]], ["d", [0, 1]]]);
    }
    expect(arrange(drawing("compare", nodes, [link("a", "b", "unlike"), link("a", "t"), link("b", "c")]))!.rows.filter((r) => r.main).map((r) => r.item.id)).toEqual(["a", "b"]);
    const topic = arrange(drawing("compare", [node("x", "Tea"), node("r", "Drinks"), node("y", "Coffee"), node("z", "Water")], [link("r", "x"), link("r", "y"), link("r", "z")]))!;
    expect([topic.kind, topic.rows[0].item.label]).toEqual(["map", "Drinks"]);
    expect(arrange(drawing("compare", nodes.slice(0, 2)))!.rows.map((r) => r.main)).toEqual([true, true]);
  });
});

describe("the same drawing in words", () => {
  it("keeps the order, what hangs under what, and the words on the arrows", () => {
    const map = tell(arrange(drawing("map", [node("a", "Attention"), node("b", "Fatigue", "Being tired"), node("c", "Sleep")], [link("a", "b", "suffers from"), link("b", "c", "needs")]))!);
    expect(map).toEqual([{ via: "", label: "Attention", note: "", more: [], under: [{ via: "suffers from", label: "Fatigue", note: "Being tired", more: [], under: [{ via: "needs", label: "Sleep", note: "", more: [], under: [] }] }] }]);
    const round = tell(arrange(drawing("cycle", [node("a", "One"), node("b", "Two")], [link("a", "b", "then"), link("b", "a", "at night")]))!);
    expect(round.map((t) => [t.via, t.label, t.more])).toEqual([["", "One", []], ["then", "Two", ["Then it starts again (at night)"]]]);
    const again = tell(arrange(drawing("cycle", [node("a", "One"), node("b", "Two")], [link("a", "b"), link("b", "a", "again")]))!);
    expect(again[1].more).toEqual(["Then it starts again"]);
  });
});
