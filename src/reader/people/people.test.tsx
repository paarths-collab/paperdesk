// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { getKept } from "../../lib/study";
import { selectWords, showPart, type Shown, type ShowOptions } from "../test-reader";
import { absorb, asOf, NOBODY } from "./known";
import { People } from "./People";

const ai = vi.hoisted(() => ({ on: false, asked: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({
  ...(await real<object>()), askData: ai.asked,
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: ai.on }),
}));

const HTML = `<p>“My dear Mr. Bennet,” said his wife. Mr. Bennet replied that he had not heard.</p>
<p>Elizabeth was the daughter of Mr. Bennet. Everyone liked Elizabeth.</p>
<p>Much later Wickham came, and Elizabeth liked Wickham.</p>`;
let s: Shown | null = null;
beforeEach(async () => { ai.on = false; ai.asked.mockReset(); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s?.close(); s = null; });
const sheet = () => document.querySelector('[role="dialog"]')!.textContent!;
const wait = () => s!.act(() => new Promise((r) => setTimeout(r, 120)));
/** Someone who has read the first two paragraphs. */
async function show(o: ShowOptions = {}) {
  s = await showPart(<People />, { html: HTML, doc: { kind: "book", id: `d${Math.random()}` }, ...o });
  const second = s.api.text().indexOf("Everyone liked");
  await s.act(() => { s!.r.attention!.steady = () => second; });
  return s;
}
const open = async (arg?: { text?: string }) => { await s!.run("who", arg); await wait(); };

describe("who is who", () => {
  it("lists only the people read about, and counts only what was read", async () => {
    await show();
    await open();
    expect(sheet()).toContain("Elizabeth");
    expect(sheet()).toContain("Mr. Bennet");
    expect(sheet()).not.toContain("Wickham");
    await s!.press(/^Elizabeth/);
    expect(sheet()).toContain("Named 2 times so far.");
    expect(sheet()).toContain("Elizabeth was the daughter of Mr. Bennet.");
    await s!.press("First time");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("shows everything to someone who has read it before, and remembers that", async () => {
    await show();
    await open();
    await s!.press("I’ve read this before");
    await wait();
    expect(sheet()).toContain("Wickham");
    expect((await getKept<{ all: boolean }>(s!.r.doc.id, "characters", "setup"))!.data.all).toBe(true);
  });
  it("answers about a selected name", async () => {
    await show();
    await s!.act(() => selectWords(s!.page, "Elizabeth"));
    await s!.run("who");
    await wait();
    expect(document.getElementById(document.querySelector('[role="dialog"]')!.getAttribute("aria-labelledby")!)!.textContent).toBe("Elizabeth");
  });
  it("sends nothing from beyond the place read, and leaves out what has no quote there", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: { people: [
      { name: "Elizabeth", also: ["Lizzy"], who: "Mr. Bennet’s daughter.", links: [{ name: "Mr. Bennet", how: "daughter" }], quote: "Elizabeth was the daughter of Mr. Bennet." },
      { name: "Mr. Bennet", also: [], who: "Her father.", links: [], quote: "Elizabeth was the daughter of Mr. Bennet." },
      { name: "Wickham", also: [], who: "A soldier who will cause trouble.", links: [], quote: "Much later Wickham came" },
    ] } });
    await show();
    await open();
    await s!.press("Tell me who they are");
    await wait();
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(ai.asked.mock.calls[0][1])).not.toContain("Wickham");
    expect(sheet()).toContain("Mr. Bennet’s daughter.");
    expect(sheet()).not.toContain("trouble");
    expect(sheet()).toContain("Who belongs to whom");
    // Kept: nothing new is asked for the same place.
    await s!.press("Close");
    await open();
    expect(sheet()).toContain("Mr. Bennet’s daughter.");
    expect(s!.button("Tell me who they are")).toBeNull();
  });
  it("says what still works without AI", async () => {
    await show();
    await open();
    expect(sheet()).toContain("The names above come from the text itself.");
  });
});

describe("what the AI said", () => {
  const text = "Ann is a baker. Later, Ann is a queen.";
  const say = (who: string, quote: string) => ({ people: [{ name: "Ann", also: [], who, links: [], quote }] });
  it("is never shown to someone who is not that far yet", () => {
    const early = absorb(NOBODY, say("A baker.", "Ann is a baker"), text, 16, "T");
    const later = absorb(early, say("A queen.", "Ann is a queen"), text, text.length, "T");
    expect(asOf(later, 16).map((p) => p.who)).toEqual(["A baker."]);
    expect(asOf(later, text.length).map((p) => p.who)).toEqual(["A queen."]);
    expect(asOf(later, 5)).toEqual([]);
  });
});
