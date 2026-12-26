// @vitest-environment jsdom
// The parts together: what waits while something lies over it or a short session is over, what goes on afterwards,
// and that help never ends the text or moves the place.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../lib/db";
import { FullScreen } from "./full/FullScreen";
import { Listening } from "./listen/Listening";
import { now, putVoicesIn, said, takeVoicesOut } from "./listen/test-voice";
import { Modes } from "./modes/Modes";
import { Rescue } from "./rescue/Rescue";
import { useReader } from "./reader";
import { Sheet } from "./sheet";
import { Sitting } from "./session/Sitting";
import { SETTINGS, showPart, type ShowOptions, type Shown } from "./test-reader";

vi.mock("../lib/ai", async (real) => ({ ...(await real<typeof import("../lib/ai")>()), useAiSettings: () => ({ enabled: true, available: false, share: "all" }) }));

const HTML = `
<p>One is the first. Two is the second here. Three.</p>
<p>Four comes after it. Five follows four.</p>
<table><tbody><tr><td>Six</td></tr></tbody></table>
<p>Last of all.</p>`;

/** A sheet for writing, as the flashcard's and the note's are. */
function Card() { const r = useReader(); return r.sheet === "card" ? <Sheet id="card" title="A card"><textarea aria-label="Front" /></Sheet> : null; }

let s: Shown;
async function show(o: ShowOptions = {}): Promise<Shown> {
  s = await showPart(<><Modes /><FullScreen /><Listening /><Rescue /><Sitting /><Card /></>, { html: HTML, ...o });
  return s;
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "performance"], shouldAdvanceTime: true }); putVoicesIn(); });
afterEach(async () => {
  await s.close();
  for (const t of ["sessions", "positions"] as const) await db()[t].clear();
  vi.useRealTimers(); vi.restoreAllMocks(); takeVoicesOut();
});

const wait = (ms: number) => s.act(() => vi.advanceTimersByTimeAsync(ms));
const at = (words: string) => s.api.text().indexOf(words);
const state = () => s.api.narrator.state();
const shown = () => document.querySelector(".fw-room")?.textContent?.replace(/\s+/g, " ").trim();
const escape = () => s.act(() => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
const openWindow = async (id: "sentence" | "speed", words: string) => { await s.run(id, { offset: at(words) }); };
/** The voice says all there is to say. */
const sayItAll = async () => { for (let i = 0; i < 20 && state().playing; i++) await s.act(async () => { now().onstart?.(); await vi.advanceTimersByTimeAsync(100); now().onend?.(); await vi.advanceTimersByTimeAsync(1500); }); };

describe("reading slowly in the window of one sentence", () => {
  it.each(["Four comes", "Last of all"])("reads the passage and leaves the window at its sentence (%s)", async (words) => {
    await show();
    await openWindow("sentence", words);
    const was = shown();
    await s.run("explain", { offset: at(words), end: at(words) + 12 });
    await s.press("Read it slowly");
    expect(state()).toMatchObject({ playing: true, rate: 0.75 });
    await sayItAll();
    expect(state().playing).toBe(false);
    await s.press("Got it");
    await wait(12_000);
    expect([shown(), s.button("Mark as finished"), state().playing]).toEqual([was, null, false]);
  });

  it("isn’t taken for the end of the text when the voice is only stopped", async () => {
    await show();
    await openWindow("sentence", "Two is");
    await s.press("Read to me");
    await s.act(() => s.api.narrator.stop());
    expect([shown(), s.button("Back to the page")]).toEqual(["Two is the second here.", null]);
  });

  it("still ends with the last card when it has read to the end", async () => {
    await show();
    await openWindow("sentence", "Last of all");
    await s.press("Read to me");
    await sayItAll();
    expect(s.button("Back to the page")).not.toBeNull();
  });

  it("reads in speed reading too, and the window stays", async () => {
    await show();
    await openWindow("speed", "Four comes");
    await s.run("explain");
    await s.press("Read it slowly");
    expect([s.r.window, state().playing, now().text]).toEqual(["speed", true, "Four comes after it."]);
  });
});

describe("after help, what was on is on again", () => {
  it("the voice of the window, from the sentence in view", async () => {
    await show();
    await openWindow("sentence", "Two is");
    await s.press("Read to me");
    await s.run("rescue");
    await s.press("I’m confused");
    expect(state().playing).toBe(false);
    await escape();
    expect([state().playing, now().text, shown()]).toEqual([true, "Two is the second here.", "Two is the second here."]);
  });

  it("the highlighting that moved by itself", async () => {
    await show({ settings: { modes: { ...SETTINGS.modes, guide: "sentence" } } });
    await s.press("Move on by itself");
    expect(s.button("Pause")).not.toBeNull();
    await s.run("explain");
    expect(s.button("Pause")).toBeNull();
    await escape();
    expect(s.button("Pause")).not.toBeNull();
  });
});

describe("a sheet for writing", () => {
  it("has the voice wait, and it goes on afterwards", async () => {
    await show();
    await s.run("listen");
    await s.act(() => s.r.setSheet("card"));
    expect(state().playing).toBe(false);
    await escape();
    expect(state().playing).toBe(true);
  });

  it("so does a note on a highlight, once something is typed, until they leave it", async () => {
    await show();
    await s.run("listen");
    await s.act(() => s.api.openNote({ start: 0, end: 3, text: "One", prefix: "", suffix: "", section: "" }));
    expect(state().playing).toBe(false); // a window for a new note is there to be written in
    const n = said.length;
    await wait(2000);
    expect([state().playing, said.length]).toEqual([false, n]);
    await s.act(() => s.api.closePopover());
    await wait(500);
    expect(state().playing).toBe(true);
  });
});

describe("when the time of a short session is up", () => {
  const stopOffer = () => s.r.offers.find((o) => o.id === "stop");
  const pass = (seconds: number) => s.act(() => { for (let i = 0; i < seconds; i++) { if (i % 30 === 0) window.dispatchEvent(new Event("keydown")); vi.advanceTimersByTime(1000); } });
  /** Two minutes, with something that moves slowly enough not to come to the end first. */
  const long = `<p>${"A few words that say very little today. ".repeat(12)}</p>`.repeat(12);
  const moving = () => !!s.button("Pause");

  it.each([
    ["the highlighting", "guide"], ["one sentence at a time", "sentence"], ["speed reading", "speed"],
  ])("%s waits, the offer stays, and “A bit more” goes on", async (_name, what) => {
    s = await showPart(<><Modes /><FullScreen /><Sitting /></>, { html: long, doc: { id: `up-${what}` }, settings: { modes: { ...SETTINGS.modes, wpm: 150, ...(what === "guide" && { guide: "sentence" }) } } });
    await s.run("session", { minutes: 2 });
    if (what === "guide") await s.press("Move on by itself");
    else { await s.run(what as "sentence" | "speed"); await s.press(what === "speed" ? "Play" : "Move by itself"); }
    expect(moving()).toBe(true);
    for (let i = 0; i < 400 && !stopOffer(); i++) await pass(1); // (a second at a time, so the screen keeps up)
    expect(stopOffer()).toBeTruthy();
    expect(moving()).toBe(false);
    await pass(120);
    expect([moving(), !!stopOffer()]).toEqual([false, true]);
    await s.press("A bit more");
    expect([moving(), !!stopOffer()]).toEqual([true, false]);
  }, 30_000);
});
