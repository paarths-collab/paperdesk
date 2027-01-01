// Hiding words by tapping them.
import { describe, expect, it } from "vitest";
import { frontOf, gapAnswer, hidingFrom, retyped, toggled } from "./hiding";

const FRONT = "Psychologists call this the {{testing effect}}.";

describe("hiding words of a sentence", () => {
  it("reads a gap card as words, and writes it back the same", () => {
    const h = hidingFrom(FRONT);
    expect(h.text).toBe("Psychologists call this the testing effect.");
    expect([...h.hidden]).toEqual([4, 5]);
    expect(frontOf(h)).toBe(FRONT);
    expect(gapAnswer(h)).toBe("testing effect");
    for (const s of ["{{One}}, two and {{three}}.", "“{{Reading}} with the lights off.”", "हर दिन {{थोड़ा}} पढ़ें।", "No gap"]) expect(frontOf(hidingFrom(s))).toBe(s);
  });

  it("hides and shows a word with a tap", () => {
    let h = hidingFrom("The gaps do the work, because you reach.");
    h = toggled(toggled(h, 1), 4);
    expect(frontOf(h)).toBe("The {{gaps}} do the {{work}}, because you reach.");
    expect(gapAnswer(h)).toBe("gaps, work");
    expect(frontOf(toggled(h, 1))).toBe("The gaps do the {{work}}, because you reach.");
    expect(frontOf(toggled(hidingFrom("Yes — no"), 1))).toBe("Yes {{—}} no");
    expect(frontOf(toggled(toggled(hidingFrom("one two\nthree four"), 1), 2))).toBe("one {{two}}\n{{three}} four"); // a gap stays on its line
  });

  it("keeps words hidden while the sentence is typed in", () => {
    const h = hidingFrom(FRONT), after = (s: string) => frontOf(retyped(h, s));
    expect(after("Many psychologists call this the testing effect.")).toBe("Many psychologists call this the {{testing effect}}.");
    expect(after("Psychologists call this the testing effect, and it works.")).toBe("Psychologists call this the {{testing effect}}, and it works.");
    expect(after("Psychologists call this the tasting effect.")).toBe("Psychologists call this the {{tasting effect}}.");
    expect(after("Psychologists call this")).toBe("Psychologists call this");
    expect(after("")).toBe("");
    expect(after("They call it {{the effect}}.")).toBe("They call it {{the effect}}.");
  });
});
