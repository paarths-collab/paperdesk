import { describe, expect, it } from "vitest";
import { bestOf, has, nextHit, passages, placeIn, readQuery, searchable, tooShort } from "./match";

/** The stretches of a text that a search finds, as they stand in the text. */
function found(text: string, q: string): string[] {
  const s = searchable(text);
  return passages(s.folded, readQuery(q)).map((p) => text.slice(placeIn(s, p.start), placeIn(s, p.end)));
}
const finds = (text: string, q: string) => { const s = searchable(text).folded, terms = readQuery(q); return terms.length > 0 && terms.every((t) => has(s, t)); };

describe("what was typed", () => {
  const words = (q: string) => readQuery(q).map((t) => t.words.join(" "));
  it("reads words, and words that belong together", () => {
    expect(words("  The café,  the harbour ")).toEqual(["the", "cafe", "harbour"]);
    expect(words("“Dark  matter” energy")).toEqual(["dark matter", "energy"]);
    expect(words("mind-wandering don’t")).toEqual(["mind wandering", "don t"]);
    expect(words('""')).toEqual([]);
    expect(words(" … ")).toEqual(["…"]);
  });
  it("takes only the very last word as a beginning", () => {
    expect(readQuery("deep wor").map((t) => t.open)).toEqual([false, true]);
    expect(readQuery("deep wor ").map((t) => t.open)).toEqual([false, true]);
    expect(readQuery('"deep work"').map((t) => t.open)).toEqual([false]);
    expect(readQuery('"deep wor').map((t) => [t.exact, t.open])).toEqual([[true, true]]);
  });
  it("knows when one letter is too little, and when one sign is enough", () => {
    expect(tooShort(readQuery("a"))).toBe(true);
    expect(tooShort(readQuery("a b"))).toBe(true);
    expect(tooShort(readQuery("a tea"))).toBe(false);
    expect(tooShort(readQuery("茶"))).toBe(false);
    expect(tooShort(readQuery("€"))).toBe(false);
    expect(tooShort(readQuery(""))).toBe(false);
  });
});

describe("words", () => {
  it("are found in any order, whatever the case, accents and quotes", () => {
    expect(finds("The Café by the harbour", "HARBOUR cafe")).toBe(true);
    expect(finds("They don’t know", "don't")).toBe(true);
    expect(finds("They do not know", "don't")).toBe(false);
    expect(finds("Søren Kierkegaard, Łódź", "soren lodz")).toBe(true);
    expect(finds("Mit der Straße", "strasse")).toBe(false);
  });
  it("match at the start of a word, with its usual endings", () => {
    expect(finds("She reads books", "read book")).toBe(true);
    expect(finds("Cartography", "art")).toBe(false);
    expect(finds("An interest in trains", "in rain")).toBe(false);
    expect(finds("Attention is all", "attent is")).toBe(true); // five letters and more: a longer word is fine
    expect(finds("Category theory", "cat theory")).toBe(false); // a finished short word isn't the start of any other
    expect(finds("Theory of categories", "theory cat")).toBe(true); // but the one being typed is
  });
  it("in quotes are taken as they stand, over a line break or a comma too", () => {
    expect(finds("a deep\nwork day", '"deep work"')).toBe(true);
    expect(finds("a deep, work day", '"deep work"')).toBe(true);
    expect(finds("deeply working", '"deep work"')).toBe(false);
    expect(finds("deep hard work", '"deep work"')).toBe(false);
    expect(finds("work deep", '"deep work"')).toBe(false);
    expect(finds("the deep workshop", '"deep wor')).toBe(true); // not closed yet: still being typed
  });
  it("joined by a hyphen or a full stop are one thing", () => {
    expect(finds("On mind wandering", "mind-wandering")).toBe(true);
    expect(finds("wandering in the mind", "mind-wandering")).toBe(false);
    expect(finds("see example.com/a", "example.com")).toBe(true);
  });
  it("that are only signs are looked for as they are", () => {
    expect(found("It cost 5 € then, now 9 €.", "€")).toEqual(["€"]);
    expect(finds("a → b", "→")).toBe(true);
  });
});

describe("other scripts", () => {
  it("finds Hindi words, however their dots were typed", () => {
    const text = "पढ़ने की आदत धीरे-धीरे बनती है। हँसी भी ज़रूरी है।";
    for (const q of ["पढ़ने", "पढ\u093cने", "पढने", "आदत", "आद", "धीरे धीरे", "हंसी", "जरूरी", "ज\u093cरूरी"]) expect(finds(text, q), q).toBe(true);
    expect(finds(text, "दत")).toBe(false); // the middle of a word
    expect(found(text, "पढने")).toEqual(["पढ़ने"]);
    expect(found(text, "ज़रूरी")).toEqual(["ज़रूरी"]);
  });
  it("finds words in scripts without spaces, Arabic without its vowel points, and accents written apart", () => {
    expect(finds("機械学習の入門", "学習")).toBe(true);
    expect(finds("機械学習の入門", "機械 入門")).toBe(true);
    expect(finds("การอ่านหนังสือ", "หนังสือ")).toBe(true);
    expect(finds("كِتَابٌ جَدِيد", "كتاب")).toBe(true);
    expect(finds("Cafe\u0301 and co\u00adoperation", "café cooperation")).toBe(true);
    expect(finds("Ελλάδα", "ελλαδα")).toBe(true);
  });
  it("gives the place in the text itself when signs were left out before it", () => {
    const text = "co\u00adoperation re\u00adsume\u0301 tea", s = searchable(text), hit = nextHit(s.folded, readQuery("tea")[0])!;
    expect(text.slice(placeIn(s, hit.start), placeIn(s, hit.end))).toBe("tea");
    expect(found(text, "resume")).toEqual(["re\u00adsume\u0301"]);
  });
});

describe("passages", () => {
  const far = " Nothing to see here.".repeat(40) + " ";
  it("puts the words as typed first, then words close to each other, and says where", () => {
    const text = `Work can be deep.${far}Deep work is rare.${far}Deep water and hard work.`;
    const list = passages(searchable(text).folded, readQuery("deep work"));
    expect(list.map((p) => p.rank)).toEqual([2, 3, 2]);
    expect(bestOf(list, 2).map((p) => text.slice(p.start, p.end))[0]).toBe("Deep work");
    expect(bestOf(list, 3).map((p) => p.start)).toEqual([list[1].start, list[0].start, list[2].start]);
  });
  it("gives the rarest word's places when the words are never close to each other", () => {
    const text = `Tea is mentioned here. Tea again.${far}And a harbour.`;
    expect(found(text, "tea harbour")).toEqual(["harbour"]);
    expect(passages(searchable(text).folded, readQuery("tea harbour"))[0].rank).toBe(1);
  });
  it("gives nothing when one of the words isn't there", () => expect(found("Tea is here", "tea harbour")).toEqual([]));
  it("counts places in the same few lines as one", () => {
    expect(found("Tea, more tea and still more tea.", "tea")).toEqual(["Tea"]);
    expect(found(`Tea.${far}Tea.${far}Tea.`, "tea")).toHaveLength(3);
  });
  it("prefers the word itself over a longer one", () => {
    const text = `Readers.${far}Read.${far}Readable.`;
    expect(bestOf(passages(searchable(text).folded, readQuery("read")), 1).map((p) => text.slice(p.start, p.end))).toEqual(["Read"]);
  });
  it("prefers words that are next to each other and in the order they were typed", () => {
    const text = `The harbour had no tea at all.${far}Drinking tea by the harbour.${far}Tea is grown on hills far away from any sea, and never in a harbour.`;
    expect(bestOf(passages(searchable(text).folded, readQuery("tea harbour")), 1).map((p) => text.slice(p.start, p.end))).toEqual(["tea by the harbour"]);
  });
});
