import { describe, expect, it } from "vitest";
import { gapQuestion, keySentences, keyTerms } from "./gist";
import { fillGap, hideGap } from "./recall";

const TEXT = `What attention does

Attention works like a spotlight. It makes a small area bright and leaves the rest in the dark. When the light moves away from the page, reading carries on, but understanding stops.

Working memory is the other half of the story. It holds only a few ideas at once, perhaps four, and a long sentence can fill working memory before the sentence is finished.

Testing yourself is the strongest of these habits. People who close the book and try to remember do better a week later than people who read the same page twice. Psychologists call this the testing effect.

Why?`;
const cut = (t: string, list: [number, number][]) => list.map(([a, b]) => t.slice(a, b));

describe("key terms", () => {
  it("finds what the text keeps talking about, two words together as one", () => {
    const terms = keyTerms(TEXT, 6).map((t) => t.toLowerCase());
    expect(terms).toContain("working memory");
    expect(terms).not.toContain("the");
    expect(terms).not.toContain("people");
  });
  it("counts a word and its plural together, and copes with nothing", () => {
    expect(keyTerms("A habit grows. Habits need a cue. The habit stays.", 1)).toEqual(["habit"]);
    expect(keyTerms("")).toEqual([]);
    expect(keyTerms("It is what it is.")).toEqual([]);
  });
  it("works in Hindi", () => {
    expect(keyTerms("पढ़ना एक आदत है। आदत धीरे-धीरे बनती है। अच्छी आदत काम आती है।", 1)).toEqual(["आदत"]);
    // Whole words, with the vowel sign after the last letter.
    expect(keyTerms("स्मृति कमज़ोर नहीं है। दोहराने से स्मृति बढ़ती है। स्मृति को समय चाहिए।", 1)).toEqual(["स्मृति"]);
    expect(gapQuestion("दोहराने से स्मृति धीरे-धीरे बहुत मज़बूत बनती है।", "स्मृति और स्मृति")?.back).toBe("स्मृति");
  });
});

describe("key sentences", () => {
  it("gives whole sentences in reading order, never a heading or a question", () => {
    const out = cut(TEXT, keySentences(TEXT, 3));
    expect(out).toHaveLength(3);
    expect(out.every((s) => /^[A-Z].*\.$/s.test(s))).toBe(true);
    expect(out.map((s) => TEXT.indexOf(s))).toEqual([...out.map((s) => TEXT.indexOf(s))].sort((a, b) => a - b));
    expect(out.join(" ")).not.toContain("What attention does");
    expect(out.join(" ")).toMatch(/working memory/i);
  });
  it("doesn't pick the same thing twice", () => {
    const same = "The harbour closed in 1901 because the river moved away from it. The harbour closed in 1901 because the river had moved away. Bakers left first, and the school followed two winters later.";
    const out = cut(same, keySentences(same, 2));
    expect(out.some((s) => s.startsWith("Bakers"))).toBe(true);
  });
  it("gives what there is when the text is short", () => {
    expect(keySentences("Too short.", 3)).toEqual([]);
    expect(keySentences("", 3)).toEqual([]);
  });
});

describe("a question with a gap", () => {
  it("hides the name something is given", () => {
    expect(gapQuestion("Psychologists call this the testing effect.")).toEqual({ front: "Psychologists call this the {{testing effect}}.", back: "testing effect" });
  });
  it("hides a figure, whole", () => {
    expect(gapQuestion("They find it in roughly 34% of all reading time.")?.back).toBe("34%");
    expect(gapQuestion("A review after 7 days holds an idea for months.")?.back).toBe("7 days");
  });
  it("hides the most important words otherwise, and never the first ones", () => {
    const q = gapQuestion("A long sentence can fill working memory before it is finished.", TEXT)!;
    expect(q.back).toBe("working memory");
    expect(hideGap(q.front)).toBe("A long sentence can fill _____ before it is finished.");
    expect(fillGap(q.front)).toBe("A long sentence can fill working memory before it is finished.");
    expect(gapQuestion("Attention moves on when nobody holds it here.", "attention attention attention")?.front.startsWith("{{")).toBe(false);
  });
  it("hides whole words in Hindi, with their vowel signs", () => {
    expect(gapQuestion("एक समय चुनें और उसी समय पढ़ें।", "", "hi")?.back).toBe("चुनें");
    expect(gapQuestion("आदत धीरे-धीरे बनती है, जल्दी में नहीं।", "", "hi")?.back).toMatch(/^(बनती|जल्दी|धीरे-धीरे)$/);
  });
  it("rather hides words that the sentence doesn’t say again", () => {
    expect(gapQuestion("Take the river road when the river is low in summer.", "river river river")?.back).not.toBe("river");
    expect(gapQuestion("So it was a river, and only a river, all the same.", "river")?.back).toBe("river");
  });
  it("gives nothing for a sentence that says too little", () => {
    expect(gapQuestion("It was so.")).toBeNull();
    expect(gapQuestion("And so it was, as it is.")).toBeNull();
  });
});
