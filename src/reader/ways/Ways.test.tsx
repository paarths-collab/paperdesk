// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { DEFAULT_COMFORT, DEFAULT_MODES } from "../../lib/reading";
import { MOODS, moodOf } from "../../lib/presets";
import { listPresets, savePreset } from "../../lib/study";
import type { Preset } from "../../lib/types";
import { useCommand, useReader } from "../reader";
import { Full } from "../sheet";
import { showPart, typeInto, type Shown } from "../test-reader";
import { Ways } from "./Ways";

let s: Shown | null = null;
/** What the other parts were asked to do. */
let asked: string[] = [];
beforeEach(async () => { asked = []; await db().presets.clear(); });
afterEach(async () => { await s?.close(); s = null; vi.useRealTimers(); });

/** Stands in for the parts that take these commands on. */
function Others() {
  const r = useReader();
  useCommand("sentence", (arg) => { asked.push("sentence"); void arg; r.setSheet("sentence"); });
  useCommand("listen", () => { asked.push("listen"); });
  useCommand("session", (arg) => { asked.push(`session ${arg.minutes}`); });
  useCommand("text", () => { asked.push("text"); });
  return <Full id="sentence" title="One sentence at a time"><p>…</p></Full>;
}
const show = (o: Parameters<typeof showPart>[1] = {}) => showPart(<><Others /><Ways /></>, o);
const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q);
const words = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const tile = (name: string) => [...document.querySelectorAll<HTMLElement>(".rx-tile")].find((t) => words(t.querySelector("b")) === name)!;
const inUse = () => [...document.querySelectorAll('.rx-tile[aria-pressed="true"] b')].map(words);
const own = (p: Partial<Preset> & { name: string }) => savePreset({ start: "page", modes: { ...DEFAULT_MODES }, comfort: null, ...p });
const saved = async () => (await listPresets()).map((p) => p.name);

describe("Ways to read", () => {
  it("starts with the six moods, then the switches, other ways in, and comfort", async () => {
    s = await show();
    await s.run("ways");
    expect([...document.querySelectorAll(".rx-group h3")].map(words)).toEqual(["How are you feeling?", "While you read", "Another way in", "Comfort"]);
    expect([...document.querySelectorAll(".wy-moods b")].map(words)).toEqual(MOODS.map((m) => m.name));
    expect(inUse()).toEqual([]);
    expect(document.activeElement).toBe(tile("Tired"));
    // The same command closes it, and so does its key, also a key of one's own.
    await s.run("ways");
    expect(s.r.sheet).toBeNull();
    const key = (k: string) => s!.act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
    await s.run("ways"); await key("j");
    expect(s.r.sheet).toBe("ways");
    await key("w");
    expect(s.r.sheet).toBeNull();
    await s.close();
    s = await show({ settings: { keys: { ways: "y" } } });
    await s.run("ways"); await key("w");
    expect(s.r.sheet).toBe("ways");
    await key("y");
    expect(s.r.sheet).toBeNull();
  });

  it("uses a mood for this visit and closes; the usual settings stay as they are", async () => {
    s = await show();
    await s.run("ways");
    await s.act(() => tile("Busy").click());
    expect(s.r.sheet).toBeNull();
    expect(s.r.visit?.preset.id).toBe("busy");
    expect(s.r.settings.modes.guide).toBe("sentence");
    expect(s.saved).toEqual([]);
    expect(asked).toEqual(["session 5"]);
    await s.run("ways");
    expect(inUse()).toEqual(["Busy"]);
  });

  it("starts what the mood starts with, and leaves a window that is something else", async () => {
    s = await show();
    await s.run("sentence"); await s.run("ways");
    await s.act(() => tile("Tired").click());
    expect([s.r.window, s.r.sheet]).toEqual([null, null]);
    expect(asked).toEqual(["sentence", "listen"]);
    // The window it asks for is there already: it just comes back into view.
    await s.run("sentence"); await s.run("ways");
    await s.act(() => tile("Distracted").click());
    expect([s.r.window, s.r.visit?.preset.id]).toEqual(["sentence", "distracted"]);
    expect(asked).toEqual(["sentence", "listen", "sentence"]);
  });

  it("switches the aids on and off at once, all of them together too, with a way back", async () => {
    s = await show({ settings: { modes: { ...DEFAULT_MODES, wpm: 300 } } });
    await s.run("ways");
    expect(s.button("All off")).toBeNull();
    await s.press("Spotlight"); await s.press("Phrase");
    expect(s.r.settings.modes).toMatchObject({ guide: "phrase", spotlight: true, wpm: 300 });
    expect(s.button("Spotlight")!.getAttribute("aria-checked")).toBe("true");
    const sliders = [...document.querySelectorAll<HTMLInputElement>('.wy-guide input[type="range"]')];
    expect(sliders.map((x) => [x.min, x.max, x.getAttribute("aria-valuetext")])).toEqual([["3", "5", "4"], ["80", "900", "300 words a minute"]]);
    await s.act(() => typeInto(sliders[0], "5"));
    expect(s.r.settings.modes.phrase).toBe(5);
    await s.press("All off");
    expect(s.r.settings.modes).toEqual({ ...DEFAULT_MODES, wpm: 300, phrase: 5 });
    expect(document.querySelector('.wy-guide input[type="range"]')).toBeNull();
    await s.press("Undo “All off”");
    expect(s.r.settings.modes).toMatchObject({ guide: "phrase", spotlight: true, phrase: 5 });
  });

  it("shows the true state while a visit is on, and changes only the visit", async () => {
    s = await show({ preset: moodOf("distracted")!.preset });
    await s.run("ways");
    expect(s.button("Spotlight")!.getAttribute("aria-checked")).toBe("true");
    expect(words($(".rx-seg [aria-pressed=true]"))).toBe("Sentence");
    expect(words($(".rx-top p"))).toBe("“Distracted” is on, just for now. Keep Back to my usual");
    await s.press("Reading ruler");
    expect(s.r.visit!.patch.modes).toMatchObject({ ruler: true, spotlight: true });
    s.saved.length = 0;
    await s.press("Back to my usual");
    expect([s.r.visit, s.r.sheet, s.saved]).toEqual([null, "ways", []]);
    expect(document.activeElement).toBe(tile("Distracted"));
  });

  it("can keep a visit from the sheet too", async () => {
    s = await show({ preset: moodOf("busy")!.preset });
    await s.run("ways"); await s.press("Reading ruler"); await s.press("Keep");
    expect([s.r.visit, s.r.sheet]).toEqual([null, "ways"]);
    expect(s.saved.at(-1)).toEqual({ preset: "busy", modes: { ...DEFAULT_MODES, guide: "sentence", ruler: true } });
    expect(words($(".rx-top p"))).toBe("The page can adapt to you. Try anything.");
    expect(s.toasts.at(-1)!.msg).toBe("Kept as your usual way of reading.");
  });

  it("leads to one sentence at a time, listening and the text settings", async () => {
    s = await show();
    await s.run("ways"); await s.press("One sentence at a time");
    expect([s.r.window, s.r.sheet]).toEqual(["sentence", "sentence"]);
    // Text settings can lie over the window; listening happens on the page.
    await s.run("ways"); await s.press("Text, spacing and colours");
    expect([s.r.window, s.r.sheet]).toEqual(["sentence", "sentence"]);
    await s.run("ways"); await s.press("Listen");
    expect([s.r.window, s.r.sheet]).toEqual([null, null]);
    expect(asked).toEqual(["sentence", "text", "listen"]);
    // Nobody takes speed reading on here.
    await s.run("ways"); await s.press("Speed reading");
    expect(s.toasts.at(-1)!.msg).toBe("That can’t be opened here.");
  });
});

describe("own presets", () => {
  it("keep the present mix under a name, which is then the one in use", async () => {
    s = await show({ settings: { modes: { ...DEFAULT_MODES, guide: "sentence", spotlight: true } } });
    await s.run("ways"); await s.press("Save as my own");
    expect(words($(".rx-top h2"))).toBe("Save as my own");
    expect(words($(".rx-top p"))).toBe("It holds: Sentence, spotlight.");
    const name = $<HTMLInputElement>(".wy-form input")!;
    expect([name.value, document.activeElement === name]).toEqual(["My way to read", true]);
    await s.act(() => typeInto(name, "Evening train"));
    await s.act(() => typeInto($(".wy-form select"), "listen"));
    await s.press("10"); await s.press("Questions after each section");
    expect(words($(".rx-top p"))).toBe("It holds: Sentence, spotlight, 10 minutes, questions, starts with listening.");
    await s.press("Save");
    expect(await listPresets()).toMatchObject([{ name: "Evening train", start: "listen", minutes: 10, questions: true, comfort: null, modes: { guide: "sentence", spotlight: true } }]);
    expect(inUse()).toEqual(["Evening train"]);
    expect(document.activeElement).toBe(tile("Evening train"));
    expect(words(tile("Evening train").querySelector("small"))).toBe("Sentence, spotlight, 10 minutes, questions, starts with listening");
  });

  it("take the spacing along when it isn't the usual one, or when asked to", async () => {
    const comfort = { ...DEFAULT_COMFORT, word: 0.12 };
    s = await show({ settings: { comfort } });
    await s.run("ways"); await s.press("Save as my own");
    expect(s.button("With this spacing and contrast")!.getAttribute("aria-checked")).toBe("true");
    await s.press("With this spacing and contrast"); await s.press("With this spacing and contrast");
    await s.press("Save");
    expect((await listPresets())[0].comfort).toEqual(comfort);
  });

  it("saved during a visit take its place, and the page stays as it is", async () => {
    s = await show({ preset: moodOf("tired")!.preset });
    await s.run("ways"); await s.press("Spotlight"); await s.press("Save as my own"); await s.press("Save");
    const [mine] = await listPresets();
    expect(s.r.visit).toMatchObject({ preset: { id: mine.id }, patch: { preset: mine.id, modes: { guide: "sentence", spotlight: true } } });
  });

  it("need a name of their own", async () => {
    await own({ name: "Train" });
    s = await show();
    await s.run("ways"); await s.press("Save as my own");
    const name = () => $<HTMLInputElement>(".wy-form input")!;
    await s.act(() => typeInto(name(), "  ")); await s.press("Save");
    expect(words($("[role=alert]"))).toBe("Give it a name, so you can find it again.");
    await s.act(() => typeInto(name(), "train")); await s.press("Save");
    expect(words($("[role=alert]"))).toBe("You already have “Train”. Please choose another name.");
    expect([await saved(), document.activeElement === name()]).toEqual([["Train"], true]);
    // Esc goes back to the list first.
    await s.act(() => name().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect([s.r.sheet, words($(".rx-top h2")), words(document.activeElement)]).toEqual(["ways", "Ways to read", "Save as my own…"]);
  });

  it("are used with one tap, with everything they hold", async () => {
    await own({ name: "Train", modes: { ...DEFAULT_MODES, guide: "phrase", wpm: 180 }, comfort: { ...DEFAULT_COMFORT, letter: 0.03 }, minutes: 25 });
    s = await show();
    await s.run("ways");
    await s.act(() => tile("Train").click());
    expect(s.r.settings).toMatchObject({ modes: { guide: "phrase", wpm: 180 }, comfort: { letter: 0.03 } });
    expect([s.r.visit!.preset.name, asked, s.r.sheet]).toEqual(["Train", ["session 25"], null]);
  });

  it("can be renamed and changed, also while in use", async () => {
    const p = await own({ name: "Train", minutes: 7 });
    s = await show({ preset: p });
    await s.run("ways"); await s.press("Change “Train”"); await s.press("Rename or change");
    // A length that isn't among the choices is shown with them.
    expect(words($(".wy-form .rx-seg [aria-pressed=true]"))).toBe("7");
    await s.act(() => typeInto($(".wy-form input"), "Bus")); await s.press("Save");
    expect(await listPresets()).toMatchObject([{ id: p.id, name: "Bus", minutes: 7 }]);
    expect(s.r.visit!.preset.name).toBe("Bus");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change “Bus”");
  });

  it("can be brought up to date with how the page is set now, and that can be undone", async () => {
    await own({ name: "Train", modes: { ...DEFAULT_MODES, guide: "sentence" } });
    s = await show({ settings: { modes: { ...DEFAULT_MODES, ruler: true } } });
    await s.run("ways"); await s.press("Change “Train”"); await s.press("Update to how it is set now");
    expect((await listPresets())[0].modes).toMatchObject({ guide: "off", ruler: true });
    expect(words(document.activeElement)).toBe("Undo");
    await s.press("Undo");
    expect((await listPresets())[0].modes).toMatchObject({ guide: "sentence", ruler: false });
    // Nothing to update when it is the same.
    await s.press("Sentence"); await s.press("Reading ruler"); await s.press("Change “Train”");
    expect(s.button("Update to how it is set now")).toBeNull();
  });

  it("are deleted with a way back", async () => {
    await own({ name: "Train", created: 1 }); await own({ name: "Garden", created: 2 });
    s = await show();
    await s.run("ways"); await s.press("Change “Train”"); await s.press("Delete");
    expect(await saved()).toEqual(["Garden"]);
    expect(words($(".wy-done"))).toBe("“Train” is deleted. Undo");
    expect(words(document.activeElement)).toBe("Undo");
    await s.press("Undo");
    expect(await saved()).toEqual(["Train", "Garden"]);
    expect(document.activeElement).toBe(tile("Train"));
  });

  it("don't get in the way of the rest when they can't be read or saved", async () => {
    s = await show();
    const broken = vi.spyOn(db().presets, "toArray").mockRejectedValue(new Error("disk"));
    await s.run("ways");
    expect(document.querySelectorAll(".wy-moods .rx-tile")).toHaveLength(6);
    const full = vi.spyOn(db().presets, "put").mockRejectedValue(new Error("full"));
    await s.press("Save as my own"); await s.press("Save");
    expect(words($("[role=alert]"))).toBe("That couldn’t be saved. Please try again.");
    broken.mockRestore(); full.mockRestore();
  });
});

describe("just for now", () => {
  const bar = () => $(".wy-visit");
  it("says what is on, and goes back to the usual settings", async () => {
    s = await show({ preset: moodOf("tired")!.preset, size: "wide" });
    expect(bar()!.getAttribute("aria-label")).toBe("Tired, just for now");
    expect(s.r.settings.modes.guide).toBe("sentence");
    await s.press("Back to my usual");
    expect([s.r.visit, s.r.settings.modes.guide, s.saved]).toEqual([null, "off", []]);
    expect(bar()).toBeNull();
  });

  it("shrinks after a while of reading, not while a sheet covers it, and opens again with a tap", async () => {
    s = await show({ preset: moodOf("tired")!.preset, size: "wide" });
    const ticks = new Set<() => void>(), attention = s.r.attention!;
    vi.spyOn(attention, "on").mockImplementation((fn) => { ticks.add(fn); return () => { ticks.delete(fn); }; });
    const tick = (n: number) => s!.act(() => { for (let i = 0; i < n; i++) for (const fn of [...ticks]) fn(); });
    // Listen again with the clock in our hands.
    await s.run("ways"); await tick(60); await s.run("ways");
    expect(bar()).not.toBeNull();
    await tick(14);
    expect(bar()).not.toBeNull();
    await tick(1);
    expect([bar(), words($(".wy-pill"))]).toEqual([null, "🥱Tired"]);
    await s.press("Tired, just for now");
    expect(document.activeElement).toBe(bar());
    // While the keyboard is in it, it stays.
    await tick(60);
    expect(bar()).not.toBeNull();
  });

  it("starts small on a phone where another bar is there too, and still says that it is for now", async () => {
    s = await show({ preset: moodOf("distracted")!.preset });
    expect([bar(), words($(".wy-pill"))]).toEqual([null, "😵Distracted just for now"]);
    await s.press("Distracted, just for now");
    expect(s.button("Back to my usual")).not.toBeNull();
    await s.close();
    s = await show({ preset: moodOf("focused")!.preset });
    expect(bar()).not.toBeNull();
  });
});
