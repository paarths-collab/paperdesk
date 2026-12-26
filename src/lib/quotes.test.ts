import { describe, expect, it } from "vitest";
import { findQuote } from "./quotes";

const TEXT = "“Why do we read?” she asked.\n\nWe read to be less alone, said the café’s owner; we read\nto remember. We read to be less alone, he said again, and poured the coffee slowly into two small cups.";
const at = (q: string, near?: number) => { const p = findQuote(TEXT, q, near); return p && TEXT.slice(...p); };

describe("finding a quote again", () => {
  it("ignores capitals, accents, line breaks, quote marks and punctuation", () => {
    expect(at('"why do we read" She asked')).toBe("Why do we read?” she asked");
    expect(at("the cafe's owner -- we read to remember")).toBe("the café’s owner; we read\nto remember");
  });
  it("takes the place nearest to where it should be", () => {
    expect(findQuote(TEXT, "We read to be less alone")![0]).toBe(TEXT.indexOf("We read"));
    expect(findQuote(TEXT, "We read to be less alone", TEXT.length)![0]).toBe(TEXT.lastIndexOf("We read"));
  });
  it("finds a long quote with a word left out, but not words that aren't there", () => {
    expect(at("and poured the coffee slowly into two very small cups of gold")).toBe("and poured the coffee slowly into");
    expect(at("we read to forget")).toBeNull();
    expect(at("cup")).toBeNull();
    expect(at("…")).toBeNull();
  });
});
