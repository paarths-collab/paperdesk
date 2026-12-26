import { describe, expect, it } from "vitest";
import { words } from "../../lib/sentences";
import { groupWords, itemIsRightToLeft, letters, lettersThatFit, lookAt } from "./letters";

const seen = (word: string, lang = "en") => word.slice(...lookAt(word, lang));
const groups = (text: string, size: number, lang = "en", most?: number) => groupWords(text, words(text, lang), size, lang, most).map((g) => text.slice(g[0][0], g[g.length - 1][1]));

describe("the letter to look at", () => {
  it("is a little before the middle, further in for longer words", () => {
    expect(["a", "of", "the", "words", "reading", "attention", "psychologist"].map((w) => lookAt(w, "en")[0])).toEqual([0, 1, 1, 1, 2, 2, 3]);
    expect(lookAt("Donaudampfschifffahrtsgesellschaft", "de")[0]).toBe(12);
  });
  it("is never a quote, a bracket or a full stop", () => {
    expect(seen("“the")).toBe("h");
    expect(seen("(a)")).toBe("a");
    expect(seen("‘of’,")).toBe("f");
    expect(seen("3.14")).toBe("1");
  });
  it("is a whole letter in every script, with the signs that belong to it", () => {
    expect(seen("क्षमा", "hi")).toBe("मा"); // क्ष is one letter
    expect(letters("विद्यार्थी", "hi").map(([a, b]) => "विद्यार्थी".slice(a, b))).toEqual(["वि", "द्या", "र्थी"]);
    expect(seen("e\u0301te\u0301", "fr")).toBe("t"); // é written as two characters
    expect(letters("سلام", "ar").map(([a, b]) => "سلام".slice(a, b))).toEqual(["س", "لا", "م"]);
    expect(seen("👩‍👩‍👧")).toBe("👩‍👩‍👧");
  });
  it("is something for a word without letters, and nothing for no word", () => {
    expect(seen("—")).toBe("—");
    expect(lookAt("")).toEqual([0, 0]);
  });
});

describe("two or three words together", () => {
  it("stay on one side of a comma or a dash, and short enough to fit", () => {
    expect(groups("When it rains, we stay in and read.", 3)).toEqual(["When it rains,", "we stay in", "and read."]);
    expect(groups("When it rains, we stay in.", 2)).toEqual(["When it", "rains,", "we stay", "in."]);
    expect(groups("one two three", 1)).toEqual(["one", "two", "three"]);
    expect(groups("fundamental misunderstandings everywhere today", 3)).toEqual(["fundamental", "misunderstandings", "everywhere today"]);
    expect(groups("she—after all—left", 2)).toEqual(["she—after all—left"]);
  });
  it("show a web address in parts, cut where it has a slash or a dot, and leave a long word whole", () => {
    const url = "https://www.example.com/articles/2026/why-attention-wanders-and-what-helps";
    const parts = groups(`See ${url} today`, 1);
    expect(parts.join("")).toBe(`See${url}today`);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(40);
    expect(parts[1]).toMatch(/[/.-]$/);
    expect(groups("Donaudampfschifffahrtsgesellschaft", 1, "de")).toEqual(["Donaudampfschifffahrtsgesellschaft"]);
  });
  it("cut a long word in as few parts as possible only when it would be much smaller than the text someone reads", () => {
    expect([lettersThatFit(312, 19), lettersThatFit(312, 36), lettersThatFit(680, 36), lettersThatFit(680, 19), lettersThatFit(100, 36)]).toEqual([40, 22, 40, 40, 12]);
    expect(groups("Rechtsschutzversicherungsgesellschaften prüfen das", 3, "de", 22)).toEqual(["Rechtsschutzversiche", "rungsgesellschaften", "prüfen das"]);
    expect(groups("विश्वविद्यालयों में", 1, "hi", 12).join("")).toBe("विश्वविद्यालयोंमें");
    expect(groups("x".repeat(5000), 1).join("")).toBe("x".repeat(5000));
  });
});

it("knows a text that is read from right to left, also when it begins with a name in Latin letters", () => {
  expect(itemIsRightToLeft("القراءة عادة يومية")).toBe(true);
  expect(itemIsRightToLeft("iPhone הוא מכשיר שאנשים רבים משתמשים בו")).toBe(true);
  expect(itemIsRightToLeft("The word سلام means peace.")).toBe(false);
  expect(itemIsRightToLeft("पढ़ना एक आदत है।")).toBe(false);
  expect(itemIsRightToLeft("")).toBe(false);
});
