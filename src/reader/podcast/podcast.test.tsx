// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextInQueue, paidSound, readQueue, twoVoices, writeQueue } from "../../lib/audio";
import { forgetService, noteService } from "../../lib/service";
import { setCurrentUser } from "../../lib/db";
import { showPart, type Shown } from "../test-reader";
import { now, putVoicesIn, said, takeVoicesOut, voice, VOICES } from "../listen/test-voice";
import { deviceVoice, makeLinePlayer, type PlayState, type Said, type Voice } from "./player";
import { makeTalk, partsOf, planFor, roomFor, tidyLines, noteFor, keptTalks, type Choice, type Line } from "./script";
import { splitLine } from "./split";
import { Podcast } from "./Podcast";

const ai = vi.hoisted(() => ({ settings: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true }, data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askData: ai.data }));
const api = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../lib/workspace", async (real) => ({ ...(await real<typeof import("../../lib/workspace")>()), apiFetch: api.fetch }));

const LINES: Line[] = [
  { who: "A", text: "Attention works like a spotlight.", quote: "Attention works like a spotlight" },
  { who: "B", text: "What does it light up?", quote: "" },
  { who: "A", text: "A small area, and the rest stays dark.", quote: "leaves the rest in the dark" },
  { who: "B", text: "So what helps most?", quote: "" },
];
const answer = { data: { title: "The spotlight", lines: LINES }, modelName: "a model" };

let s: Shown | null = null;
beforeEach(() => { setCurrentUser(`pc-${crypto.randomUUID()}`); localStorage.clear(); forgetService(); putVoicesIn(); ai.data.mockReset().mockResolvedValue(answer); api.fetch.mockReset(); ai.settings.share = "all"; ai.settings.enabled = true; });
afterEach(async () => { await s?.close(); s = null; takeVoicesOut(); vi.useRealTimers(); });
const text = () => document.querySelector(".rx-sheet")?.textContent ?? "";
const until = async (ok: () => unknown) => { for (let i = 0; i < 100 && !ok(); i++) await s!.act(() => new Promise((r) => setTimeout(r, 10))); expect(ok()).toBeTruthy(); };
const open = async (o: Parameters<typeof showPart>[1] = {}) => { s = await showPart(<Podcast />, o); await s.run("podcast"); return s; };

describe("making and playing a conversation", () => {
  it("is made once, labelled, kept with the item and played without asking again", async () => {
    await open();
    await s!.press("Make it");
    await until(() => text().includes("Written by AI from"));
    expect(ai.data).toHaveBeenCalledTimes(1);
    expect(text()).toContain("What does it light up?");
    await s!.press("Play");
    expect(now().text).toBe(LINES[0].text);
    const first = now().voice!.name;
    await s!.act(() => now().onend!());
    expect(now().text).toBe(LINES[1].text);
    expect(now().voice!.name).not.toBe(first);
    expect((await keptTalks("d1")).map((t) => t.title)).toEqual(["The spotlight"]);
    // Again, without a connection to the AI.
    await s!.press("Make another");
    await until(() => text().includes("Made before"));
    await s!.press(/The spotlight|about 3 min/);
    await until(() => text().includes("So what helps most?"));
    expect(ai.data).toHaveBeenCalledTimes(1);
  });
  it("says so when what came back is no conversation", async () => {
    ai.data.mockResolvedValue({ data: { title: "x", lines: [{ who: "A", text: "[music]", quote: "" }] }, modelName: "m" });
    await open();
    await s!.press("Make it");
    await until(() => text().includes("didn’t write a conversation"));
    expect(await keptTalks("d1")).toEqual([]);
  });
  it("offers reading aloud instead when AI is off, or only selected words may be sent", async () => {
    ai.settings.share = "passage";
    await open();
    expect(text()).toContain("only words you select");
    expect(s!.button("Listen to it read aloud")).not.toBeNull();
    expect(s!.button("Make it")).toBeNull();
    expect(ai.data).not.toHaveBeenCalled();
  });
  it("sends none of an item kept away from AI", async () => {
    await open({ doc: { noAi: true } });
    expect(s!.button("Make it")).toBeNull();
  });
  it("shows the paid voice switch only where the server has it", async () => {
    await open();
    expect(text()).not.toContain("Natural voice");
    await s!.act(() => noteService({ speech: true }));
    expect(text()).toContain("25 US cents");
    await s!.press(/Natural voice/);
    expect(s!.saved).toContainEqual({ paidVoice: true });
  });
});

describe("the player", () => {
  function fake() {
    let on: Said | null = null;
    const spoken: [string, number][] = [];
    const v: Voice = { say: (l, _r, from, _n, o) => { spoken.push([l.text, Math.round(from)]); on = o; }, at: () => 0, length: () => 10, stop: vi.fn(), setRate: vi.fn(), prime: vi.fn() };
    return { v, spoken, done: () => on!.done(), stopped: () => on!.stopped() };
  }
  const events = () => { let state: PlayState | null = null; const ended = vi.fn(); return { on: { change: (x: PlayState) => { state = x; }, ended, failed: vi.fn() }, state: () => state!, ended }; };

  it("goes on line by line, back and forward by line and by seconds, and says when it is over", () => {
    const f = fake(), e = events(), p = makeLinePlayer(LINES, f.v, 1, e.on);
    p.play();
    f.done();
    expect(e.state().index).toBe(1);
    p.jump(15);
    expect(f.spoken.at(-1)).toEqual([LINES[2].text, 5]);
    p.jump(-15);
    expect(f.spoken.at(-1)).toEqual([LINES[0].text, 5]);
    p.skip(1); p.skip(1); p.skip(1);
    expect(e.state().index).toBe(3);
    f.done();
    expect([e.ended.mock.calls.length, e.state().playing]).toEqual([1, false]);
  });
  it("stops when the device takes the sound away, and after the time asked", () => {
    vi.useFakeTimers();
    const f = fake(), e = events(), p = makeLinePlayer(LINES, f.v, 1, e.on);
    p.play();
    f.stopped();
    expect(e.state().playing).toBe(false);
    p.play();
    p.stopAfter(5);
    vi.advanceTimersByTime(5 * 60_000);
    expect(e.state()).toMatchObject({ playing: false, stopAfter: 0 });
  });
  it("takes only its own words out of the device’s queue", () => {
    vi.useFakeTimers();
    const cancel = vi.mocked(window.speechSynthesis.cancel), e = events(), p = makeLinePlayer(LINES, deviceVoice(() => twoVoices(VOICES.filter((v) => v.lang.startsWith("en")))), 1, e.on);
    p.play();
    p.stopAfter(5);
    cancel.mockClear();
    p.pause();
    expect(cancel).toHaveBeenCalledTimes(1);
    // Someone else reads now: neither the time running out nor closing it may cut them off.
    cancel.mockClear();
    vi.advanceTimersByTime(5 * 60_000);
    p.close();
    expect(cancel).not.toHaveBeenCalled();
  });
  it("tells two speakers apart with one voice by pitch, and moves on silently with none", () => {
    expect(twoVoices([voice("Only", "hi-IN")]).pitch).toEqual([0.95, 1.3]);
    expect(twoVoices([VOICES[0]]).voices).toBeNull();
    expect(twoVoices([VOICES[0]], VOICES[0].name).voices).not.toBeNull();
    vi.useFakeTimers();
    const done = vi.fn(), v = deviceVoice(() => twoVoices([]));
    v.say(LINES[0], 1, 0, undefined, { done, stopped: vi.fn() });
    expect(said).toHaveLength(0);
    vi.advanceTimersByTime(10_000);
    expect(done).toHaveBeenCalled();
  });
  it("gives up on a voice that never finishes, as when a call comes in", () => {
    vi.useFakeTimers();
    const stopped = vi.fn(), v = deviceVoice(() => twoVoices([voice("Only", "en-GB")]));
    v.say(LINES[0], 1, 0, undefined, { done: vi.fn(), stopped });
    vi.advanceTimersByTime(60_000);
    expect(stopped).toHaveBeenCalled();
  });
});

describe("what is made and sent", () => {
  it("cuts long pieces into parts between paragraphs and leaves short ones whole", () => {
    const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} ${"word ".repeat(20)}`).join("\n");
    expect(partsOf(long, 10)).toHaveLength(3);
    expect(partsOf(long, 10).join("")).toBe(long);
    expect(partsOf("short", 10)).toEqual(["short"]);
  });
  it("takes stage directions and names out of the lines", () => {
    expect(tidyLines([{ who: "A", text: "A: Well (laughs) yes [music]", quote: "" }, { who: "B", text: " [pause] ", quote: "" }]).map((l) => l.text)).toEqual(["Well yes"]);
  });
  it("notes a talk that came out in another language", () => {
    const hindi = "यह एक लंबा लेख है जो ध्यान और स्मृति के बारे में बताता है और बहुत कुछ समझाता है।";
    expect(noteFor(LINES, hindi)).toBe("It came out in English, not Hindi.");
  });
});

describe("a text that is too long to send whole", () => {
  const book = Array.from({ length: 6000 }, (_, i) => `Paragraph ${i} of the book goes on about its own thing for a while, as they do.`).join("\n");
  const choice = (what: Choice["what"], from: string): Choice => ({ what, name: "", text: book, from, section: "" });

  it("is made from parts of it, and says so", async () => {
    const sent: string[] = [];
    const talk = await makeTalk("b1", choice("all", "this book"), 10, (t) => { sent.push(t); return []; }, new AbortController().signal, () => {});
    expect(sent).toHaveLength(3);
    expect(sent.every((t) => t.length <= roomFor("all"))).toBe(true);
    expect(talk.from).toBe("parts of this book");
    expect(planFor(choice("all", "this book"), 3, roomFor("all")).from).toBe("the beginning of this book");
  });
  it("takes the last of what was read, not its beginning", () => {
    const { parts, from } = planFor(choice("read", "what you have read"), 3, roomFor("part"));
    expect(from).toBe("the last pages you read");
    expect(parts).toHaveLength(1);
    expect(parts[0].length).toBeGreaterThan(4000);
    expect(parts[0].length).toBeLessThanOrEqual(6000);
    expect(book.endsWith(parts[0])).toBe(true);
    const two = planFor(choice("read", "what you have read"), 6, roomFor("part")).parts;
    expect(two.every((p) => p.length <= 6000)).toBe(true);
    expect(book.endsWith(two.join(""))).toBe(true);
  });
  it("keeps every request to what the AI service takes", () => {
    for (const minutes of [3, 6, 10] as const) expect(planFor(choice("all", "this book"), minutes, roomFor("all", 12_000)).parts.every((p) => p.length <= 11_500)).toBe(true);
    const short = { ...choice("all", "this article"), text: book.slice(0, 5000) };
    expect(planFor(short, 3, roomFor("all", 12_000))).toEqual({ parts: [short.text], from: "this article" });
  });
  it("says in the sheet, before asking, and on the talk that only part of it goes", async () => {
    noteService({ service: { name: "My own model", openAi: false, contextChars: 1200 } });
    const long = `<p>${"Attention works like a spotlight and leaves the rest in the dark. ".repeat(60)}</p>`;
    await open({ html: long });
    await s!.press("The whole article");
    expect(text()).toContain("this will be made from the beginning of this article");
    await s!.press("Make it");
    await until(() => text().includes("Written by AI from the beginning of this article."));
    expect((ai.data.mock.calls[0][1] as { context: { text: string }[] }).context[0].text.length).toBeLessThanOrEqual(700);
  });
});

describe("a line for the device’s voice", () => {
  it("isn’t cut inside a number or a short form", () => {
    expect(splitLine("It grew 3.5 percent in the U.S. last year. Dr. Smith said no.", "en")).toEqual(["It grew 3.5 percent in the U.S. last year.", "Dr. Smith said no."]);
  });
});

describe("the paid sound", () => {
  it("is asked for once, then kept and played without a connection", async () => {
    api.fetch.mockResolvedValue(new Response("sound", { headers: { "content-type": "audio/mpeg" } }));
    await Promise.all([paidSound("d1", "Hello", "A"), paidSound("d1", "Hello", "A")]);
    await paidSound("d1", "Hello", "A");
    expect(api.fetch).toHaveBeenCalledTimes(1);
    api.fetch.mockResolvedValue(new Response(JSON.stringify({ error: "Today’s allowance is used up." }), { status: 429 }));
    await expect(paidSound("d1", "Other", "A")).rejects.toThrow("used up");
  });
});

describe("play all", () => {
  it("keeps the list and takes it to the next, then ends", () => {
    writeQueue({ ids: ["a", "b"], at: 0, how: "read" });
    const next = nextInQueue(readQueue()!)!;
    expect(next).toMatchObject({ at: 1, go: true });
    expect(nextInQueue(next)).toBeNull();
    writeQueue(null);
    expect(readQueue()).toBeNull();
    localStorage.setItem("paperdesk.playall", "{bad");
    expect(readQueue()).toBeNull();
  });
});
