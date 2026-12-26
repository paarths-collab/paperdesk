import { describe, expect, it } from "vitest";
import { beginnings, letters, stressed } from "./letters";

const heads = (text: string) => beginnings(text).map(([a, b]) => text.slice(a, b));

describe("which letters stand out", () => {
  it("is one for short words and about 40% of longer ones", () => {
    expect([1, 2, 3, 4, 5, 7, 9, 13].map(stressed)).toEqual([1, 1, 1, 2, 2, 3, 4, 5]);
    expect(heads("I am not here, understanding everything.")).toEqual(["I", "a", "n", "he", "under", "ever"]);
  });
  it("keeps contractions whole and gives both halves of a joined word a beginning", () => {
    expect(heads("They couldn’t say what a well-known author’s don't means")).toEqual(["Th", "cou", "s", "wh", "a", "we", "kn", "aut", "do", "me"]);
  });
  it("leaves numbers alone", () => expect(heads("In 1984, 120 people and 3rd grade")).toEqual(["I", "pe", "a", "gr"]));
  it("never cuts a letter in two: accents, vowel signs and joined letters of Hindi", () => {
    expect(heads("e\u0301toile")).toEqual(["e\u0301t"]);
    expect(letters("नमस्ते")).toEqual(["न", "म", "स्ते"]);
    expect(heads("नमस्ते ध्यान की")).toEqual(["न", "ध्या", "की"]);
    expect(heads("Внимание похоже")).toEqual(["Вни", "по"]);
  });
  it("leaves out scripts that are written without spaces", () => {
    expect(heads("注意力像一盏聚光灯。")).toEqual([]);
    expect(heads("การอ่านหนังสือ และ reading")).toEqual(["rea"]);
  });
  it("takes a word with signs that can't be seen for one word", () => {
    expect(heads("Donau\u00addampf\u00adschiff and work\u200bplace\u2060s").map((h) => h.replace(/[\u00ad\u200b\u2060]/g, "·"))).toEqual(["Donau·d", "a", "work·"]);
    expect(heads("می\u200cروم")).toHaveLength(1);
  });
  it("points at the right letters of a longer text", () => {
    const text = "  “Yes,” she said — and left.";
    expect(beginnings(text).map(([a]) => text[a])).toEqual(["Y", "s", "s", "a", "l"]);
    expect(beginnings("")).toEqual([]);
  });
});
