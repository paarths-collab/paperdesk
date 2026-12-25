// What a card asks, and how a typed answer is judged: kindly about spelling, strict about meaning.
import { describe, expect, it } from "vitest";
import { asText, gapPieces, gapsOf, judge, mixed, quizOf, quizSides, SAYS, sentenceOf, suggested, verdictOf, wordIn } from "./grade";

const cloze = (front: string) => ({ kind: "cloze" as const, front, back: "", context: "" });

describe("the sides of a card", () => {
  it("cuts a sentence at its gaps", () => {
    expect(gapPieces("Psychologists call this the {{testing effect}}.")).toEqual([{ text: "Psychologists call this the " }, { gap: "testing effect" }, { text: "." }]);
    expect(gapPieces("{{One}} and {{two}}")).toEqual([{ gap: "One" }, { text: " and " }, { gap: "two" }]);
    expect(gapPieces("No gap {here}")).toEqual([{ text: "No gap {here}" }]);
    expect(gapsOf("After {{1}}, {{3}} and {{7}} days")).toEqual(["1", "3", "7"]);
  });

  it("reads the options of a question from the lines under it", () => {
    const sides = quizSides({ question: "What is the testing effect?", options: ["Rereading a page", "Remembering\nby testing", "Reading twice"], right: "Remembering by testing", why: "Reaching for an answer makes it stick." });
    expect(sides.front).toBe("What is the testing effect?\n- Rereading a page\n- Remembering by testing\n- Reading twice");
    expect(quizOf(sides)).toEqual({ question: "What is the testing effect?", options: ["Rereading a page", "Remembering by testing", "Reading twice"], right: "Remembering by testing", why: "Reaching for an answer makes it stick." });
    // The right one is found again when only its writing differs; an exact match wins ("-5" isn't "5").
    expect(quizOf({ front: "Which?\n- one\n- Two", back: "two." })!.right).toBe("Two");
    expect(quizOf({ front: "Minus two and minus three?\n- 5\n- -5", back: "-5" })!.right).toBe("-5");
    // Nothing to choose from: asked like any other question.
    expect(quizOf({ front: "Which?\n- one\n- two", back: "three" })).toBeNull();
    expect(quizOf({ front: "Why?", back: "Because." })).toBeNull();
  });

  it("mixes the options the same way each time it is asked, and leaves “All of these” last", () => {
    const list = ["a", "b", "c", "d"];
    expect(mixed(list, "card-1:0")).toEqual(mixed(list, "card-1:0"));
    expect([...mixed(list, "card-1:0")].sort()).toEqual(list);
    expect(new Set(Array.from({ length: 30 }, (_, i) => mixed(list, `card-1:${i}`)[0])).size).toBe(4);
    expect(mixed(["a", "b", "All of these"], "x")).toEqual(["a", "b", "All of these"]);
  });

  it("gives every kind as two short texts", () => {
    expect(asText({ kind: "basic", front: "Q", back: "A" })).toEqual({ ask: "Q", answer: "A" });
    expect(asText(cloze("The {{testing}} effect"))).toEqual({ ask: "The _____ effect", answer: "testing" });
    expect(asText({ kind: "cloze", front: "No gap", back: "A" })).toEqual({ ask: "No gap", answer: "A" });
    expect(asText({ kind: "quiz", front: "Which?\n- one\n- two", back: "two\nBecause." })).toEqual({ ask: "Which?", answer: "two" });
    expect(sentenceOf(cloze("The {{testing}} effect"))).toBe("The testing effect");
    expect(sentenceOf({ kind: "word", front: "clause", context: "A sentence with several clauses." })).toBe("A sentence with several clauses.");
  });
});

describe("a word in its sentence", () => {
  const marked = (s: string, w: string) => { const at = wordIn(s, w); return at && s.slice(...at); };
  it("finds it whatever its ending and capitals, but not inside another word", () => {
    expect(marked("A long sentence with several clauses can fill it.", "Clause")).toBe("clauses");
    expect(marked("The café by the river.", "cafe")).toBe("café");
    expect(marked("Unclear, then clear.", "clear")).toBe("clear");
    expect(marked("पढ़ना एक आदत है।", "आदत")).toBe("आदत");
    expect(marked("Nothing here.", "clause")).toBeNull();
    expect(marked("Nothing here.", " ")).toBeNull();
  });
});

describe("a typed answer", () => {
  it.each([
    ["Testing Effect", "testing effect"], ["the testing effect", "testing effect"], ["  testing-effect. ", "testing effect"], ["testingeffect", "testing effect"],
    ["cafe", "café"], ["dont", "don’t"], ["1900", "1,900"], ["3,5", "3.5"], ["4", "four"], ["Four", "4"], ["71", "71%"], ["vitamin a", "Vitamin A"],
  ])("takes “%s” for “%s”", (typed, wanted) => expect(judge(typed, wanted)).toBe("right"));

  it.each([["testing efect", "testing effect"], ["tesitng effect", "testing effect"], ["clause", "clauses"], ["atention", "attention"], ["ryhthm", "rhythm"]])(
    "forgives a letter: “%s” for “%s”", (typed, wanted) => expect(judge(typed, wanted)).toBe("typo"));

  it.each([["testing", "testing effect"], ["working memory", "memory"], ["hypertension", "hypotension"], ["maximise", "minimise"]])(
    "says nearly to “%s” for “%s”", (typed, wanted) => expect(judge(typed, wanted)).toBe("nearly"));

  it.each([["spotlight", "attention"], ["17%", "71%"], ["34", "3.4"], ["cart", "cat"], ["atypical", "typical"], ["illegal", "legal"], ["1890", "1980"], ["?", "attention"]])(
    "doesn’t take “%s” for “%s”", (typed, wanted) => expect(judge(typed, wanted)).toBe("wrong"));

  it("knows the ways to write a Devanagari word, but not another vowel sign", () => {
    expect(judge("हिंदी", "हिन्दी")).toBe("right");
    expect(judge("आंख", "आँख")).toBe("right");
    expect(judge("पढना", "पढ़ना")).toBe("right"); // without the dot, however it is stored
    expect(judge("क\u093cलम", "\u0958लम")).toBe("right");
    expect(judge("३० दिन।", "30 दिन")).toBe("right");
    expect(judge("आदत", "आदत")).toBe("right");
    expect(judge("काल", "कल")).toBe("wrong");
    expect(judge("ध्यन", "ध्यान")).toBe("typo");
    expect(judge("शांत", "आदत")).toBe("wrong");
  });

  it("says nothing when nothing was typed", () => {
    expect(judge("  ", "attention")).toBeNull();
    expect(verdictOf(cloze("The {{testing}} effect"), [])).toBeNull();
    expect(verdictOf(cloze("The {{testing}} effect"), [""])).toBeNull();
    expect(verdictOf({ kind: "basic", front: "Q", back: "A" }, ["A"])).toBeNull();
  });

  it("weighs all gaps of a sentence together", () => {
    const c = cloze("After {{one}}, {{three}} and {{seven}} days");
    expect(verdictOf(c, ["1", "3", "7"])).toBe("right");
    expect(verdictOf(c, ["1", "3", "sevn"])).toBe("typo");
    expect(verdictOf(c, ["1", "3"])).toBe("nearly");
    expect(verdictOf(c, ["2", "", "9"])).toBe("wrong");
  });

  it("checks a picked option, and puts an answer forward", () => {
    const quiz = { kind: "quiz" as const, front: "Which?\n- one\n- two", back: "two" };
    expect(verdictOf(quiz, ["two"])).toBe("right");
    expect(verdictOf(quiz, ["one"])).toBe("wrong");
    expect(verdictOf(quiz, [])).toBeNull();
    expect([null, "right", "typo", "nearly", "wrong"].map((v) => suggested(v as never))).toEqual(["good", "good", "good", "hard", "again"]);
    expect(Object.values(SAYS).join(" ")).not.toMatch(/!|incorrect|failed/i);
  });
});
