import { describe, expect, it } from "vitest";
import { fillGap } from "../../lib/recall";
import { gapReady, gapWords, hiddenWords, toggleWord } from "./gap";
import { actionFor, cardFor, gapFor, isPhrase, plainPassage, questionFor, wordCardFor, wordOf, type Passage } from "./make";

const passage = (text: string, o: Partial<Passage> = {}): Passage => ({ ...plainPassage(""), text, ...o });
const ABOUT = "Testing yourself is the strongest of these habits. People who close the book and try to remember do better a week later. Memory also needs time.";

describe("a flashcard from a passage", () => {
  it("leaves out the most telling words of a sentence, and brings the sentence it leans on", () => {
    const before = "People who close the book do better a week later than people who read the same page twice.";
    const c = cardFor(passage("Psychologists call this the testing effect.", { before, about: ABOUT }), "Why attention wanders");
    expect(c).toEqual({ kind: "cloze", front: `${before} Psychologists call this the {{testing effect}}.`, back: "testing effect", context: "" });
  });
  it("asks for the marked words when only a few are marked, whole and without their punctuation", () => {
    const c = cardFor(passage("limited resource,", { head: "Attention is a ", tail: " and it is pulled about by whatever is newest.", after: "That is normal." }), "T");
    expect(c.front).toBe("Attention is a {{limited resource}}, and it is pulled about by whatever is newest.");
    expect(c.back).toBe("limited resource");
    // What stands next to it is kept for the answer side.
    expect(c.context).toBe("Attention is a limited resource, and it is pulled about by whatever is newest. That is normal.");
  });
  it("asks a part of a sentence inside the whole of it", () => {
    const c = cardFor(passage("they find it in roughly a third of all the minutes people spend with a text", { head: "Researchers call it mind wandering, and ", tail: ".", about: "Minutes matter. A third is a lot of minutes." }), "T");
    expect(c.kind).toBe("cloze");
    expect(fillGap(c.front)).toBe("Researchers call it mind wandering, and they find it in roughly a third of all the minutes people spend with a text.");
  });
  it("takes the strongest sentence of several, with the rest as its context", () => {
    const text = "Everyone loses the thread now and then. This is not a failure of character.\nAttention is a limited resource, and it is pulled about by whatever is newest, loudest or most worrying.";
    const c = cardFor(passage(text, { about: ABOUT }), "T");
    expect(c.front).toContain("{{Attention}} is a limited resource");
    expect(c.context).toContain("Everyone loses the thread");
    expect(c.context).not.toContain("\n");
  });
  it("asks a plain question when a sentence is too short for a gap", () => {
    const p = passage("Memory also needs time.", { section: "Spacing", about: "Working memory is small." });
    expect(cardFor(p, "Why attention wanders")).toEqual({ kind: "basic", front: "What does “Spacing” say about memory?", back: "Memory also needs time.", context: "" });
    // Before the first heading the item's own title stands in.
    expect(cardFor({ ...p, section: "" }, "Why attention wanders").front).toBe("What does “Why attention wanders” say about memory?");
    expect(questionFor(passage("34%", { section: "Spacing" }), "T")).toMatchObject({ front: "What did you mark in “Spacing”?", back: "34%" });
  });
  it("asks for what stands under a heading", () => {
    const under = "Psychologists call this the testing effect, and it is strong.\nShort line.\nIt helps a bit.\nReading a page again feels easy, but it does very little for memory.";
    expect(cardFor(passage("Why testing works", { under }), "T")).toEqual({
      kind: "basic", front: "What is “Why testing works” about?", context: "",
      back: "Psychologists call this the testing effect, and it is strong. … Reading a page again feels easy, but it does very little for memory.",
    });
    const next = "Testing yourself is the strongest of all these habits. Spacing out what you read makes the memory last.";
    expect(cardFor(passage("How does memory work?", { under: next }), "T")).toMatchObject({ front: "How does memory work?", back: next });
    // Nothing there but short lines: the heading is asked like any other passage.
    expect(cardFor(passage("Working memory", { under: "Four ideas" }), "T").kind).toBe("word");
  });
  it("makes a line of a list a term to learn", () => {
    expect(cardFor(passage("Working memory", { section: "Terms" }), "T")).toEqual({ kind: "word", front: "Working memory", back: "", context: "" });
  });
  it("never cuts a letter in half in Hindi, and copes with braces, huge passages and nothing at all", () => {
    const hi = gapFor(passage("हर दिन थोड़ा पढ़ने से मन शांत रहता है।", { about: "पढ़ना एक आदत है।" }))!;
    expect(hi.front).toBe("हर दिन थोड़ा {{पढ़ने}} से मन शांत रहता है।");
    expect(cardFor(passage("पढ़ना एक आदत है।", { section: "आदत", lang: "hi" }), "T").front).toBe("What does “आदत” say about पढ़ना?");
    const code = cardFor(passage("The template {{name}} is replaced by the name of the reader."), "T");
    expect(code.front.match(/\{\{/g)).toHaveLength(1);
    const long = cardFor(passage(Array.from({ length: 4000 }, (_, i) => `Sentence number ${i} says something about lighthouses and the sea.`).join(" ")), "T");
    expect(long.front.length).toBeLessThan(400);
    expect(long.context.length).toBeLessThan(620);
    expect(questionFor(passage(""), "").front).toBe("What did you mark in “this text”?");
  });
});

describe("the words of a gap", () => {
  const front = "Attention is a limited {{resource}}, and it is pulled about.";
  it("can be tapped one by one; neighbours become one gap", () => {
    expect(gapWords(front).hidden.map(Number).join("")).toBe("0000100000");
    const two = toggleWord(front, 3);
    expect(two).toBe("Attention is a {{limited resource}}, and it is pulled about.");
    expect(hiddenWords(two)).toBe("limited resource");
    expect(toggleWord(two, 4)).toBe("Attention is a {{limited}} resource, and it is pulled about.");
    expect(hiddenWords(toggleWord(front, 0))).toBe("Attention, resource");
  });
  it("needs something hidden and something left", () => {
    expect(gapReady(front)).toBe(true);
    expect(gapReady(toggleWord(front, 4))).toBe(false);
    expect(gapReady("{{Wait}}.")).toBe(false);
  });
  it("keeps the punctuation outside, and words that are only punctuation shown", () => {
    expect(toggleWord("He said “no” – twice.", 2)).toBe("He said “{{no}}” – twice.");
    expect(toggleWord("He said “no” – twice.", 3)).toBe("He said “no” – twice.");
    expect(toggleWord("एक समय चुनें और पढ़ें।", 4)).toBe("एक समय चुनें और {{पढ़ें}}।");
  });
});

describe("a word to learn", () => {
  it("is written as in a dictionary, with its sentence", () => {
    const p = passage("Attention", { tail: " is a limited resource.", about: "What attention does is odd." });
    expect(wordOf(p)).toBe("attention");
    expect(wordCardFor(p, "care")).toEqual({ kind: "word", front: "attention", back: "care", context: "Attention is a limited resource." });
    // A name keeps its capital: it is never written small.
    expect(wordOf(passage("Skerry", { tail: " is far away." }))).toBe("Skerry");
    expect(wordOf(passage("“ennui,”"))).toBe("ennui");
    expect(wordOf(passage("Finn’s", { head: "It was " }))).toBe("Finn");
  });
  it("can be a phrase, but not a passage", () => {
    expect(isPhrase(passage("the other half of the story"))).toBe(true);
    expect(isPhrase(passage("Working memory is the other half of the story here."))).toBe(false);
    expect(isPhrase(passage("one\ntwo"))).toBe(false);
  });
});

describe("an action from a passage", () => {
  it.each([
    ["Put the phone in another room.", "Put the phone in another room"],
    ["• You should put the phone away.", "Put the phone away"],
    ["1. Write down the thought.\n2. Return to the page.", "Write down the thought"],
    ["Small changes make a real difference. The first is to make the next step tiny: one paragraph, or five minutes.", "Make the next step tiny: one paragraph, or five minutes"],
    ["“Choose a time of day when you are awake.”", "Choose a time of day when you are awake"],
    ["You should not skip meals.", "You should not skip meals"],
    ["The question is to what extent it helps.", "The question is to what extent it helps"],
    ["Step 2: Warm the pot first, then pour.", "Warm the pot first, then pour"],
    ["Wait. The waiting is most of it.", "The waiting is most of it"],
    ["He calls it “reading with the lights off.”", "He calls it “reading with the lights off”"],
    ["Wait.", "Wait"],
  ])("%s", (text, action) => { expect(actionFor({ text, lang: "en" })).toBe(action); });
  it("is one short line", () => {
    const line = actionFor({ text: `Try ${"to read a little every day ".repeat(20)}.`, lang: "en" });
    expect(line.length).toBeLessThanOrEqual(121);
    expect(line.endsWith("…")).toBe(true);
    expect(actionFor({ text: "", lang: "en" })).toBe("");
    expect(actionFor({ text: "रोज़ दस मिनट पढ़ें।", lang: "hi" })).toBe("रोज़ दस मिनट पढ़ें");
  });
});
