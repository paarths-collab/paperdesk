// @vitest-environment jsdom
import "fake-indexeddb/auto";
// The dictionary in the word sheet, and the words met again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { addCard } from "../../lib/study";
import type { Card } from "../../lib/types";
import { selectWords, showPart, type Shown } from "../test-reader";
import { AfterHighlight } from "./AfterHighlight";
import { findMet, wordsToMark } from "./met";

const FOUND = { found: true, source: "wiktionary", word: "spotlight", url: "https://en.wiktionary.org/wiki/spotlight", senses: [{ pos: "Verb", meaning: "To draw attention to." }, { pos: "Noun", meaning: "A strong, narrow beam of light." }] };
let s: Shown | null = null, fetched: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  localStorage.clear();
  await Promise.all(db().tables.map((t) => t.clear()));
  fetched = vi.fn(async (url: string) => (url.startsWith("/api/lookup") ? Response.json(FOUND) : new Response("", { status: 404 })));
  vi.stubGlobal("fetch", fetched);
});
afterEach(async () => { await s?.close(); s = null; vi.unstubAllGlobals(); });
const lookups = () => fetched.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/lookup"));
const sheet = () => document.querySelector('[role="dialog"]')!;
async function look(word: string) {
  await s!.act(() => selectWords(s!.page, word));
  await s!.run("define");
  await s!.act(() => new Promise((r) => setTimeout(r, 100)));
}

describe("the dictionary in the word sheet", () => {
  it("shows the sense that fits first, says where it is from and fills the card", async () => {
    s = await showPart(<AfterHighlight />);
    await s.run("define", { text: "spotlight" });
    await s.act(() => new Promise((r) => setTimeout(r, 100)));
    const text = sheet().textContent!;
    expect(text).toContain("From Wiktionary (CC BY-SA 4.0)");
    expect(text).toContain("The word, and nothing else, is looked up");
    expect(text.indexOf("A strong, narrow beam")).toBeLessThan(text.indexOf("To draw attention"));
    expect(lookups()).toEqual(["/api/lookup?word=spotlight&lang=en&what=word"]);
    await s.press("Add to my words");
    expect(await db().cards.toArray()).toMatchObject([{ front: "spotlight", back: "A strong, narrow beam of light.", source: "auto" }]);
  });
  it("asks for a word that only begins a sentence in small letters", async () => {
    s = await showPart(<AfterHighlight />, { html: "<p>Reading is slow work. We went to Reading by train.</p>" });
    await look("Reading");
    expect(lookups()).toEqual(["/api/lookup?word=reading&lang=en&what=word"]);
  });
  it("sends nothing when looking up is switched off", async () => {
    s = await showPart(<AfterHighlight />, { settings: { lookUp: false } });
    await look("spotlight");
    expect(lookups()).toEqual([]);
    expect(sheet().textContent).toContain("Looking words up is switched off in Settings.");
    expect(sheet().textContent).toContain("What do you think it means?");
  });
  it("says why when the server can’t be reached", async () => {
    fetched.mockRejectedValue(new TypeError("offline"));
    s = await showPart(<AfterHighlight />);
    await look("spotlight");
    expect(sheet().textContent).toContain("The dictionary couldn’t be reached.");
  });
});

describe("words met again", () => {
  const card = (front: string, more: Partial<Card> = {}) => ({ kind: "word", front, back: "meaning", step: -1, suspended: false, ...more }) as Card;
  it("marks whole words only, until they are remembered", () => {
    const words = wordsToMark([card("habit"), card("testing effect"), card("known", { step: 2 }), card("bare", { back: "" })]);
    expect([...words.keys()]).toEqual(["habit", "testing effect"]);
    expect(findMet("A Habit, not habits. The testing  effect, and the habit’s pull.", words).map((m) => m.card.front)).toEqual(["habit", "testing effect", "habit"]);
  });
  it("draws them and lets the underline be switched off", async () => {
    await addCard({ docId: "other", highlightId: "", kind: "word", front: "spotlight", back: "A beam", source: "me" });
    s = await showPart(<AfterHighlight />);
    await s.act(() => new Promise((r) => setTimeout(r, 400)));
    expect((CSS.highlights.get("rd-met") as unknown as { ranges: Range[] }).ranges.map(String)).toEqual(["spotlight"]);
    await look("Attention");
    await s.press("Underline words I’ve met");
    expect(CSS.highlights.has("rd-met")).toBe(false);
  });
});
