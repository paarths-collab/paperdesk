// @vitest-environment jsdom
// What sounds in the reader, and what is said to it meanwhile: the reading voice, a conversation, a translation read
// aloud, the paid voice, "Play all", and orders given by voice.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readQueue, writeQueue } from "../lib/audio";
import { db, setCurrentUser } from "../lib/db";
import { forgetService, noteService } from "../lib/service";
import { Dock } from "./dock";
import { AfterHighlight } from "./after/AfterHighlight";
import { Language } from "./language/Language";
import { Listening } from "./listen/Listening";
import { now, putVoicesIn, said, takeVoicesOut } from "./listen/test-voice";
import { Podcast } from "./podcast/Podcast";
import { Talk } from "./talk/Talk";
import { useCommand } from "./reader";
import { DOC, showPart, type Shown } from "./test-reader";

const ai = vi.hoisted(() => ({ share: "all", data: vi.fn() }));
vi.mock("../lib/ai", async (real) => ({
  ...(await real<typeof import("../lib/ai")>()), askData: ai.data, useAiUsage: () => ({ quick: { used: 0, limit: 100 } }),
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: ai.share, sort: false, available: true }),
}));
const server = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../lib/workspace", async (real) => ({ ...(await real<typeof import("../lib/workspace")>()), apiFetch: server.fetch }));

/** A recogniser that says what a test tells it to. */
class Ears {
  static last: Ears;
  onresult?: (e: { results: { transcript: string }[][] }) => void; onend?: () => void;
  start() { Ears.last = this; }
  stop() { this.onend!(); }
  abort() { this.onend!(); }
}
const LINES = ["Attention works like a spotlight.", "What does it light up?", "A small area.", "So what helps most?"].map((text, i) => ({ who: i % 2 ? "B" : "A", text, quote: "" }));
const sound = () => new Response("sound", { headers: { "content-type": "audio/mpeg" } });
const spoken = () => server.fetch.mock.calls.filter(([path]) => path === "/api/speech");

let s: Shown | null = null;
beforeEach(async () => {
  setCurrentUser(`sd-${crypto.randomUUID()}`);
  localStorage.clear(); forgetService(); putVoicesIn(); ai.share = "all";
  ai.data.mockReset().mockResolvedValue({ data: { title: "The spotlight", lines: LINES }, modelName: "m" });
  server.fetch.mockReset().mockImplementation(async () => sound());
  (window as unknown as Record<string, unknown>).webkitSpeechRecognition = Ears;
});
afterEach(async () => { await s?.close(); s = null; takeVoicesOut(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const sleep = (ms = 20) => s!.act(() => new Promise((r) => setTimeout(r, ms)));
const until = async (ok: () => unknown) => { for (let i = 0; i < 100 && !ok(); i++) await sleep(10); expect(ok()).toBeTruthy(); };
const line = () => document.querySelector(".tk")?.textContent ?? "";
const talking = () => !!document.querySelector('.pc-play[aria-label="Pause"]');
const reading = () => s!.api.narrator.state().playing;
/** Makes a conversation and has it playing, with its sheet closed. */
async function converse() {
  await s!.run("podcast");
  await s!.press("Make it");
  await until(() => s!.button("Play"));
  await s!.press("Play");
  await s!.act(() => s!.r.setSheet(null));
  expect(talking()).toBe(true);
}
async function open() {
  await s!.run("talk");
  if (s!.button("OK, listen")) await s!.press("OK, listen");
}
async function say(words: string) {
  await open();
  await s!.act(() => { Ears.last.onresult!({ results: [[{ transcript: words }]] }); Ears.last.onend!(); });
  await sleep();
}

describe("the paid voice keeps to what may be sent", () => {
  it.each(["the settings read here", "the settings on screen"])("sends nothing when only selected words may go (%s)", async (which) => {
    noteService({ speech: true });
    if (which === "the settings on screen") ai.share = "passage";
    const settings = which === "the settings read here" ? { paidVoice: true, ai: { enabled: true, engine: "openai" as const, model: "quick" as const, effort: "auto" as const, country: "", share: "passage" as const, sort: false } } : { paidVoice: true };
    s = await showPart(<Podcast />, { settings });
    await s.act(() => s!.api.narrator.play());
    await sleep(100);
    expect(spoken()).toEqual([]);
    expect(said.length).toBeGreaterThan(0);
  });
  it("says why where the switch would be", async () => {
    noteService({ speech: true });
    ai.share = "passage";
    s = await showPart(<Listening />);
    await s.act(() => s!.r.setSheet("voices"));
    expect(document.querySelector(".rx-sheet")!.textContent).toContain("The natural voice is off, because your settings send only words you select.");
    expect(s.button(/Natural voice/)).toBeNull();
  });
});

describe("orders by voice while a conversation plays", () => {
  beforeEach(async () => { s = await showPart(<><Podcast /><Talk /></>); await converse(); });
  it("quietens it for the microphone and lets it go on after an order", async () => {
    await open();
    expect(talking()).toBe(false);
    await s!.act(() => { Ears.last.onresult!({ results: [[{ transcript: "bigger text" }]] }); Ears.last.onend!(); });
    await sleep();
    expect(talking()).toBe(true);
    expect(reading()).toBe(false);
  });
  it("pauses, and plays again, the conversation and not the article", async () => {
    await say("pause");
    expect(talking()).toBe(false);
    await say("play");
    expect(talking()).toBe(true);
    expect(reading()).toBe(false);
  });
  it("goes on a line", async () => {
    await say("next");
    expect(talking()).toBe(true);
    expect(now().text).toBe(LINES[1].text);
  });
  it("stops the conversation in ten minutes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await say("stop in 10 minutes");
    expect(talking()).toBe(true);
    expect(reading()).toBe(false);
    await s!.act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(talking()).toBe(false);
  });
});

it("quietens a conversation in the paid voice too", async () => {
  noteService({ speech: true });
  s = await showPart(<><Podcast /><Talk /></>, { settings: { paidVoice: true } });
  await converse();
  await open();
  expect(talking()).toBe(false);
  await s.act(() => { Ears.last.onresult!({ results: [[{ transcript: "pause" }]] }); Ears.last.onend!(); });
  await sleep();
  expect([talking(), line().includes("Paused")]).toEqual([false, true]);
});

it("never lets a conversation and a translation talk at once", async () => {
  ai.data.mockImplementation(async (task: string, o: { context: { text: string }[] }) => task === "podcast"
    ? { data: { title: "The spotlight", lines: LINES }, modelName: "m" }
    : { modelName: "m", data: { parts: (o.context.map((c) => c.text).join("\n").match(/^\[\d+\] /gm) ?? []).map((_, i) => `अनुवाद ${i + 1}`) } });
  s = await showPart(<><Language /><Podcast /><Talk /></>);
  await converse();
  await s.run("translate"); await sleep(600); await s.press("Show it"); await sleep(600);
  await s.run("translate"); await sleep(50); await s.press("Read it in Hindi"); await sleep(100);
  expect([talking(), !!s.button("Stop reading")]).toEqual([false, true]);
  // "Pause" means the translation, and "play" goes on with it.
  await say("pause");
  expect([talking(), !!s.button("Stop reading")]).toEqual([false, false]);
  await say("play");
  expect([talking(), !!s.button("Stop reading")]).toEqual([false, true]);
  await s.press("Play");
  expect([talking(), !!s.button("Stop reading")]).toEqual([true, false]);
}, 20_000);

it.each(["closed", "out of time"])("leaves the reading voice alone when a paused conversation is %s", async (how) => {
  s = await showPart(<><Listening /><Podcast /></>);
  await converse();
  if (how === "out of time") {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await s.run("podcast");
    await s.act(() => { const after = [...document.querySelectorAll<HTMLSelectElement>(".pc-set select")].at(-1)!; after.value = "5"; after.dispatchEvent(new Event("change", { bubbles: true })); });
    await s.act(() => s!.r.setSheet(null));
  }
  await s.press("Pause");
  await s.act(() => s!.api.narrator.play());
  await sleep(300);
  const cancel = vi.mocked(window.speechSynthesis.cancel);
  cancel.mockClear();
  if (how === "closed") await s.press("Close the conversation");
  else {
    // The other voice has started, so the time that was set is over.
    await s.run("podcast");
    expect([...document.querySelectorAll<HTMLSelectElement>(".pc-set select")].at(-1)!.value).toBe("0");
    await s.act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 100));
  }
  expect(cancel).not.toHaveBeenCalled();
});

describe("asked for by voice", () => {
  const heard = () => now()?.text;
  const sense = { found: true, source: "wiktionary", word: "spotlight", url: "https://en.wiktionary.org/wiki/spotlight", senses: [{ pos: "noun", meaning: "A bright lamp that lights one place.", example: "Stand in it." }] };
  it.each([
    ["the dictionary’s first meaning", sense, "A bright lamp that lights one place."],
    ["that there is no entry", { found: false }, "Neither Wiktionary nor Wikipedia has an entry for this."],
  ])("reads %s aloud", async (_name, body, aloud) => {
    server.fetch.mockImplementation(async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
    s = await showPart(<><AfterHighlight /><Talk /></>);
    await s.act(() => s!.api.narrator.play());
    await say("what does spotlight mean");
    await sleep(1300);
    expect(heard()).toBe(aloud);
  });
  it.each(["note please", "note this", "make a note", "note that down"])("“%s” opens a note to write in, and saves nothing by itself", async (words) => {
    // (The views open the notepad for "note" when no words are selected.)
    const opened = vi.fn();
    function Notepad() { useCommand("note", opened); return null; }
    s = await showPart(<><Notepad /><Talk /></>);
    await say(words);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(line()).toContain("Open a note");
    expect(s.r.list).toEqual([]);
  });
});

describe("play all", () => {
  const item = (id: string, over = {}) => db().docs.put({ ...DOC, id, sourceKey: id, text: "Words here.", ...over });
  beforeEach(async () => { await item("gone", { deleted: true }); await item("empty", { words: 0, text: "", html: "", previewOnly: true }); await item("last"); });
  const list = (over = {}) => writeQueue({ ids: ["d1", "gone", "empty", "last"], at: 0, how: "read", ...over });

  it("passes over what is gone or has no text, and says so on the next one", async () => {
    list();
    s = await showPart(<Podcast />);
    await s.press("Next");
    await until(() => readQueue()?.at === 3);
    expect(readQueue()).toMatchObject({ skipped: 2, go: true });
    await s.close();
    s = await showPart(<Podcast />, { doc: { id: "last" } });
    expect(s.toasts.map((t) => t.msg)).toContain("Skipped 2 with no text to read");
  });
  it("says so when nothing that can be read is left", async () => {
    writeQueue({ ids: ["d1", "empty"], at: 0, how: "read" });
    s = await showPart(<Podcast />);
    await s.press("Next");
    await until(() => s!.toasts.some((t) => t.msg === "Skipped one with no text to read. That’s the end of your list"));
    expect(readQueue()).toBeNull();
  });
  it("offers the next one when an item doesn’t start", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    list({ go: true });
    s = await showPart(<Dock><Podcast /></Dock>);
    expect(s.r.offers).toEqual([]);
    await s.act(() => vi.advanceTimersByTimeAsync(9000));
    expect(s.r.offers.map((o) => o.text)).toEqual(["This one hasn’t started."]);
  });
});
