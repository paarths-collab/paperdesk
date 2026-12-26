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

describe("sentences in pasted and wrapped text", () => {
  it("take a line break for a space", () => {
    expect(s("We meet in the hall of the University of\nEdinburgh, which starts at\n10 in the morning. Please tell\nAnna.")).toEqual(["We meet in the hall of the University of\nEdinburgh, which starts at\n10 in the morning.", "Please tell\nAnna."]);
  });
});

describe("sentences in other turns of speech", () => {
  it.each([
    ["de", "Das können z. B. Wahrnehmungen sein. Am 3. Oktober 1990 war es so weit.", ["Das können z. B. Wahrnehmungen sein.", "Am 3. Oktober 1990 war es so weit."]],
    ["fr", "« Bonjour ! » Puis il est parti.", ["« Bonjour ! »", "Puis il est parti."]],
    ["zh", "他说完了。“我们走吧。”", ["他说完了。", "“我们走吧。”"]],
    ["hi", "डॉ. शर्मा और श्री. वर्मा आए। वे बैठ गए।", ["डॉ. शर्मा और श्री. वर्मा आए।", "वे बैठ गए।"]],
    ["en", "We chose plan B. Then we left. No. It is not. Vitamin C. It helps.", ["We chose plan B.", "Then we left.", "No.", "It is not.", "Vitamin C.", "It helps."]],
    ["en", "He lives in the U.S. She met George W. Bush and A. A. Milne at No. 10.", ["He lives in the U.S.", "She met George W. Bush and A. A. Milne at No. 10."]],
    ["en", "It is small.* Its author says so.", ["It is small.*", "Its author says so."]],
    ["en", "A. The cat sat on the mat.", ["A. The cat sat on the mat."]],
    ["en", "B. He was wrong about the whole of it.", ["B. He was wrong about the whole of it."]],
    ["en", "I. The beginning of the war.", ["I. The beginning of the war."]],
    ["en", "C. All of the above.", ["C. All of the above."]],
    ["en", "Symphony No. IV was next.", ["Symphony No. IV was next."]],
    ["en", "See No. A12 for more.", ["See No. A12 for more."]],
    ["en", "Did she go? No. I stayed. No. 5 is here.", ["Did she go?", "No.", "I stayed.", "No. 5 is here."]],
  ])("%s: %s", (lang, text, want) => expect(s(text, lang)).toEqual(want));
});

describe("a sentence that never ends", () => {
  const over = "so then we went over the hill and down to the river again ".repeat(60).trim();
  it("comes in parts of a few lines, cut between phrases, with nothing lost", () => {
    const parts = cut(over, sentences(over));
    expect(parts.join(" ")).toBe(over);
    expect(parts.length).toBeGreaterThan(8);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(300);
    expect(new Set(parts.slice(1, -1).map((p) => p.split(" ")[0])).size).toBeLessThan(6);
    // The same without spaces between the words, and with ordinary sentences around it.
    const ja = "昨日図書館で本を読みました".repeat(120);
    expect(cut(ja, sentences(ja, "ja")).join("")).toBe(ja);
    expect(sentences(ja, "ja").length).toBeGreaterThan(4);
    const text = `First. S${over.slice(1)}. Last.`, all = cut(text, sentences(text));
    expect([all[0], all[all.length - 1]]).toEqual(["First.", "Last."]);
  });
  it("leaves a merely long sentence whole", () => {
    const long = `It went on, ${"and on, ".repeat(100)}until it stopped.`;
    expect(long.length).toBeLessThan(900);
    expect(sentences(long)).toHaveLength(1);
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
