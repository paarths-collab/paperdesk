import { describe, expect, it } from "vitest";
import { markdownToDoc, docToText } from "./notesMarkdown";
import { asWritten, begin, forSending, join, levelOf, mentions, PROMPT_MAX, starters, tongueOf } from "./teach";

describe("whether a point turns up in what someone said", () => {
  const point = "Testing yourself is the strongest of these habits.";
  it("matches words kindly: other endings, capitals and accents", () => {
    expect(mentions(point, "you should TEST yourself, it’s the strongest habit", "en")).toBe(true);
    expect(mentions("Spacing reviews helps memory.", "space your review sessions", "en")).toBe(true);
  });
  it("doesn’t take one shared word, or none, for the point", () => {
    expect(mentions(point, "habits are nice", "en")).toBe(false);
    expect(mentions(point, "I don't know", "en")).toBe(false);
    expect(mentions(point, "", "en")).toBe(false);
  });
  it("asks for them in one sentence, so that everyday words strewn about don’t count", () => {
    const essay = "People who close the book and try to remember do better a week later than people who read the same page twice.";
    expect(mentions(essay, "closing the book and trying to remember is better than reading a page twice", "en")).toBe(true);
    expect(mentions(essay, "I forget a page in a week.\nMy book is closed. People say I should read.", "en")).toBe(false);
  });
  it("works in Hindi", () => {
    expect(mentions("हर दिन थोड़ा पढ़ने से मन शांत रहता है।", "रोज़ पढ़ना अच्छा है क्योंकि इससे मन शांत होता है", "hi")).toBe(true);
    expect(mentions("हर दिन थोड़ा पढ़ने से मन शांत रहता है।", "चाय अच्छी होती है", "hi")).toBe(false);
  });
});

describe("the words of an explanation", () => {
  it("offers ways to begin that aren’t used yet, in Hindi for a Hindi text", () => {
    expect(starters("", "en")).toHaveLength(3);
    expect(starters(begin("", "This part is about"), "en")).toEqual(["The main point is", "It matters because"]);
    expect(starters("", "hi-IN")[0]).toMatch(/हिस्सा/);
    expect(tongueOf("en", "पढ़ना एक आदत है।")).toBe("hi");
    expect(tongueOf("de", "Lesen ist gut.")).toBe("de");
    expect(begin("It is about tea.", "It matters because")).toBe("It is about tea.\nIt matters because ");
    expect(join("", " spoken ")).toBe("spoken");
    expect(join("typed ", "spoken")).toBe("typed spoken");
  });
  it("sends a long one in two parts, losing nothing", () => {
    expect(forSending("short")).toEqual({ prompt: "My explanation:\n\nshort", rest: "" });
    const long = Array.from({ length: 1500 }, (_, i) => `word${i}`).join(" "), sent = forSending(long);
    expect(sent.prompt.length).toBeLessThanOrEqual(PROMPT_MAX);
    expect(`${sent.prompt.replace("My explanation:\n\n", "")} ${sent.rest}`).toBe(long);
  });
  it("goes into a note exactly as said, never as formatting", () => {
    const said = "# not a heading\n1. not a list *or* [a link](x) <b>";
    expect(docToText(markdownToDoc(asWritten(said))).split("\n").filter(Boolean)).toEqual(said.split("\n"));
  });
  it("turns what was had into a level of following, when there was anything to have", () => {
    expect(levelOf(3, 3)).toBe(5);
    expect(levelOf(0, 4)).toBe(1);
    expect(levelOf(1, 2)).toBe(3);
    expect(levelOf(0, 0)).toBeUndefined();
  });
});
