// @vitest-environment jsdom
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandArg } from "../../lib/commands";
import { now as said, putVoicesIn, takeVoicesOut } from "../listen/test-voice";
import { useCommand, useKitEvent, useReader } from "../reader";
import { Sheet } from "../sheet";
import { DOC, selectWords, SETTINGS, showPart, type ShowOptions, type Shown } from "../test-reader";
import { FullScreen } from "./FullScreen";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const HTML = `
<p>One is the first. Two is <em>the second</em> here. Three.</p>
<h2>A part</h2>
<p>Four comes after it.</p>
<figure><img src="${PNG}" alt="A hill"><figcaption>The hill at noon.</figcaption></figure>
<ul><li>Shoes.</li></ul>
<p>Last of all.</p>`;

/** The other parts these windows ask for help, and what they were asked. */
const asked: [string, CommandArg][] = [];
function Others() {
  const r = useReader();
  useCommand("explain", (arg) => { asked.push(["explain", arg]); r.setSheet("explain"); });
  useCommand("check", (arg) => { asked.push(["check", arg]); });
  useCommand("done", (arg) => { asked.push(["done", arg]); });
  useCommand("listen", (arg) => { asked.push(["listen", arg]); });
  return <Sheet id="explain" title="Explained"><p>Because.</p></Sheet>;
}

/** The guide on the page (../modes): it is wherever the page was last sent, and says that this is what is being read. */
function Guide() {
  const { attention } = useReader(), at = useRef(0);
  useKitEvent("jump", (offset) => { at.current = offset; });
  useEffect(() => attention?.follow(() => at.current), [attention]);
  return null;
}

let s: Shown | null = null;
async function open(id: "sentence" | "speed", at?: string, o: ShowOptions & { alone?: boolean; guide?: boolean } = {}): Promise<Shown> {
  s = await showPart(<>{!o.alone && <Others />}{o.guide && <Guide />}<FullScreen /></>, { html: HTML, ...o });
  await s.run(id, at === undefined ? {} : { offset: s.api.text().indexOf(at) });
  return s;
}
afterEach(async () => { await s?.close(); s = null; asked.length = 0; vi.restoreAllMocks(); vi.useRealTimers(); });
/** A clock that can be put forward. */
const quickClock = () => vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "performance"] });
const later = (ms: number) => s!.act(() => vi.advanceTimersByTime(ms));

const words = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const now = () => words(document.querySelector(".fw-room")), before = () => words(document.querySelector(".fw-before")), hint = () => words(document.querySelector(".fw-hint"));
const key = (k: string, more: KeyboardEventInit = {}) => s!.act(() => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more })));
const keys = async (k: string, times: number) => { for (let i = 0; i < times; i++) await key(k); };
/** A press of a finger that begins at x and ends at `to` (in a window 300 wide), with the click that follows when it didn't move. */
const touch = (x: number, to = x) => s!.act(() => {
  const el = document.querySelector<HTMLElement>(".fw-stage")!, send = (type: string, clientX: number) => el.dispatchEvent(new MouseEvent(type, { clientX, clientY: 300, bubbles: true, cancelable: true }));
  el.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 600, right: 300, bottom: 600, x: 0, y: 0, toJSON() {} });
  send("pointerdown", x); send("pointerup", to);
  if (x === to) send("click", to);
});

describe("one sentence at a time", () => {
  it("shows the sentence it was asked for, large, with the one before it faint", async () => {
    await open("sentence", "the second");
    expect(document.querySelector("[role=dialog]")?.getAttribute("aria-label")).toBe("One sentence at a time");
    expect([now(), before()]).toEqual(["Two is the second here.", "One is the first."]);
    expect(document.querySelector(".fw-room em")?.textContent).toBe("the second");
    expect(document.querySelector(".fw-before")?.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector<HTMLElement>(".fw-stage")!.style.getPropertyValue("--fw-size")).toBe(`${19 * 1.6}px`);
    expect(document.activeElement).toBe(document.querySelector(".fw-room"));
  });
  it("starts at the words selected, else where the page is, and at the same sentence when it is opened again", async () => {
    await open("sentence");
    expect(now()).toBe("One is the first.");
    await key("Escape");
    selectWords(s!.page, "comes after");
    await s!.run("sentence");
    expect(now()).toBe("Four comes after it.");
    expect(window.getSelection()!.isCollapsed).toBe(true);
    await key("j");
    await key("o"); // its own key closes it
    expect([document.querySelector(".fw"), s!.r.sheet]).toEqual([null, null]);
    await s!.run("sentence");
    expect(now()).toBe("The hill at noon.");
  });
  it("starts at the beginning of an item that was opened just now, and later at what is being read", async () => {
    const tall = vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(9000);
    await open("sentence");
    expect(now()).toBe("One is the first.");
    await key("Escape");
    // Half a minute on the first screen: by now the eyes are further down.
    vi.spyOn(s!.r.attention!, "read", "get").mockReturnValue({ ms: 30_000, words: 60 });
    vi.spyOn(s!.api, "textAt").mockReturnValue(s!.api.text().indexOf("comes after"));
    Object.defineProperty(window, "scrollY", { value: 5, configurable: true }); // not where it was closed
    await s!.run("sentence");
    expect(now()).toBe("Four comes after it.");
    await key("Escape");
    // All of it on one screen: the start, however long ago it was opened.
    tall.mockReturnValue(500);
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    await s!.run("sentence");
    expect(now()).toBe("One is the first.");
  });
  it.each([[" ", " ", true], ["ArrowRight", "ArrowLeft", false], ["ArrowDown", "ArrowUp", false], ["PageDown", "PageUp", false], ["j", "k", false]])("goes on with %j and back with %j", async (on, back, shiftKey) => {
    await open("sentence", "One");
    await key(on);
    expect(now()).toBe("Two is the second here.");
    await key(on);
    expect(now()).toBe("Three.");
    await key(back, { shiftKey });
    expect(now()).toBe("Two is the second here.");
  });
  it("goes on with a tap on the right, back with one on the left, and with swipes", async () => {
    await open("sentence", "One");
    expect([hint(), s!.button("Back")!.getAttribute("aria-disabled")]).toEqual(["Press Space to go on, ← to go back.", "true"]);
    await s!.press("Back");
    expect(now()).toBe("One is the first.");
    await touch(280);
    expect([now(), hint(), s!.button("Back")!.getAttribute("aria-disabled")]).toEqual(["Two is the second here.", null, "false"]);
    await touch(20);
    expect(now()).toBe("One is the first.");
    await touch(200, 60);
    expect(now()).toBe("Two is the second here.");
    await touch(60, 200);
    expect(now()).toBe("One is the first.");
    await touch(10, 200); // from the edge: the phone's own way back
    expect(now()).toBe("One is the first.");
    await s!.press("Next");
    await s!.press("Next");
    await s!.press("Back");
    expect(now()).toBe("Two is the second here.");
  });
  it("gives everything its turn: a heading by itself, a picture with its caption, a list item with its bullet", async () => {
    await open("sentence", "Three");
    const seen: (string | null)[] = [];
    for (let i = 0; i < 6; i++) { seen.push(now()); if (i < 5) await key(" "); }
    expect(seen).toEqual(["Three.", "A part", "Four comes after it.", "The hill at noon.", "•Shoes.", "Last of all."]);
    await keys("ArrowLeft", 2);
    expect(document.querySelector<HTMLImageElement>(".fw-room img")!.alt).toBe("A hill");
    expect(s!.button("Highlight this sentence")).toBeNull();
    await keys("ArrowLeft", 2);
    expect(document.querySelector(".fw-room [role=heading]")?.textContent).toBe("A part");
    expect(before()).toBe("");
  });
  it("ends calmly, and goes back from there", async () => {
    await open("sentence", "Last");
    await key(" ");
    expect(now()).toMatch(/^That’s the end\./);
    expect(document.querySelector(".fw-foot")).toBeNull();
    await s!.press("Check what you remember");
    await s!.press("Mark as finished");
    expect(asked.map(([id]) => id)).toEqual(["check", "done"]);
    await key("ArrowLeft");
    expect(now()).toBe("Last of all.");
    await keys(" ", 3);
    await s!.press("Back to the page");
    expect(s!.r.sheet).toBeNull();
  });
  it("goes to the start of a part and to the next one", async () => {
    await open("sentence", "Four");
    await key("K", { shiftKey: true });
    expect(now()).toBe("A part");
    await key("K", { shiftKey: true });
    expect(now()).toBe("One is the first.");
    await key("J", { shiftKey: true });
    expect(now()).toBe("A part");
  });

  it("highlights with one tap, offers the other colours with the next, and takes both back", async () => {
    await open("sentence", "Two");
    await s!.press("Highlight this sentence");
    expect(s!.r.list.map((h) => [h.text, h.color])).toEqual([["Two is the second here.", "yellow"]]);
    expect(document.querySelector(".fw-room mark")).not.toBeNull();
    expect(document.querySelector(".fw-colours")).toBeNull();
    await s!.press("Highlighted: Important");
    expect([...document.querySelectorAll(".fw-colours button")].map(words)).toEqual(["Important", "New knowledge", "Confusing", "Actionable", "Interesting idea", "New vocabulary", "Take it off"]);
    expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true");
    await key("ArrowRight"); // from colour to colour, not to the next sentence
    expect([words(document.activeElement), now()]).toEqual(["New knowledge", "Two is the second here."]);
    await s!.press("New knowledge");
    expect(s!.r.list.map((h) => h.color)).toEqual(["blue"]);
    await s!.press("Undo");
    expect(s!.r.list.map((h) => h.color)).toEqual(["yellow"]);
    await s!.press("Next");
    expect(s!.button("Undo")).toBeNull();
  });
  it("takes a highlight off, with a way back to the same one", async () => {
    await open("sentence", "Two");
    await key("2"); // the second colour at once
    const [mine] = s!.r.list;
    expect([mine.color, mine.text]).toEqual(["blue", "Two is the second here."]);
    await key("m"); await s!.press("Take it off");
    expect(s!.r.list).toEqual([]);
    const { msg, action } = s!.toasts[s!.toasts.length - 1];
    expect([msg, action?.label]).toEqual(["Highlight removed", "Undo"]);
    await s!.act(() => action!.run());
    expect(s!.r.list.map((h) => [h.id, h.color])).toEqual([[mine.id, "blue"]]);
  });
  it("closes the colours with Esc or a tap beside them, and only those", async () => {
    await open("sentence", "Two");
    await key("m"); await key("m");
    expect(document.querySelector(".fw-colours")).not.toBeNull();
    await key("Escape");
    expect([document.querySelector(".fw-colours"), now()]).toEqual([null, "Two is the second here."]);
    await key("m");
    await touch(280);
    expect([document.querySelector(".fw-colours"), now()]).toEqual([null, "Two is the second here."]);
    await key("Escape");
    expect(document.querySelector(".fw")).toBeNull();
  });
  it("doesn’t read a sentence out again because it was highlighted, but does read the next one", async () => {
    await open("sentence", "One");
    const live = () => document.querySelector(".fw-room")!.getAttribute("aria-live");
    expect(live()).toBe("polite");
    await key("m");
    expect(live()).toBe("off");
    await key("j");
    expect(live()).toBe("polite");
  });
  it("asks for the sentence to be explained over the window, and is still there after that", async () => {
    await open("sentence", "Two");
    await s!.press("Explain");
    const start = s!.api.text().indexOf("Two");
    expect(asked).toEqual([["explain", { offset: start, end: start + "Two is the second here.".length }]]);
    expect(document.querySelectorAll("[role=dialog]").length).toBe(2);
    await key("Escape");
    expect([s!.r.sheet, now()]).toEqual(["sentence", "Two is the second here."]);
    expect(document.querySelector(".fw")!.contains(document.activeElement)).toBe(true);
  });
  it("doesn’t leave a button that does nothing when no part can help", async () => {
    await open("sentence", "Two", { alone: true });
    expect([s!.button("Explain"), s!.button("Reading help"), s!.button("Highlight") === null]).toEqual([null, null, false]);
    await keys("PageDown", 9);
    expect([s!.button("Check what you remember"), s!.button("Back to the page") === null]).toEqual([null, false]);
  });

  it("moves by itself at the person’s speed, waits for a sheet, and stops when the tab is put away", async () => {
    await open("sentence", "Shoes", { settings: { modes: { ...SETTINGS.modes, wpm: 900 } } });
    await s!.press("Move by itself");
    expect(words(document.querySelector(".fw-tempo"))).toBe("−900 words a minute+");
    await s!.press("Slower");
    expect(s!.saved).toEqual([{ modes: { ...SETTINGS.modes, wpm: 850 } }]);
    await s!.act(() => new Promise((ok) => setTimeout(ok, 1100)));
    expect(now()).toBe("Last of all.");
    await s!.act(() => s!.r.setSheet("explain"));
    expect(s!.button("Move by itself")).not.toBeNull();
    await key("Escape");
    expect(s!.button("Move by itself")).toBeNull(); // it was on, so it is on again
    await s!.act(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    delete (document as unknown as Record<string, unknown>).hidden;
    expect(s!.button("Move by itself")).not.toBeNull();
  });

  it("tells the reader where it is, keeps the place when the tab is closed, and leads back to it with a flash", async () => {
    await open("sentence", "Two");
    const text = s!.api.text(), flash = vi.spyOn(s!.api, "flash"), at = text.indexOf("Three");
    await key("j");
    expect(s!.r.attention!.exact()).toBe(at);
    const save = vi.spyOn(s!.api, "savePosition");
    window.dispatchEvent(new Event("pagehide"));
    expect(save).toHaveBeenCalledTimes(1);
    await key("Escape");
    expect(flash.mock.calls.map(([h]) => [h.start, h.text])).toEqual([[at, "Three."]]);
    expect(s!.r.attention!.exact()).toBeNull();
  });
  it("takes a guide on the page along, so both go on from the same sentence", async () => {
    await open("sentence", "Two", { guide: true });
    await key("j");
    await key("Escape");
    expect(s!.r.attention!.exact()).toBe(s!.api.text().indexOf("Three"));
    await s!.run("sentence");
    expect(now()).toBe("Three.");
  });
  it("doesn’t pull the page back when another part takes someone elsewhere", async () => {
    await open("sentence", "Two");
    const scroll = vi.mocked(window.scrollTo), flash = vi.spyOn(s!.api, "flash"), last = () => { const at = s!.api.text().indexOf("Last"); s!.api.revealRange(at, at + 4); };
    // A place in a recap: the window is closed for it.
    await s!.act(() => { scroll.mockClear(); s!.r.setSheet(null); last(); });
    expect([document.querySelector(".fw"), scroll.mock.calls.length, flash.mock.calls.length]).toEqual([null, 1, 0]);
    // Closed by hand, and sent elsewhere before the page was quite settled.
    await s!.run("sentence", { offset: 0 });
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((fn) => frames.push(fn));
    await key("Escape");
    last();
    scroll.mockClear();
    frames.splice(0).forEach((fn) => fn(0));
    expect([scroll.mock.calls.length, flash.mock.calls.length]).toEqual([0, 0]);
  });
  it("goes the other way in a text that is read from right to left", async () => {
    await open("sentence", undefined, { html: "<p>القراءة عادة يومية. ابدأ بصفحة واحدة. ثم زد قليلا.</p>" });
    expect(hint()).toBe("Press Space to go on, → to go back.");
    await key("ArrowLeft");
    expect(now()).toBe("ابدأ بصفحة واحدة.");
    await touch(20);
    expect(now()).toBe("ثم زد قليلا.");
    await key("ArrowRight");
    expect(now()).toBe("ابدأ بصفحة واحدة.");
  });
  it("says so when there is nothing to read", async () => {
    await open("sentence", undefined, { html: "" });
    expect(words(document.querySelector(".fw-end"))).toMatch(/^There’s nothing to read here yet\./);
    await key(" ");
    await s!.press("Back to the page");
    await s!.run("speed");
    expect(words(document.querySelector(".fw-end"))).toMatch(/^There’s nothing to read here yet\./);
  });
});

describe("the sentence and the voice", () => {
  const withVoice = async (at: string, o: ShowOptions = {}) => {
    putVoicesIn();
    await open("sentence", at, o);
    await s!.press("Read to me");
    await s!.act(() => said().onstart?.());
  };
  const word = (i: number) => s!.act(() => said().onboundary?.({ name: "word", charIndex: i }));
  /** The voice has said it. It is quiet for a moment before the next paragraph. */
  const done = async () => { await s!.act(() => said().onend?.()); await later(1000); };
  beforeEach(() => { quickClock(); });
  afterEach(takeVoicesOut);
  const marked = () => { const h = (CSS as unknown as { highlights: Map<string, { ranges: Range[] }> }).highlights.get("full-now"); return h ? String(h.ranges[0]) : null; };

  it("goes along with the voice, with the word marked, and a step by hand takes the voice along", async () => {
    await withVoice("One");
    await word(0);
    expect([now(), marked()]).toEqual(["One is the first.", "One"]);
    await done();
    expect([now(), marked(), said().text]).toEqual(["Two is the second here.", null, "Two is the second here."]);
    await word(said().text.indexOf("second"));
    expect(marked()).toBe("second");
    await key("ArrowRight"); await key("ArrowRight");
    await later(1000);
    expect([now(), said().text]).toEqual(["A part", "A part"]);
    await s!.press("Pause");
    expect([s!.r.narr?.playing, now()]).toEqual([false, "A part"]);
  });
  it("goes along sentence by sentence with a voice that doesn’t say which word it is at", async () => {
    await withVoice("One");
    const seen = [now()];
    for (let n = 0; n < 4; n++) { await done(); seen.push(now()); }
    expect(seen).toEqual(["One is the first.", "Two is the second here.", "Three.", "A part", "Four comes after it."]);
  });
  it("reads from the place it is asked for, also when it is reading already", async () => {
    await withVoice("One");
    await s!.run("listen", { offset: s!.api.text().indexOf("Last") });
    await later(1000);
    expect([now(), said().text, asked]).toEqual(["Last of all.", "Last of all.", []]);
    await s!.run("listen");
    expect([s!.r.narr?.playing, now()]).toEqual([false, "Last of all."]);
  });
  it("keeps to the part someone went to in a text without full stops", async () => {
    await withVoice("so then", { html: `<p>${"so then we went over the hill and down to the river again ".repeat(40)}</p>` });
    await key("ArrowRight"); await key("ArrowRight");
    await later(1000);
    const here = now();
    await word(0);
    expect([now(), here!.startsWith(said().text.trim())]).toEqual([here, true]);
  });
  it("shows a picture while its caption is read", async () => {
    await withVoice("Four");
    await done();
    expect([now(), said().text, s!.r.narr?.playing]).toEqual(["The hill at noon.", "Picture: The hill at noon.", true]);
    expect(document.querySelector(".fw-room img")).not.toBeNull();
    await done();
    expect(now()).toBe("•Shoes.");
  });
  it("lets a table have its turn in silence, then reads on", async () => {
    await withVoice("Before", { html: "<p>Before.</p><table><tr><th>Day</th><td>Rain</td></tr></table><p>After it.</p>" });
    await done();
    expect(document.querySelector(".fw-room table")).not.toBeNull();
    expect([s!.r.narr?.playing, s!.button("Pause") !== null, said().text]).toEqual([false, true, "Before."]);
    await later(12_000);
    expect([now(), said().text, s!.r.narr?.playing]).toEqual(["After it.", "After it.", true]);
    // Nobody has to wait for it.
    await key("ArrowLeft");
    expect([document.querySelector(".fw-room table") !== null, s!.r.narr?.playing]).toEqual([true, false]);
    await key("ArrowRight");
    await later(1000);
    expect([now(), s!.r.narr?.playing]).toEqual(["After it.", true]);
  });
  it("ends with the last card, and closing the window stops the voice", async () => {
    await withVoice("Last");
    await done();
    expect(now()).toMatch(/^That’s the end\./);
    await key("ArrowLeft");
    await s!.press("Read to me");
    expect(s!.r.narr?.playing).toBe(true);
    await key("Escape");
    expect(s!.r.narr?.playing).toBe(false);
  });
});

describe("speed reading", () => {
  const moving = () => words(document.querySelector(".fw-word"));

  it("waits at the start of the sentence, with the words marked in it, until someone plays", async () => {
    await open("speed", "second");
    expect([moving(), now()]).toEqual(["Two", "Two is the second here."]);
    expect(document.querySelector(".fw-spot")!.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector(".fw-word span")!.textContent).toBe("w");
    expect(words(document.querySelector(".fw-heard"))).toMatch(/aren’t read out/);
    await key(" ");
    expect([s!.button("Pause") !== null, now()]).toEqual([true, ""]);
    await s!.act(() => new Promise((ok) => setTimeout(ok, 1500)));
    expect(moving()).not.toBe("Two");
    await touch(150);
    expect(now()).not.toBe("");
  });
  it("starts at the very words that are selected", async () => {
    await open("speed");
    await key("Escape");
    selectWords(s!.page, "second");
    await s!.run("speed");
    expect(moving()).toBe("second");
  });
  it("goes a sentence on or back, and to the end", async () => {
    await open("speed", "One");
    await key("ArrowRight");
    expect(moving()).toBe("Two");
    await s!.press("Next sentence");
    await s!.press("Next sentence");
    expect([moving(), words(document.querySelector(".fw-show [role=heading]"))]).toEqual([null, "A part"]);
    await s!.press("Back a sentence");
    expect(moving()).toBe("Three.");
    await keys("ArrowRight", 3);
    expect(document.querySelector<HTMLImageElement>(".fw-show img")!.alt).toBe("A hill");
    await keys("ArrowRight", 3);
    expect(now()).toMatch(/^That’s the end\./);
    await key("ArrowLeft");
    expect(moving()).toBe("Last");
  });
  it("changes the speed and the number of words with keys and buttons, and says what is true about very fast", async () => {
    await open("speed", "One", { settings: { modes: { ...SETTINGS.modes, wpm: 390, chunk: 1 } } });
    await key("ArrowUp");
    expect([s!.r.settings.modes.speedWpm, hint()]).toEqual([400, ""]);
    await s!.press("Faster");
    expect([s!.r.settings.modes.speedWpm, hint()]).toEqual([425, "Most people take in less above 400 words a minute."]);
    // The page's own speed is left alone.
    expect(s!.r.settings.modes.wpm).toBe(390);
    await key("-");
    expect(hint()).toBe("");
    await key("3");
    expect([s!.r.settings.modes.chunk, moving()]).toEqual([3, "One is the"]);
    await s!.press("2 words");
    expect(moving()).toBe("One is");
    expect(s!.saved.every((p) => Object.keys(p).join() === "modes")).toBe(true);
  });
  it("waits while something lies over it, stops when it is closed, and flashes the very words on the page", async () => {
    await open("speed", "Two");
    await key(" ");
    await s!.act(() => s!.r.setSheet("explain"));
    expect([s!.button("Play") !== null, moving()]).toEqual([true, "Two"]);
    await key("Escape");
    expect(s!.button("Pause")).not.toBeNull(); // the words go on: they were moving
    await key(" ");
    const text = s!.api.text(), flash = vi.spyOn(s!.api, "flash");
    await key("3");
    await key("Escape");
    const h = (CSS as unknown as { highlights: Map<string, { ranges: Range[] }> }).highlights.get("full-now");
    expect([flash.mock.calls[0][0].start, String(h?.ranges[0])]).toEqual([text.indexOf("Two"), "Two is the"]);
  });
  it("says how fast it really was when it is paused, at any speed", async () => {
    quickClock();
    const note = "Most people take in less above 400 words a minute.";
    await open("speed", "It", { html: `<p>${"It rained all day. Nobody minded, and nobody went home. ".repeat(20)}</p>`, settings: { modes: { ...SETTINGS.modes, wpm: 425, chunk: 1 } } });
    await key(" ");
    await later(15_000);
    expect(hint()).toBe(note);
    await key(" ");
    expect(hint()).toMatch(/^It was really (39|4[0-2])\d a minute, with the pauses\.$/);
    await key("ArrowUp");
    expect(hint()).toBe(note);
  });
  it("leaves the page behind it alone while the words move, and takes it along when they stop", async () => {
    quickClock();
    await open("speed", "Two");
    const scroll = vi.mocked(window.scrollTo), moves = async (ms: number) => { scroll.mockClear(); await later(ms); return scroll.mock.calls.length; };
    await later(1000);
    await key(" ");
    expect(await moves(3000)).toBe(0);
    await key(" ");
    expect(await moves(1000)).toBe(1);
  });
  it("makes way for a voice, which reads the page from the same words", async () => {
    await open("speed", "Two");
    await key("l");
    const two = s!.api.text().indexOf("Two");
    expect([document.querySelector(".fw"), asked]).toEqual([null, [["listen", { offset: two }]]]);
  });
  it("opens at the sentence the other window was closed at", async () => {
    await open("sentence", "Four");
    await key("Escape");
    await s!.run("speed");
    expect(moving()).toBe("Four");
    expect(s!.r.doc.id).toBe(DOC.id);
  });
});
