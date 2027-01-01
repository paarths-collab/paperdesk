import { describe, expect, it } from "vitest";
import { bestOf, passages, readQuery, searchable } from "./match";
import { extract, marked, opening, wordsAt } from "./snippet";

/** Marks in [square brackets], so a whole extract can be read in one line. */
const show = (pieces: { text: string; mark: boolean }[]) => pieces.map((p) => (p.mark ? `[${p.text}]` : p.text)).join("");
function best(text: string, q: string): string {
  const s = searchable(text), terms = readQuery(q);
  return show(extract(s, bestOf(passages(s.folded, terms), 1)[0], terms));
}
const FILL = "Nothing happens in this sentence, which only takes up room. ";

describe("marking", () => {
  const mark = (text: string, q: string) => show(marked(text, readQuery(q)));
  it("marks whole words, and words next to each other as one", () => {
    expect(mark("Reading a deep, deep work", "read deep work")).toBe("[Reading] a [deep], [deep work]");
    expect(mark("The Café", "cafe")).toBe("The [Café]");
    expect(mark("Tea", "coffee")).toBe("Tea");
    expect(mark("", "tea")).toBe("");
  });
  it("marks Hindi words with their signs", () => {
    expect(mark("पढ़ने की आदत", "पढ")).toBe("[पढ़ने] की आदत");
    expect(mark("धीरे-धीरे यह", "धीरे धीरे")).toBe("[धीरे]-[धीरे] यह");
  });
  it("doesn't mark every word that begins with the one letter typed so far", () => {
    expect(mark("Tea and an apple a day", "tea a")).toBe("[Tea] and an apple [a] day");
  });
});

describe("the lines shown of a passage", () => {
  it("are whole sentences when they fit", () => {
    expect(best(`${FILL.repeat(6)}The lamp was lit at dusk. ${FILL.repeat(6)}`, "lamp")).toMatch(/^The \[lamp\] was lit at dusk\. Nothing .*room\.$/);
    expect(best("A lamp.", "lamp")).toBe("A [lamp].");
    expect(best(`${FILL}Dr. J. Smith saw the lamp. ${FILL.repeat(8)}`, "lamp")).toContain("Dr. J. Smith saw the [lamp].");
  });
  it("are cut between words when a sentence is long", () => {
    const text = `${"and on it went ".repeat(40)}past the lamp ${"and on it went ".repeat(40)}.`, line = best(text, "lamp");
    expect(line).toMatch(/^…(on|it|went|and)\b.*past the \[lamp\] and.*\b(on|it|went|and)…$/);
    expect(line.length).toBeLessThan(260);
  });
  it("never run into the next paragraph", () => {
    expect(best("First paragraph\n\nThe lamp stands alone\n\nLast paragraph", "lamp")).toBe("The [lamp] stands alone");
    expect(best("The old lamp\n\nand the harbour below", "lamp harbour")).toBe("The old [lamp] … and the [harbour] below");
  });
  it("show both ends when the words are far apart", () => {
    const line = best(`${FILL.repeat(3)}The lamp was lit. ${FILL.repeat(3)}The harbour was dark. ${FILL.repeat(3)}`, "lamp harbour");
    expect(line).toMatch(/\[lamp\].* … .*\[harbour\]/);
    expect(line.length).toBeLessThan(330);
  });
  it("work without spaces too", () => {
    const line = best("これは長い文章です".repeat(60) + "機械学習の入門" + "これは長い文章です".repeat(60), "機械学習");
    expect(line).toContain("[機械学習]の入門");
    expect(line.length).toBeLessThan(260);
  });
  it("can be just the beginning of a text", () => {
    expect(show(opening("One sentence. Another one.", readQuery("another")))).toBe("One sentence. [Another] one.");
    expect(show(opening(FILL.repeat(9), []))).toBe(FILL.repeat(2).trim());
    expect(opening("", [])).toEqual([]);
  });
});

describe("the words in a link", () => {
  it("come from the same paragraph, enough of them to be found again", () => {
    const text = `Short one\n\n${FILL}It ends with a lamp\n\n${FILL}`;
    expect(wordsAt(text, text.indexOf("Nothing"))).toEqual({ at: text.indexOf("Nothing"), words: FILL.slice(0, 60) });
    const end = wordsAt(text, text.indexOf("lamp"));
    expect(end.words).toMatch(/lamp$/);
    expect(end.words.length).toBeGreaterThan(40);
    expect(text.slice(end.at, end.at + end.words.length)).toBe(end.words);
    expect(wordsAt(text, 6)).toEqual({ at: 0, words: "Short one" });
  });
});
