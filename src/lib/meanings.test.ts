import { describe, expect, it } from "vitest";
import { changeMeaning, colorFor, DEFAULT_MEANINGS, isUsual, labelOf, MEANINGS, meaningOf, plainColor, validMeanings, withMeaning } from "./meanings";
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
  it("changes one colour at a time, and brings the usual back", () => {
    const named = changeMeaning(DEFAULT_MEANINGS, "blue", { label: "  Facts for   the exam and everything else " });
    expect(named.blue).toEqual({ label: "Facts for the exam and e", does: "new" }); // 24 letters
    expect([named.yellow, isUsual("blue", named), isUsual("yellow", named)]).toEqual([DEFAULT_MEANINGS.yellow, false, true]);
    expect(isUsual("blue", changeMeaning(named, "blue"))).toBe(true);
    // A name nobody chose goes on following what the colour does.
    const other = changeMeaning(changeMeaning(DEFAULT_MEANINGS, "blue", { label: "New knowledge" }), "blue", { does: "action" });
    expect([labelOf("blue", other), meaningOf("blue", other), isUsual("blue", other)]).toEqual(["Actionable", "action", false]);
    // A colour that is plain by itself can do something, and be plain again; an old name for a colour is the same colour.
    const pink = changeMeaning(DEFAULT_MEANINGS, "pink", { does: "word" });
    expect([labelOf("pink", pink), isUsual("pink", pink)]).toEqual(["New vocabulary", false]);
    expect(isUsual("pink", changeMeaning(pink, "pink"))).toBe(true);
    expect(changeMeaning(DEFAULT_MEANINGS, "green", { does: "none" }).mint).toEqual({ label: "", does: "none" });
    // "Only a colour" stays that after it was saved and read again.
    const plain = validMeanings(JSON.parse(JSON.stringify(changeMeaning(DEFAULT_MEANINGS, "coral", { does: "none" }))))!;
    expect([labelOf("coral", plain), meaningOf("coral", plain)]).toEqual(["Coral", undefined]);
  });
  it("finds a colour that only marks", () => {
    expect(plainColor()).toBe("slate");
    expect(plainColor(DEFAULT_MEANINGS, ["yellow", "pink"])).toBe("pink");
    expect(plainColor({ slate: { label: "", does: "new" } }, [])).not.toBe("slate");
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
