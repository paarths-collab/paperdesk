// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { Doc, Settings } from "../../lib/types";

vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import { DEFAULT_COMFORT, DEFAULT_MODES, DEFAULT_RECALL } from "../../lib/reading";
import { DEFAULT_SETTINGS } from "../../lib/repo";
import { getSettings, listDocs, saveDoc, setSettings } from "../deps";
import { byText, cleanup, click, flush, makeDoc, render } from "../test-utils";
import { Toaster } from "../toast";
import Setup from "./Setup";

const NEW: Settings = { ...DEFAULT_SETTINGS };
const FOCUS = { ...DEFAULT_MODES, guide: "sentence", spotlight: true };
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); await flush(); };

async function setup(settings: Partial<Settings> = {}, docs: Partial<Doc>[] = []) {
  vi.mocked(getSettings).mockResolvedValue({ ...NEW, ...settings });
  vi.mocked(listDocs).mockResolvedValue(docs.map((d) => makeDoc(d)));
  const el = await render(<><Setup /><Toaster /></>);
  const press = async (text: string | RegExp) => { const b = byText(el, "main button", text); if (!b) throw new Error(`No button ${text} in: ${el.textContent}`); await click(b); await settle(); };
  const pick = async (...texts: (string | RegExp)[]) => { for (const t of texts) await press(t); };
  const saved = () => vi.mocked(setSettings).mock.calls.map(([p]) => p);
  return { el, press, pick, saved, title: () => el.querySelector("h1")!.textContent, on: () => [...el.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent) };
}

beforeEach(() => { history.replaceState(null, "", "#/setup"); vi.useFakeTimers({ toFake: ["Date"], now: 5000 }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the four questions", () => {
  it("go one at a time, each with its heading in focus, and save once at the end", async () => {
    const s = await setup({}, [{ id: "a", title: "The book", openedAt: 4, progress: 0.4 }]);
    const focused = () => expect(document.activeElement).toBe(s.el.querySelector("h1"));
    expect(s.title()).toBe("Step 1 of 4. What makes reading hard for you?");
    focused();
    await s.pick("I lose focus", "Next");
    expect(s.title()).toBe("Step 2 of 4. Which is easiest to read?");
    focused();
    await s.press("Usual");
    expect(s.title()).toBe("Step 3 of 4. Try it");
    focused();
    await s.press("Next");
    expect(s.title()).toBe("Step 4 of 4. How much time do you usually have?");
    expect(s.saved()).toEqual([]);
    await s.press("10 minutes a day");
    expect(s.title()).toBe("You’re all set");
    focused();
    expect(s.saved()).toEqual([{ needs: ["focus"], modes: FOCUS, goal: { minutes: 10 }, setupAt: 5000 }]);
    expect([...s.el.querySelectorAll(".setup-reasons li")].map((li) => li.textContent)).toEqual([
      "You lose focus, so the sentence you’re on is marked and the rest is dimmed.", "Your goal is 10 minutes a day.",
    ]);
    expect(s.el.textContent).toContain("Change anything later in Ways to read.");
    expect(s.el.textContent).toContain("Opens “The book”");
    await s.press("Start reading");
    expect(location.hash).toBe("#/read/a");
    expect(history.state).toBeNull(); // the questions are out of the way back
    expect(s.saved()).toHaveLength(1);
  });

  it("skip the third when there is nothing to try, for someone who just wants to read", async () => {
    const s = await setup();
    await s.press("Nothing, I just want to read");
    expect(s.title()).toBe("Step 2 of 3. Which is easiest to read?");
    await s.press("Usual");
    expect(s.title()).toBe("Step 3 of 3. How much time do you usually have?");
    await s.press("No goal");
    expect(s.saved()).toEqual([{ goal: { minutes: 0 }, setupAt: 5000 }]);
    expect(s.el.textContent).toContain("Nothing extra was switched on.");
  });

  it("show each look as it would be", async () => {
    const s = await setup();
    await s.press("Nothing");
    const looks = [...s.el.querySelectorAll<HTMLElement>(".setup-looks button")];
    expect(looks.map((l) => [l.querySelector("b")!.textContent, l.style.fontSize, l.style.lineHeight, l.style.fontFamily.split(",")[0].replaceAll('"', ""), l.style.getPropertyValue("--paper")])).toEqual([
      ["Usual", "19px", "1.6", "Spectral", "#ffffff"],
      ["Larger, with more space", "22px", "1.85", "Spectral", "#ffffff"],
      ["Easier letters", "19px", "1.6", "Atkinson Hyperlegible Next Variable", "#ffffff"],
      ["Warm colours", "19px", "1.6", "Spectral", "#f4e8d0"],
    ]);
  });

  it("put the answers together, without what was switched off while trying", async () => {
    const s = await setup();
    await s.pick("I lose focus", "Letters or lines run together", "My eyes get tired", "I read it but don’t take it in", "It’s not my first language", "Next", "Warm colours");
    expect(s.on()).toEqual(["Mark a few words at a time", "Dim the rest", "A ruler that follows your line", "More space around letters and words", "A short question after each section", "Read aloud a little slower", "Take more time over hard passages"]);
    await s.pick("Dim the rest", "A ruler that follows your line", "A short question", "Next", "5 minutes a day");
    expect(s.saved()).toEqual([{
      needs: ["focus", "letters", "tired", "meaning", "language"], modes: { ...DEFAULT_MODES, guide: "phrase", slowHard: true }, comfort: { ...DEFAULT_COMFORT, letter: 0.03, word: 0.12, para: "loose" }, leading: "loose", width: "narrow",
      mode: "eyesafe", size: 21, tones: { ...NEW.tones, studio: { ...NEW.tones.studio, eyesafe: "amber" } }, voice: { name: "", rate: 0.8 }, goal: { minutes: 5 }, setupAt: 5000,
    }]);
  });

  it("can be taken back one at a time, with the answers kept", async () => {
    const s = await setup();
    await s.pick("I forget what I’ve read", "Next", "Easier letters");
    await click(s.el.querySelector('[aria-label="Back"]'));
    await settle();
    expect(s.title()).toContain("Which is easiest");
    expect(s.on()).toEqual([expect.stringContaining("Easier letters")]);
    await act(async () => { history.back(); }); // the phone's own Back does the same
    await settle();
    expect(s.title()).toContain("What makes reading hard");
    expect(s.on()).toEqual(["I forget what I’ve read"]);
    expect(s.el.querySelector('[aria-label="Back"]')).toBeNull();
    await s.pick("I forget what I’ve read", "I read slowly", "Next", "Next", "Next", "20 minutes a day");
    expect(s.saved()).toEqual([{ needs: ["slow"], font: { pocket: "atkinson", studio: "atkinson" }, modes: { ...DEFAULT_MODES, guide: "phrase", slowHard: true }, goal: { minutes: 20 }, setupAt: 5000 }]);
  });

  it("undo what they changed when someone goes back after the end and answers differently", async () => {
    const s = await setup();
    await s.pick("I lose focus", "Next", "Warm colours", "Next", "10 minutes a day");
    await act(async () => { history.go(-4); });
    await settle();
    await s.pick("I lose focus", "Nothing", "Usual", "20 minutes a day");
    expect(s.saved()[1]).toEqual({ needs: [], modes: NEW.modes, mode: "light", tones: NEW.tones, goal: { minutes: 20 }, setupAt: 5000 });
  });
});

describe("skipping", () => {
  it.each([0, 1, 2, 3])("after %i answers saves only that it was asked", async (answered) => {
    const s = await setup();
    if (answered > 0) await s.pick("I lose focus", "Next");
    if (answered > 1) await s.press("Warm colours");
    if (answered > 2) await s.press("Next");
    await s.press("Skip");
    expect(s.saved()).toEqual([{ setupAt: 5000 }]);
    expect(location.hash).toBe("#/");
    expect(history.state).toBeNull();
    expect(s.el.querySelector(".toast")!.textContent).toBe("You’ll find this in Settings, under Reading");
  });
});

describe("a second time", () => {
  const before: Partial<Settings> = { setupAt: 9, needs: ["focus"], modes: { ...DEFAULT_MODES, guide: "sentence", bionic: true }, size: 24, goal: { minutes: 25 } };

  it("starts from the answers and choices of the first, and shows what would change before it does", async () => {
    const s = await setup(before);
    expect(s.on()).toEqual(["I lose focus"]);
    await s.pick("I forget what I’ve read", "Next");
    expect(s.el.querySelector(".setup-looks b")!.textContent).toBe("As it is now");
    await s.press("As it is now");
    expect(s.on()).toEqual(["Mark the sentence you’re on", "A short question after each section"]); // the dimming they switched off stays off
    await s.press("Next");
    expect(s.on()).toEqual(["25 minutes a day"]);
    await s.press("10 minutes a day");
    expect(s.title()).toBe("Here’s what would change");
    expect([...s.el.querySelectorAll(".setup-changes div")].map((d) => d.textContent)).toEqual([
      "Question after each sectionfrom off →  to on", "Daily goalfrom 25 minutes →  to 10 minutes",
    ]);
    expect(s.saved()).toEqual([]);
    await s.press("Save changes");
    expect(s.saved()).toEqual([{ needs: ["focus", "memory"], recall: { ...DEFAULT_RECALL, questions: true }, goal: { minutes: 10 }, setupAt: 5000 }]);
    expect(s.title()).toBe("You’re all set");
  });

  it("can keep everything as it was", async () => {
    const s = await setup(before);
    await s.pick("Next", "Larger", "Next", "5 minutes a day", "Keep things as they were");
    expect(s.saved()).toEqual([]);
    expect(location.hash).toBe("#/settings?section=reading");
  });

  it("changes nothing when the same answers are given, and can be cancelled", async () => {
    const s = await setup(before);
    await s.pick("Next", "As it is now", "Next", "25 minutes a day");
    expect(s.title()).toBe("Nothing needs to change");
    await s.press("Done");
    expect(s.saved()).toEqual([{ setupAt: 5000 }]);
    cleanup();
    vi.mocked(setSettings).mockClear();
    history.replaceState(null, "", "#/setup");
    const t = await setup(before);
    await t.pick("Next", "Cancel");
    expect(t.saved()).toEqual([]);
    expect(location.hash).toBe("#/settings?section=reading");
  });

  it("says what is still on when answers are taken back, and offers to switch it off", async () => {
    const had: Partial<Settings> = { setupAt: 9, needs: ["focus"], modes: { ...DEFAULT_MODES, guide: "sentence", spotlight: true } };
    const s = await setup(had);
    await s.pick("I lose focus", "Nothing", "Usual", "Next", "15 minutes a day");
    expect(s.title()).toBe("Some of it is still on");
    expect([...s.el.querySelectorAll(".setup-still li")].map((li) => li.textContent)).toEqual(["Mark the sentence you’re on", "Dim the rest"]);
    await s.press("Switch them off");
    expect(s.title()).toBe("Here’s what would change");
    expect(s.el.querySelector(".setup-still")).toBeNull();
    await s.press("Save changes");
    expect(s.saved()[0]).toMatchObject({ needs: [], modes: { guide: "off", spotlight: false } });
  });

  it("asks the first time too, when an answer would replace something they set themselves", async () => {
    const s = await setup({ size: 24, goal: { minutes: 30 } });
    await s.pick("Nothing", "Larger", "10 minutes a day");
    expect(s.title()).toBe("Here’s what would change");
    expect(s.el.querySelector(".setup-changes")!.textContent).toContain("Text sizefrom 24 →  to 27");
    await s.press("Keep things as they were");
    expect(s.saved()).toEqual([{ setupAt: 5000 }]);
  });
});

describe("at the end", () => {
  it("offers a short sample or adding something when the library is empty", async () => {
    const s = await setup();
    await s.pick("Nothing", "Usual", "20 minutes a day");
    expect(byText(s.el, "button", "Add something to read")).not.toBeNull();
    expect(s.el.textContent).toContain("Opens “The Joys of Being Alone”");
    await s.press("Read a short sample");
    expect(vi.mocked(saveDoc).mock.calls[0][0].sourceKey).toBe("edition:alone");
    expect(location.hash).toBe("#/read/new1");
  });

  it("offers the newest unread item when nothing is under way", async () => {
    const s = await setup({}, [{ id: "a", title: "Older", addedAt: 1 }, { id: "b", title: "Newer", addedAt: 2 }, { id: "c", title: "Finished", addedAt: 3, done: true }]);
    await s.pick("Nothing", "Usual", "20 minutes a day");
    expect(s.el.textContent).toContain("Opens “Newer”");
    await s.press("Go to Home");
    expect(location.hash).toBe("#/");
  });

  it("stays on the question and says so when saving fails", async () => {
    vi.mocked(setSettings).mockRejectedValueOnce(new Error("disk"));
    const s = await setup();
    await s.pick("Nothing", "Usual", "20 minutes a day");
    expect(s.title()).toContain("How much time");
    expect(s.el.querySelector(".toast.warn")!.textContent).toContain("Couldn’t save that.");
    await s.press("20 minutes a day");
    expect(s.title()).toBe("You’re all set");
  });

  it("starts again from the first question after a reload in the middle", async () => {
    history.pushState({ setup: 1 }, "", "#/setup?step=look");
    history.pushState({ setup: 2 }, "", "#/setup?step=time");
    const s = await setup();
    await settle();
    expect(s.title()).toContain("Step 1 of 4");
    expect(location.hash).toBe("#/setup");
    expect(history.state).toBeNull();
  });

  it("gets away even when the browser has lost the earlier places", async () => {
    history.replaceState({ setup: 40 }, "", "#/setup?step=time");
    const s = await setup();
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect(s.title()).toContain("Step 1 of 4");
  });
});

describe("the sample that reads itself", () => {
  const marked = (el: Element) => el.querySelector(".is-here")?.textContent;
  const tick = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
  async function trying(still = false, ...needs: string[]) {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: still && q.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
    const s = await setup();
    await s.pick(...needs, "Next");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await click(byText(s.el, "button", "Usual"));
    return s;
  }

  it("marks one sentence after the other, and can be paused", async () => {
    const s = await trying(false, "I lose focus");
    expect(s.el.querySelector(".setup-preview .is-marking.is-dim")).not.toBeNull();
    expect(marked(s.el)).toBe("You don’t have to read fast to read well.");
    await tick(1700 * 4);
    expect(marked(s.el)).toBe("When your mind wanders, find the line again and go on from there.");
    await click(byText(s.el, "button", "Pause"));
    await tick(1700 * 20);
    expect(marked(s.el)).toBe("When your mind wanders, find the line again and go on from there.");
    expect(byText(s.el, "button", "Play")).not.toBeNull();
  });

  it("stands still for people who asked their device for less movement", async () => {
    const s = await trying(true, "I read slowly");
    expect(marked(s.el)).toBe("You don’t have");
    await tick(1700 * 5);
    expect(marked(s.el)).toBe("You don’t have");
    await click(byText(s.el, "button", "Play"));
    await tick(1700);
    expect(marked(s.el)).toBe("to read fast");
  });

  it("stands under the switches, which are what the step asks people to press", async () => {
    const s = await trying(false, "I lose focus");
    const aids = s.el.querySelector(".setup-aids")!, sample = s.el.querySelector(".setup-preview")!;
    expect(aids.compareDocumentPosition(sample) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("follows the switches", async () => {
    const s = await trying(false, "Letters or lines run together", "I forget what I’ve read");
    expect(s.el.querySelector(".setup-ruler")).not.toBeNull();
    expect(s.el.querySelector(".setup-question")).not.toBeNull();
    expect(s.el.querySelector<HTMLElement>(".setup-sample")!.style.letterSpacing).toBe("0.03em");
    for (const name of ["A ruler", "More space", "A short question"]) await click(byText(s.el, ".setup-aids button", name));
    expect(s.el.querySelector(".setup-ruler")).toBeNull();
    expect(s.el.querySelector(".setup-question")).toBeNull();
    expect(s.el.querySelector<HTMLElement>(".setup-sample")!.style.letterSpacing).toBe("");
    expect(byText(s.el, "button", "Pause")).toBeNull(); // nothing moves any more
  });
});
