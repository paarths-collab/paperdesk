import { describe, expect, it } from "vitest";
import { stem } from "./stem";

describe("the form of a word to compare by", () => {
  // Pairs from Porter's own description of his steps.
  it.each([
    ["caresses", "caress"], ["ponies", "poni"], ["ties", "ti"], ["cats", "cat"], ["feed", "feed"], ["agreed", "agre"], ["plastered", "plaster"], ["bled", "bled"],
    ["motoring", "motor"], ["sing", "sing"], ["conflated", "conflat"], ["troubled", "troubl"], ["sized", "size"], ["hopping", "hop"], ["tanned", "tan"], ["falling", "fall"],
    ["hissing", "hiss"], ["fizzed", "fizz"], ["failing", "fail"], ["filing", "file"], ["happy", "happi"], ["sky", "sky"], ["relational", "relat"], ["conditional", "condit"],
    ["rational", "ration"], ["valency", "valenc"], ["digitizer", "digit"], ["radically", "radic"], ["vietnamization", "vietnam"], ["predication", "predic"], ["operator", "oper"],
    ["feudalism", "feudal"], ["decisiveness", "decis"], ["hopefulness", "hope"], ["callousness", "callous"], ["formality", "formal"], ["sensitivity", "sensit"], ["sensibility", "sensibl"],
    ["triplicate", "triplic"], ["formative", "form"], ["formalize", "formal"], ["electrical", "electr"], ["goodness", "good"], ["revival", "reviv"], ["allowance", "allow"], ["inference", "infer"],
    ["airliner", "airlin"], ["adjustable", "adjust"], ["replacement", "replac"], ["adoption", "adopt"], ["communism", "commun"], ["effective", "effect"], ["probate", "probat"], ["rate", "rate"],
    ["cease", "ceas"], ["controlling", "control"], ["rolling", "roll"],
  ])("%s → %s", (word, form) => { expect(stem(word)).toBe(form); });

  it("brings the forms of a word together", () => {
    for (const family of [["habit", "habits", "habit's"], ["procrastinate", "procrastinating", "procrastination", "procrastinated"], ["study", "studies", "studied"], ["remember", "remembering", "remembered"], ["memory", "memories"], ["distract", "distraction", "distracting"]])
      expect(new Set(family.map(stem)).size, family.join(", ")).toBe(1);
    for (const [a, b] of [["reading", "ready"], ["cat", "category"], ["universe", "uniform"], ["news", "newer"]]) expect(stem(a)).not.toBe(stem(b));
  });

  it("does the same in Hindi, however a word is typed", () => {
    for (const family of [["आदत", "आदतें", "आदतों"], ["किताब", "किताबें", "किताबों"], ["हिन्दी", "हिंदी"], ["पढ़ना", "पढ़ने", "पढ़ता", "पढ\u093cकर"], ["सम्बन्ध", "संबंध", "संबंधों"], ["लड़का", "लड़के", "लड़कों"]])
      expect(new Set(family.map(stem)).size, family.join(", ")).toBe(1);
    expect(stem("आम")).toBe("आम");
  });

  it("leaves everything else alone", () => { for (const w of ["ai", "42", "привет", "h2o", "東京"]) expect(stem(w)).toBe(w); });
});
