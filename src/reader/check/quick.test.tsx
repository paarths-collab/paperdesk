// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { moodOf } from "../../lib/presets";
import { firstReview } from "../../lib/recall";
import * as study from "../../lib/study";
import type { Attention } from "../attention";
import { create, type KitApi, type Section } from "../kit";
import { useReader } from "../reader";
import { Sheet } from "../sheet";
import { installDomStubs } from "../test-env";
import { SETTINGS } from "../test-reader";
import * as after from "./after";
import { Check } from "./Check";
import { answered, buttons, cards, hidden, key, later, press, QUIZ, readAloud, s, show, startClock, title, type, words } from "./test-check";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: true, share: "all" }, data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askData: ai.data }));

beforeEach(() => { startClock(); localStorage.clear(); ai.data.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("the end of a section", () => {
  const sentence = "It goes on for a while with ordinary words. ";
  const HTML = `<h2>One</h2><p>${sentence.repeat(30)}</p><h2>Two</h2><p>${sentence.repeat(30)}</p><h2>Short</h2><p>${sentence}</p><h2>Four</h2><p>${sentence.repeat(20)}</p>`;
  let api: KitApi, at = 0, exact: number | null = null, bottom = 0, tick = () => {}, ended: string[] = [];
  beforeEach(() => {
    installDomStubs();
    document.body.innerHTML = `<article>${HTML}</article>`;
    api = create({ root: document.querySelector("article")!, docId: "d" });
    at = 0; exact = null; ended = [];
    // A page as long as its text: a letter is a pixel, and the window shows the ones up to `bottom`.
    vi.spyOn(api, "yOf").mockImplementation((o) => o + window.innerHeight - bottom);
    after.watchSections(api, { here: () => exact ?? at, exact: () => exact, pace: () => 0, on: (fn: () => void) => { tick = fn; return () => {}; } } as unknown as Attention, (x) => ended.push(x.title));
  });
  afterEach(() => { api.destroy(); document.body.innerHTML = ""; });
  const place = (heading: string) => api.sections().find((x) => x.title === heading) as Section;
  /** Someone is at a place for so many seconds, with 600 letters on the screen. */
  const stay = (offset: number, seconds: number) => { at = offset; bottom = offset + 600; for (let i = 0; i < seconds; i++) tick(); };

  it("counts when its last words were on the screen for long enough to have read it, and someone goes on", () => {
    stay(0, 25);
    stay(place("Two").start - 500, 25);
    expect(ended).toEqual([]);
    stay(place("Two").start + 5, 1);
    expect(ended).toEqual(["One"]);
  });
  it("doesn't when someone jumps on before the end, runs through it, or goes back", () => {
    stay(0, 60);
    stay(place("Two").start + 5, 2);
    stay(place("Two").end - 500, 3);
    stay(place("Short").start, 30);
    stay(place("Two").end - 500, 60);
    stay(0, 5);
    expect(ended).toEqual([]);
  });
  it("doesn't for a short one", () => {
    stay(place("Short").start, 60);
    stay(place("Four").start, 1);
    expect(ended).toEqual([]);
  });
  it("comes on the last page after the time its words take", () => {
    stay(place("Four").start, 20);
    api.progress = 1;
    stay(place("Four").end - 590, 25);
    expect(ended).toEqual([]);
    stay(at, 20);
    expect(ended).toEqual(["Four"]);
    stay(at, 200);
    expect(ended).toHaveLength(1);
  });
  it("goes by the words themselves when they are heard or marked one by one", () => {
    bottom = 1e6; // all of it is on the screen
    for (exact = 0; exact < place("Two").start + 60; exact += 45) tick();
    expect(ended).toEqual(["One"]);
  });
});

describe("one quick question after a section", () => {
  /** The end of a section, as watchSections would tell it. */
  let end: ((x: Section) => void) | null = null;
  const reach = (heading: string) => s.act(() => end?.(s.api.sections().find((x) => x.title === heading)!));
  const offer = () => words(".rx-offer b"), card = () => document.querySelector(".ck-quick");
  const on = { settings: { recall: { ...SETTINGS.recall, questions: true } } };
  beforeEach(() => {
    end = null;
    vi.spyOn(after, "watchSections").mockImplementation((_api, _attention, fn) => { end = fn; return () => { end = null; }; });
  });
  afterEach(async () => { await s.close(); });
  const minutes = (n: number) => later(n * 60_000);

  it("is only offered when that is switched on, or the way of reading asks for it", async () => {
    await show(<Check />, { settings: { recall: { ...SETTINGS.recall, questions: false } } });
    expect(end).toBeNull();
    await s.close();
    await show(<Check />, { settings: { recall: { ...SETTINGS.recall, questions: false } }, preset: moodOf("studying")!.preset });
    await reach("What helps");
    expect(offer()).toBe("One quick question about “What helps”?");
  });

  it("asks for a word, says how it went, and lets a missed one come back", async () => {
    await show(<Check />, on);
    await reach("What helps");
    await press("Ask me");
    expect(offer()).toBe("");
    expect(words(".ck-quick header")).toMatch(/^Which words? (is|are) missing\?$/);
    const word = hidden();
    await type(".pc-gap", "bananas");
    await press("Check it");
    expect(words(".pc-ask mark")).toBe(word);
    expect(words(".pc-said")).toBe("Not this time. You wrote “bananas”.");
    await press("Go on reading");
    expect(card()).toBeNull();
    expect(answered).toEqual([{ right: false, section: "What helps" }]);
    expect(await cards()).toMatchObject([{ source: "auto", back: word, due: firstReview(Date.now()).due }]);
    expect(s.toasts.at(-1)).toMatchObject({ msg: "It will come back tomorrow", action: { label: "Undo" } });
    await s.act(() => s.toasts.at(-1)!.action!.run());
    expect(await cards()).toEqual([]);
  });

  it("takes a kept question of the AI, but never asks for a new one", async () => {
    await show(<Check />, on);
    await study.keep(s.r.doc.id, "quiz", "x", QUIZ, "Test");
    await reach("What helps");
    await press("Ask me");
    expect(["What makes remembering stronger?", "What do psychologists call it?"]).toContain(words(".pc-ask"));
    expect(buttons().at(-1)).toBe("Show me");
    await press("Show me");
    expect(words(".ai-by")).toContain("Written by AI");
    await press("Had it");
    expect(answered).toEqual([{ right: true, section: "What helps" }]);
    expect(await cards()).toEqual([]);
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("comes once for a section, with some minutes in between", async () => {
    await show(<Check />, on);
    await reach("What attention does");
    expect(offer()).toContain("What attention does");
    await press("Not now");
    minutes(2);
    await reach("What helps");
    expect(offer()).toBe("");
    minutes(5);
    await reach("What attention does");
    expect(offer()).toBe("");
    await reach("What helps");
    expect(offer()).toContain("What helps");
  });

  it("stops for the day with “Not today”", async () => {
    await show(<Check />, on);
    await reach("What attention does");
    await press("Not today");
    expect(end).toBeNull();
    await s.close();
    await show(<Check />, on);
    expect(end).toBeNull();
    await s.close();
    minutes(60 * 24);
    await show(<Check />, on);
    expect(end).not.toBeNull();
  });

  it("makes way for everything else", async () => {
    let r: ReturnType<typeof useReader>;
    function Other() { r = useReader(); return <Sheet id="ways" title="Ways to read">…</Sheet>; }
    await show(<><Other /><Check /></>, on);
    const other = { id: "stop", text: "A good place to stop", actions: [] };
    // Something is offered or open already.
    await s.act(() => r.offer(other));
    await reach("What helps");
    await s.act(() => r.withdraw("stop"));
    expect(offer()).toBe("");
    await s.act(() => r.setSheet("ways"));
    await reach("What helps");
    await s.act(() => r.setSheet(null));
    expect(offer()).toBe("");
    // Something is offered while it waits.
    await reach("What helps");
    expect(offer()).toContain("What helps");
    await s.act(() => r.offer(other));
    await s.act(() => r.withdraw("stop"));
    expect(offer()).toBe("");
  });

  it("isn't asked about a section that was just checked, and goes when a check is opened", async () => {
    await show(<Check />, on);
    await s.run("check");
    await press("Close quick check");
    await reach("What helps");
    expect(offer()).toBe("");
    await reach("What attention does");
    await press("Ask me");
    await type(".pc-gap", "bananas");
    await press("Check it");
    expect(answered).toEqual([]);
    await s.run("check");
    expect(card()).toBeNull();
    expect(title()).toBe("What do you remember?");
    // What was answered counts, and the card doesn't come back.
    expect(answered).toEqual([{ right: false, section: "What attention does" }]);
    expect(await cards()).toHaveLength(1);
    await press("Close quick check");
    expect(card()).toBeNull();
  });

  it("lets a voice that is reading wait, and go on afterwards", async () => {
    await show(<Check />, on);
    const reads = readAloud();
    await reach("What helps");
    expect(reads()).toBe(true); // an offer doesn't interrupt
    await press("Ask me");
    expect(reads()).toBe(false);
    await press("Close the question");
    expect(reads()).toBe(true);
    // Also when the question led to a whole check.
    minutes(5);
    await reach("What attention does");
    await press("Ask me");
    await s.run("check");
    expect(reads()).toBe(false);
    await press("Close quick check");
    expect(reads()).toBe(true);
  });

  it("has nothing to ask about a part without sentences", async () => {
    await show(<Check />, { ...on, html: "<h2>List</h2><p>Eggs</p><p>Flour</p><h2>End</h2><p>Bye.</p>", at: null });
    await reach("List");
    expect(offer()).toBe("");
  });

  it("is used with the keyboard, and left with Escape or by reading on", async () => {
    await show(<Check />, on);
    await reach("What helps");
    await press("Ask me");
    expect(document.activeElement).toBe(document.querySelector(".ck-quick [data-ask]"));
    await key(" ");
    expect(document.activeElement).toBe(document.querySelector(".ck-quick [data-answer]"));
    await key("1");
    expect(answered).toEqual([{ right: false, section: "What helps" }]);

    minutes(5);
    await reach("What attention does");
    await press("Ask me");
    await key("Escape");
    expect(card()).toBeNull();
    expect(answered).toHaveLength(1); // left without an answer: that says nothing

    minutes(5);
    await reach("Introduction");
    expect(offer()).toBe("One quick question about what you just read?");
    await press("Ask me");
    await s.act(() => (document.activeElement as HTMLElement).blur());
    await s.act(() => { Object.defineProperty(window, "scrollY", { value: window.innerHeight + 10, configurable: true }); window.dispatchEvent(new Event("scroll")); });
    expect(card()).toBeNull();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });
});
