import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { APART_FROM } from "./content";
import { setCurrentUser } from "./db";
import { longMatches, searchTexts, type Found } from "./librarySearch";
import { listDocs, removeDoc, saveDoc, searchAll } from "./repo";
import { around, findPlaces, fold, searchWords } from "./search";

describe("fold", () => {
  it("ignores case, accents and curly quotes without changing any place", () => {
    expect(fold("Café “Don’t” ÅNGSTRÖM")).toBe('cafe "don\'t" angstrom');
    for (const s of ["İstanbul Kız", "ß Æsir Øre", "नमस्ते दुनिया", "a\u00a0b", "ﬁne 𝒜 👩‍🚀"]) expect(fold(s)).toHaveLength(s.length);
    expect(fold("İstanbul x").indexOf("x")).toBe("İstanbul x".indexOf("x"));
    expect(fold("नमस्ते")).toBe("नमस्ते");
  });
});

describe("searchWords", () => {
  it("splits at spaces and keeps quoted words together", () => {
    expect(searchWords("  The “Dark  Matter” the café ")).toEqual(["the", "dark matter", "cafe"]);
    expect(searchWords('""')).toEqual([]);
    expect(searchWords('unclosed "quote here')).toEqual(["unclosed", "quote", "here"]);
  });
});

describe("findPlaces", () => {
  const text = fold("Alpha beta. " + "x ".repeat(400) + "Beta then alpha. " + "y ".repeat(400) + "Alpha alone.");
  it("finds the words near each other first", () => {
    const places = findPlaces(text, ["alpha", "beta"]);
    expect(places.map(([a, b]) => text.slice(a, b))).toEqual(["alpha beta", "beta then alpha"]);
  });
  it("gives the rarest word's places when they are never together, and nothing when one is missing", () => {
    expect(findPlaces(text, ["alone", "beta"]).map(([a, b]) => text.slice(a, b))).toEqual(["alone"]);
    expect(findPlaces(text, ["alpha", "gamma"])).toEqual([]);
    expect(findPlaces(text, [])).toEqual([]);
    expect(findPlaces(text, ["alpha"], 2)).toHaveLength(2);
  });
  it("shows the words around a place, cut at spaces", () => {
    const s = "One two three four five six seven";
    expect(around(s, [14, 18], 6, 7)).toEqual({ before: "…three ", match: "four", after: " five…" });
    expect(around(s, [0, 3])).toEqual({ before: "", match: "One", after: " two three four five six seven" });
  });
});

describe("across the library", () => {
  afterEach(() => setCurrentUser(null));
  const doc = (title: string, text: string) => ({ kind: "book" as const, title, author: "Ann Lee", siteName: "", url: "", sourceKey: "t:" + title, html: `<p>${text}</p>`, text, words: 3, leadImage: "", published: "", summary: "", genre: "", tags: ["tea"], userSet: {}, previewOnly: false, extractor: "test" });
  const all = async (q: string, opts?: Parameters<typeof searchTexts>[1]) => { const out: Found[] = []; for await (const f of searchTexts(q, opts)) out.push(f); return out; };
  const filler = "Nothing to see in these words. ".repeat(APART_FROM / 20);

  it("says where in every text the words are, long books included, titles first", async () => {
    setCurrentUser(`search-${crypto.randomUUID()}`);
    const long = await saveDoc(doc("A long book", filler + "The Café by the harbour was closed. " + filler));
    const short = await saveDoc(doc("Harbour notes", "A café, and the harbour."));
    const gone = await saveDoc(doc("Removed", "cafe harbour"));
    await removeDoc(gone.id);
    const found = await all("cafe harbour");
    expect(found.map((f) => [f.doc.id, f.inTitle, f.places.length])).toEqual([[short.id, false, 1], [long.id, false, 1]]);
    const p = found[1].places[0];
    expect(p.match).toBe("Café by the harbour");
    expect(p.start).toBe(filler.length + 4);
    expect(p.before.endsWith("words. The ")).toBe(true);
    // One word only in the title or the author, another only in the text.
    expect((await all("lee closed")).map((f) => f.doc.id)).toEqual([long.id]);
    expect((await all("harbour")).map((f) => [f.doc.id, f.inTitle])).toEqual([[short.id, true], [long.id, false]]);
    expect(await all("nowhere")).toEqual([]);
    expect(await all("  ")).toEqual([]);
    expect((await searchAll("CAFE closed")).docs.map((d) => d.id)).toEqual([long.id]);
    const docs = await listDocs();
    expect([...(await longMatches("closed harbour", docs)).keys()]).toEqual([long.id]);
    // The list shows two short lines of it: the find comes early in the passage.
    expect((await longMatches("closed harbour", docs)).get(long.id)!.indexOf("harbour")).toBeLessThan(40);
    expect((await longMatches("closed harbour", docs.filter((d) => !d.apart))).size).toBe(0);
  });

  it("stops when asked", async () => {
    setCurrentUser(`search-${crypto.randomUUID()}`);
    await saveDoc(doc("One", "tea")); await saveDoc(doc("Two", "tea"));
    const stop = new AbortController(), out: string[] = [];
    for await (const f of searchTexts("tea", { signal: stop.signal })) { out.push(f.doc.title); stop.abort(); }
    expect(out).toHaveLength(1);
  });
});
