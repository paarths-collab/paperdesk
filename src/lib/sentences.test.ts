import { describe, expect, it } from "vitest";
import { phrases, sentences, words } from "./sentences";

const cut = (t: string, ps: [number, number][]) => ps.map(([a, b]) => t.slice(a, b));
const s = (t: string, lang?: string) => cut(t, sentences(t, lang));

describe("sentences", () => {
  it("doesn't stop at abbreviations, initials, numbers or inside a quote", () => {
    expect(s("Dr. Smith met J. R. R. Tolkien, e.g. at 5 p.m. on Jan. 3. They talked, i.e. argued! “Why?” she asked. It cost $3.50... or so. See Fig. 2 for more."))
      .toEqual(["Dr. Smith met J. R. R. Tolkien, e.g. at 5 p.m. on Jan. 3.", "They talked, i.e. argued!", "“Why?” she asked.", "It cost $3.50... or so.", "See Fig. 2 for more."]);
    expect(s("1. Wash the rice. 2. Boil it.")).toEqual(["1. Wash the rice.", "2. Boil it."]);
    expect(s("The U.S. Senate met. It voted.")).toEqual(["The U.S. Senate met.", "It voted."]);
    expect(s("He left in March. May came.")).toEqual(["He left in March.", "May came."]);
  });
  it("handles other languages, spaces and empty text", () => {
    expect(s("यह एक वाक्य है। दूसरा वाक्य यहाँ है!", "hi")).toEqual(["यह एक वाक्य है।", "दूसरा वाक्य यहाँ है!"]);
    expect(s("これは文です。もう一つ。", "ja")).toEqual(["これは文です。", "もう一つ。"]);
    expect(s("  One.\n\n  Two  ")).toEqual(["One.", "Two"]);
    expect(s("   ")).toEqual([]);
    expect(s("No full stop")).toEqual(["No full stop"]);
  });
});

describe("phrases", () => {
  const p = (t: string, n?: number, lang?: string) => cut(t, phrases(t, n, lang));
  it("cuts at punctuation and before small joining words", () => {
    expect(p("The old house on the hill where we lived was sold, because nobody wanted it.", 4))
      .toEqual(["The old house", "on the hill", "where we lived was sold,", "because nobody wanted it."]);
  });
  it("keeps every word once, in order, and never leaves long phrases", () => {
    const t = "Attention grows slowly when it is given room and every small idea led to a larger one, she thought. Yes.";
    for (const n of [3, 4, 5]) {
      const list = p(t, n);
      expect(list.join(" ")).toBe(t);
      for (const x of list) expect(x.split(" ").length).toBeLessThanOrEqual(n + 1);
    }
  });
  it("finds words in text without spaces", () => {
    const t = "私は昨日図書館で本を読みました。";
    expect(words(t, "ja").length).toBeGreaterThan(4);
    expect(cut(t, words(t, "ja")).join("")).toBe(t);
    expect(p(t, 3, "ja").length).toBeGreaterThan(1);
  });
});
