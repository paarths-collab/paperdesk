import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { bestSenses, guessPos, looksLikeName, lookUpWord, NoLookup } from "./lookup";

const FOUND = { found: true, source: "wiktionary", word: "run", url: "https://en.wiktionary.org/wiki/run", senses: [{ pos: "Noun", meaning: "a" }, { pos: "Verb", meaning: "b" }] };
let fetched: ReturnType<typeof vi.fn>;
beforeEach(async () => { await db().kept.clear(); fetched = vi.fn(async () => Response.json(FOUND)); vi.stubGlobal("fetch", fetched); });
afterEach(() => vi.unstubAllGlobals());

describe("looking a word up", () => {
  it("sends only the word, keeps what is found and asks once", async () => {
    expect(await lookUpWord("d1", "Run", "en", "word")).toMatchObject({ word: "run" });
    expect(fetched.mock.calls[0][0]).toBe("/api/lookup?word=Run&lang=en&what=word");
    expect(await lookUpWord("d1", "run", "en", "word")).toMatchObject({ word: "run" });
    expect(fetched).toHaveBeenCalledTimes(1);
  });
  it("keeps a town and a word of the same letters apart", async () => {
    fetched.mockResolvedValueOnce(Response.json({ ...FOUND, word: "Reading" }));
    await lookUpWord("d1", "Reading", "en", "word");
    expect(await lookUpWord("d1", "reading", "en", "word")).toMatchObject({ word: "run" });
    expect(fetched).toHaveBeenCalledTimes(2);
  });
  it("says why when it can’t ask, and knows when there is no entry", async () => {
    fetched.mockResolvedValueOnce(Response.json({ found: false }));
    expect(await lookUpWord("d1", "zz", "en", "word")).toBeNull();
    fetched.mockRejectedValueOnce(new TypeError("no"));
    await expect(lookUpWord("d1", "a", "en", "word")).rejects.toThrow(NoLookup);
    fetched.mockResolvedValueOnce(Response.json({ error: "Try again in a minute.", code: "limit" }, { status: 429 }));
    await expect(lookUpWord("d1", "b", "en", "word")).rejects.toThrow("Try again in a minute.");
    fetched.mockResolvedValueOnce(Response.json({ found: true, url: "javascript:alert(1)" }));
    await expect(lookUpWord("d1", "c", "en", "word")).rejects.toThrow(NoLookup);
  });
  it("puts the sense that fits the sentence first", () => {
    expect(guessPos("run", "I want to ", " home")).toBe("verb");
    expect(guessPos("run", "after a ", ".")).toBe("noun");
    expect(guessPos("slowly", "", "")).toBe("adverb");
    expect(bestSenses(FOUND.senses, "verb").map((s) => s.meaning)).toEqual(["b", "a"]);
    expect(bestSenses(FOUND.senses, "")).toHaveLength(2);
  });
  it("tells a name from a word", () => {
    expect(looksLikeName("Darwin", "as ")).toBe(true);
    expect(looksLikeName("Attention", "")).toBe(false);
    expect(looksLikeName("Ada Lovelace", "")).toBe(true);
    expect(looksLikeName("habit", "a ")).toBe(false);
  });
});
