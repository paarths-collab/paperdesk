import { describe, expect, it } from "vitest";
import { colorFor, DEFAULT_MEANINGS, labelOf, MEANINGS, meaningOf, validMeanings, withMeaning } from "./meanings";
import { DEFAULT_COLORS, HL_COLORS } from "./palette";
import { mergeComfort, mergeModes, modeNames, validNames, validNeeds, DEFAULT_COMFORT, DEFAULT_MODES } from "./reading";
import type { Highlight } from "./types";

describe("highlight meanings", () => {
  it("gives the six colours of the menu a meaning and a name", () => {
    expect(MEANINGS.map((m) => m.color)).toEqual(DEFAULT_COLORS);
    expect(MEANINGS.every((m) => HL_COLORS.some((c) => c.id === m.color))).toBe(true);
    expect(DEFAULT_COLORS.map((c) => labelOf(c))).toEqual(["Important", "New knowledge", "Confusing", "Actionable", "Interesting idea", "New vocabulary"]);
    expect(meaningOf("green")).toBe("action"); // an old name for mint
    expect([labelOf("pink"), meaningOf("pink")]).toEqual(["Pink", undefined]);
  });
  it("lets people rename a colour, change what it does, or leave it plain", () => {
    const mine = validMeanings({ yellow: { label: "  Quotes to   keep ", does: "none" }, pink: { label: "", does: "word" }, nonsense: { does: "new" }, blue: { does: "bogus" } })!;
    expect(mine).toEqual({ yellow: { label: "Quotes to keep", does: "none" }, pink: { label: "", does: "word" } });
    expect([labelOf("yellow", mine), meaningOf("yellow", mine)]).toEqual(["Quotes to keep", undefined]);
    expect([labelOf("pink", mine), meaningOf("pink", mine)]).toEqual(["New vocabulary", "word"]);
    expect([labelOf("blue", mine), meaningOf("blue", mine)]).toEqual(["Blue", undefined]);
    expect(colorFor("word", mine)).toBe("pink");
    expect(colorFor("action", mine)).toBeUndefined();
    expect(validMeanings("x")).toBeNull();
    expect(validMeanings({})).toEqual({});
  });
  it("finds the colour for a meaning, the menu's first", () => {
    const two = { ...DEFAULT_MEANINGS, lime: { label: "", does: "new" as const } };
    expect(colorFor("new", two)).toBe("blue");
    expect(colorFor("new", two, ["lime", "blue"])).toBe("lime");
    expect(withMeaning([{ color: "coral" }, { color: "yellow" }] as Highlight[], "confusing")).toHaveLength(1);
  });
});

describe("reading settings", () => {
  it("keeps values inside their limits and unknown ones out", () => {
    expect(mergeModes(DEFAULT_MODES, { guide: "phrase", phrase: 9, wpm: 10, chunk: 0, spotlight: "yes", ruler: true })).toEqual({ ...DEFAULT_MODES, guide: "phrase", phrase: 5, wpm: 80, chunk: 1, ruler: true });
    expect(mergeComfort(DEFAULT_COMFORT, { letter: 5, word: -1, para: "huge", contrast: "soft" })).toEqual({ letter: 0.12, word: 0, para: "normal", contrast: "soft" });
    expect(modeNames({ ...DEFAULT_MODES, guide: "sentence", bionic: true })).toEqual(["sentence", "bionic"]);
    expect(validNeeds(["slow", "focus", "bogus"])).toEqual(["focus", "slow"]);
    expect(validNeeds(undefined)).toBeNull();
    expect(validNames({ "next-sentence": "j", "Bad Key": "x", other: 5 })).toEqual({ "next-sentence": "j" });
  });
});
