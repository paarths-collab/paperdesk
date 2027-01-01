// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NarrationState, Narrator } from "./kit";
import { changeVoices, forget, now, putVoicesIn, said, takeVoicesOut, voice, VOICES } from "./listen/test-voice";
import { makeNarrator, voicesFor, type NarratorHost } from "./narrator";

let root: HTMLElement, here = 0, states: NarrationState[] = [], words: (string | null)[] = [], toasts: string[] = [], onWord: (() => void) | null = null;
const text = () => root.textContent || "", at = (part: string) => text().indexOf(part);
function host(): NarratorHost {
  const offsetOf = (node: Node, offset: number) => { const r = document.createRange(); r.setStart(root, 0); r.setEnd(node, offset); return r.toString().length; };
  return {
    root, win: window as Window & typeof globalThis, hasHighlights: false, offsetOf, rangeAt: () => null, here: () => here, toast: (m) => toasts.push(m),
    text, words: () => text().split(/\s+/).length,
    later: (fn, ms) => setTimeout(fn, ms), cancel: (t) => clearTimeout(t as number),
    onState: (s) => states.push(s), onWord: (p) => { words.push(p && text().slice(p[0], p[1])); if (p) onWord?.(); },
  };
}
const made: Narrator[] = [];
const make = () => { const n = makeNarrator(host()); made.push(n); return n; };
/** The voice says all of it, and the quiet after it is over. */
const finish = (u = now()) => { u.onstart?.(); vi.advanceTimersByTime(100); u.onend?.(); vi.advanceTimersByTime(1500); };
const page = (html: string, lang = "en") => { document.body.innerHTML = `<article lang="${lang}">${html}</article>`; root = document.querySelector("article")!; };
/** Everything that is said from the start to the end. */
function all(n: Narrator): string[] {
  n.play();
  for (let k = 0; k < 200 && n.state().playing; k++) finish();
  return said.map((u) => u.text);
}
const hide = (hidden: boolean) => {
  Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  states = []; words = []; toasts = []; here = 0; onWord = null;
  putVoicesIn();
  page(`<h2>Morning</h2><p>First one here. ${"A sentence that goes on for a good while so that the piece is full. ".repeat(3)}Last one here.</p><p>Second paragraph.</p>`);
});
afterEach(() => {
  made.splice(0).forEach((n) => n.destroy());
  hide(false);
  vi.useRealTimers();
  takeVoicesOut();
});

describe("reading aloud", () => {
  it("starts from the line being read, not from the top", () => {
    here = at("Second paragraph");
    const n = make();
    n.play();
    expect(now().text).toBe("Second paragraph.");
    expect(n.state()).toMatchObject({ playing: true, active: true, index: 2, mode: "speech", silent: "" });
  });

  it("says one sentence after the other, says which word it is at, and stops at the end", () => {
    const n = make();
    n.play();
    expect(now().text).toBe("Morning");
    finish();
    expect(now().text).toBe("First one here.");
    now().onboundary?.({ name: "word", charIndex: 6 });
    expect(words[words.length - 1]).toBe("one");
    expect(n.at()).toEqual([13, 16]);
    expect(n.state().sentence).toEqual([7, 22]);
    finish(); finish(); finish(); finish();
    expect(now().text).toBe("Last one here.");
    finish(); finish();
    expect(n.state()).toMatchObject({ playing: false, active: false, ended: "text", sentence: null });
    expect(n.at()).toBeNull();
    // What to say about it is up to the reader (listen/Listening.tsx).
    expect(toasts).toEqual([]);
  });

  it("pauses and carries on from the same sentence; goes a sentence or a paragraph on and back", () => {
    const n = make();
    n.playAt(at("Last one") + 6);
    expect(now().text).toBe("Last one here.");
    n.pause();
    expect(n.state()).toMatchObject({ playing: false, active: true });
    n.play();
    expect(now().text).toBe("Last one here.");
    n.skip(-1);
    expect(now().text).toMatch(/^A sentence that goes on/);
    n.prev();
    expect(now().text).toBe("First one here.");
    n.skip(-1);
    expect(now().text).toBe("Morning");
    n.next(); n.next();
    expect(now().text).toBe("Second paragraph.");
    n.skip(1);
    expect(now().text).toBe("Second paragraph.");
  });

  it("goes back to the start of a sentence that is well under way, and only then to the one before", () => {
    const n = make();
    n.playAt(at("First one"));
    now().onstart?.();
    vi.advanceTimersByTime(3000);
    n.skip(-1);
    expect(now().text).toBe("First one here.");
    n.skip(-1);
    expect(now().text).toBe("Morning");
  });

  it("steps while paused without a sound, and goes on from there", () => {
    const n = make();
    n.playAt(at("Last one"));
    n.pause();
    const before = said.length;
    n.skip(1);
    expect(said).toHaveLength(before);
    expect(n.state()).toMatchObject({ playing: false, active: true, sentence: [at("Second"), text().length] });
    // Whatever goes along with the words (a guide on the page) hears of it.
    expect(words[words.length - 1]).toBe("Second");
    n.play();
    expect(now().text).toBe("Second paragraph.");
  });

  it("leaves a breath before a heading and a paragraph, none in a tab nobody looks at", () => {
    page("<p>One.</p><h2>Two</h2><p>Three.</p>");
    const n = make();
    n.play();
    vi.advanceTimersByTime(100);
    now().onend?.();
    expect(now().text).toBe("One.");
    vi.advanceTimersByTime(1000);
    expect(now().text).toBe("Two");
    hide(true);
    now().onstart?.(); now().onend?.();
    expect(now().text).toBe("Three.");
  });

  it("says a long sentence in parts and marks it as one", () => {
    const long = `When the evening came, ${"and the lamps were lit along the river, ".repeat(8)}they went home.`;
    page(`<p>${long}</p>`);
    const n = make();
    n.play();
    expect(now().text.length).toBeLessThanOrEqual(180);
    expect(n.state().sentence).toEqual([0, long.length]);
    finish();
    expect(said).toHaveLength(2);
    expect(n.state().sentence).toEqual([0, long.length]);
    n.setRate(0.5);
    vi.advanceTimersByTime(300);
    expect(now().text.length).toBeLessThanOrEqual(120);
  });

  it("leaves out footnotes and addresses, and still marks the right words", () => {
    page(`<p>Attention wanders<sup><a href="#n1">1</a></sup> every day [2, 3]. See https://www.example.com/a/long/path?x=1 for more.</p>
      <h2>Notes</h2><ol><li id="n1">Ann Writer, 2004. <a href="#r1">↩</a></li></ol>`);
    const n = make();
    expect(all(n)).toEqual(["Attention wanders every day.", "See example.com for more."]);
    forget();
    n.playAt(0);
    now().onboundary?.({ name: "word", charIndex: now().text.indexOf("every") });
    expect(words[words.length - 1]).toBe("every");
    finish();
    now().onboundary?.({ name: "word", charIndex: 4 });
    expect(words[words.length - 1]).toBe("https://www.example.com/a/long/path?x=1");
    now().onboundary?.({ name: "word", charIndex: now().text.indexOf("more") });
    expect(words[words.length - 1]).toBe("more.");
    // Someone who starts in the notes wants to hear them.
    n.playAt(at("Ann Writer"));
    expect(now().text).toBe("1. Ann Writer, 2004.");
  });

  it("passes over what is folded away on the page, until it is opened", () => {
    const more = (inner: string) => `<details><summary>More about it</summary>${inner}</details>`;
    page(`<p>One.</p>${more(`<p>Hidden.</p>${more("<p>Deeper.</p>")}`)}<p>Two.</p>`);
    expect(all(make())).toEqual(["One.", "More about it", "Two."]);
    said.length = 0;
    root.querySelector("details")!.open = true;
    expect(all(make())).toEqual(["One.", "More about it", "Hidden.", "More about it", "Two."]);
  });

  it("reads just a passage when it is given one, and then stops", () => {
    const n = make();
    n.playAt(at("First one"), at("First one") + 20);
    expect(n.state().minutesLeft).toBe(1);
    finish();
    expect(now().text).toMatch(/^A sentence/);
    finish();
    expect(n.state()).toMatchObject({ playing: false, active: false, ended: "passage" });
    // Back a sentence stays inside it; a step past its end goes on with the text.
    n.playAt(at("First one"), at("First one") + 5);
    n.skip(1);
    finish();
    expect(n.state().playing).toBe(true);
  });

  it("goes a paragraph with the guide's or a player's buttons only while something was started", () => {
    const n = make();
    n.skip(1); n.next(); n.prev();
    expect(said).toHaveLength(0);
    expect(n.state().active).toBe(false);
  });

  it("is quiet the moment another part of the reader pauses it, even while a word is being told", () => {
    const n = make();
    n.playAt(at("First one"));
    onWord = () => n.pause();
    now().onboundary?.({ name: "word", charIndex: 0 });
    expect(n.state().playing).toBe(false);
    const before = said.length;
    now().onend?.();
    vi.advanceTimersByTime(20_000);
    expect(said).toHaveLength(before);
    onWord = null;
    n.play();
    expect(n.at()![0]).toBe(at("First one"));
  });
});

describe("the voice", () => {
  it("offers the voices for the text's language, the clearer ones on this device first", () => {
    expect(voicesFor(VOICES, "en", "en-GB").map((v) => v.name)).toEqual(["Daniel Enhanced", "Samantha", "Bells", "Google UK English"]);
    root.lang = "hi";
    const n = make();
    expect(n.voices().map((v) => v.name)).toEqual(["Lekha"]);
    root.lang = "en";
    n.setVoice("Samantha");
    n.play();
    expect(now().voice?.name).toBe("Samantha");
  });

  it("never reads a text with a voice for another language: it marks the words instead, and says why", () => {
    page("<p>L’attention est une lampe.</p>", "fr");
    const n = make();
    n.setVoice("Samantha");
    expect(n.state()).toMatchObject({ mode: "sim", silent: "language" });
    n.play();
    vi.advanceTimersByTime(400);
    expect(said).toHaveLength(0);
    expect(words).toContain("L’attention");
    // Unless it was picked for this very text: its language can be wrong.
    n.stop();
    n.setVoice("Samantha", true);
    n.play();
    expect(now().voice?.name).toBe("Samantha");
  });

  it("believes what the text says about its language, then its words, then the app around it", () => {
    document.documentElement.lang = "en-GB";
    const german = "<p>Der Tag ist <em>nicht</em> lang, und die Nacht ist kurz.</p>";
    page(german, "de-AT");
    expect(make().lang()).toBe("de-AT");
    page(german, "");
    expect(make().lang()).toBe("de");
    page("<p>There is a small sound a pencil makes.</p>", "");
    expect(make().lang()).toBe("en-GB");
    document.documentElement.lang = "";
    // The words are read by a voice for them, or by none.
    page(german, "");
    changeVoices([voice("Samantha", "en-US"), voice("Anna", "de-DE")]);
    make().play();
    expect(now().voice?.name).toBe("Anna");
  });

  it("reads each paragraph with a voice for its own letters", () => {
    page("<p>One line in English.</p><p>ध्यान एक दीपक की तरह है।</p>");
    const n = make();
    n.play();
    expect(now().voice?.name).toBe("Daniel Enhanced");
    finish();
    expect(now()).toMatchObject({ voice: { name: "Lekha" }, lang: "hi-IN" });
  });

  it("doesn't use a voice that sends the text away unless it was picked", () => {
    changeVoices([voice("Google UK English", "en-GB", { localService: false })]);
    const n = make();
    expect(n.state().silent).toBe("online");
    n.setVoice("Google UK English");
    expect(n.state().silent).toBe("");
    n.play();
    expect(now().voice?.name).toBe("Google UK English");
    // It can't be reached: the words are marked instead.
    now().onerror?.({ error: "network" });
    vi.advanceTimersByTime(300);
    expect(n.state()).toMatchObject({ playing: true, mode: "sim" });
  });

  it("falls back quietly when the saved voice isn't here", () => {
    const n = make();
    n.setVoice("A voice from another computer");
    n.play();
    expect(now().voice?.name).toBe("Daniel Enhanced");
    expect(toasts).toEqual([]);
  });

  it("changes speed and voice from the word it is at", () => {
    const n = make();
    n.playAt(at("First one"));
    now().onboundary?.({ name: "word", charIndex: 6 });
    n.setRate(1.5); n.setRate(1.75);
    expect(n.state().rate).toBe(1.75);
    vi.advanceTimersByTime(300);
    expect(said.filter((u) => u.text.includes("one here."))).toHaveLength(2);
    expect(now()).toMatchObject({ text: "one here.", rate: 1.75 });
    now().onboundary?.({ name: "word", charIndex: 4 });
    expect(words[words.length - 1]).toBe("here.");
    n.setVoice("Samantha");
    vi.advanceTimersByTime(300);
    expect(now()).toMatchObject({ text: "here.", voice: { name: "Samantha" } });
  });

  it("lets you try a voice on the sentence it would start with", () => {
    here = at("Second");
    const n = make();
    n.setVoice("Samantha"); n.setRate(1.25);
    n.sample();
    expect(now()).toMatchObject({ text: "Second paragraph.", rate: 1.25, voice: { name: "Samantha" } });
    expect(n.state()).toMatchObject({ playing: false, active: false });
  });
});

describe("without a voice", () => {
  it("reads silently word by word when no voice starts", () => {
    const n = make();
    n.play();
    vi.advanceTimersByTime(2600);
    expect(n.state()).toMatchObject({ mode: "sim", silent: "voice" });
    expect(words).toContain("Morning");
  });

  it("does so at once in a browser that can't speak at all, sentence by sentence, at the chosen speed", () => {
    takeVoicesOut();
    const n = make();
    n.playAt(at("First one"));
    vi.advanceTimersByTime(700);
    expect(words.filter(Boolean)).toEqual(["First", "one", "here."]);
    vi.advanceTimersByTime(1200);
    expect(n.state().sentence![0]).toBe(at("A sentence"));
    n.setRate(2);
    const before = words.length;
    vi.advanceTimersByTime(1500);
    expect(words.length - before).toBeGreaterThanOrEqual(7);
  });

  it("waits while nobody is looking", () => {
    takeVoicesOut();
    const n = make();
    n.play();
    hide(true);
    const place = n.at();
    vi.advanceTimersByTime(60_000);
    expect(n.at()).toEqual(place);
    hide(false);
    vi.advanceTimersByTime(3000);
    expect(n.at()![0]).toBeGreaterThan(place![0]);
  });

  it("gives a voice that didn't start one more chance the next time Listen is pressed", () => {
    const n = make();
    n.play();
    vi.advanceTimersByTime(2600);
    n.pause();
    n.play();
    expect(n.state().mode).toBe("speech");
    finish();
    expect(n.state().mode).toBe("speech");
  });
});

describe("trouble", () => {
  it("says so when the browser wants a tap first, instead of reading silently", () => {
    const n = make();
    n.play();
    now().onerror?.({ error: "not-allowed" });
    expect(toasts[0]).toMatch(/Press Listen/);
    expect(n.state()).toMatchObject({ playing: false, mode: "speech" });
  });

  it("goes on by itself from the last word when the voice falls silent", () => {
    const n = make();
    n.playAt(at("Last one"));
    now().onstart?.();
    now().onboundary?.({ name: "word", charIndex: 0 });
    now().onboundary?.({ name: "word", charIndex: 5 });
    vi.advanceTimersByTime(8000);
    expect(now().text).toBe("one here.");
    expect(toasts).toEqual([]);
    finish();
    expect(now().text).toBe("Second paragraph.");
  });

  it("skips what a voice stumbles over, and gives up with a word about it when nothing helps", () => {
    const n = make();
    n.play();
    finish();
    for (let k = 0; k < 40 && n.state().playing; k++) { now().onstart?.(); vi.advanceTimersByTime(12_000); }
    expect(said.map((u) => u.text)).toContain(said.find((u) => u.text.startsWith("A sentence"))?.text);
    expect(n.state()).toMatchObject({ playing: false, active: true });
    expect(toasts).toEqual(["The voice stopped. Press Listen to go on from here."]);
  });

  it("looks after a voice that stopped in the background when you come back, but not hours later", () => {
    const n = make();
    n.playAt(at("First one"));
    now().onstart?.();
    const before = said.length, clock = Date.now();
    hide(true);
    vi.setSystemTime(clock + 30_000);
    hide(false);
    vi.advanceTimersByTime(100);
    expect(said.length).toBe(before + 1);
    now().onstart?.();
    hide(true);
    vi.setSystemTime(clock + 3_600_000);
    hide(false);
    expect(n.state()).toMatchObject({ playing: false, active: true });
  });

  it("gives way when something else on the page speaks", () => {
    const n = make();
    n.play();
    now().onstart?.();
    (window.speechSynthesis as { speaking: boolean }).speaking = true;
    now().onerror?.({ error: "interrupted" });
    expect(n.state()).toMatchObject({ playing: false, active: true });
  });
});

describe("stopping by itself", () => {
  it("stops after some minutes, at the end of a sentence, and goes on from the next one", () => {
    const n = make();
    n.stopAfter({ minutes: 1 });
    expect(n.state().stopsIn).toBe(1);
    n.playAt(at("First one"));
    now().onstart?.();
    vi.setSystemTime(Date.now() + 61_000);
    expect(n.state().playing).toBe(true);
    now().onend?.();
    expect(n.state()).toMatchObject({ playing: false, active: true, ended: "limit", stopsIn: null, sentence: [at("A sentence"), at("A sentence") + 67] });
    n.play();
    expect(now().text).toMatch(/^A sentence/);
  });

  it("counts only the minutes it reads", () => {
    const n = make();
    n.stopAfter({ minutes: 5 });
    n.play();
    now().onstart?.();
    vi.setSystemTime(Date.now() + 125_000);
    n.pause();
    vi.setSystemTime(Date.now() + 3_600_000);
    expect(n.state().stopsIn).toBe(3);
    n.stopAfter(null);
    expect(n.state().stopsIn).toBeNull();
  });

  it("stops at the end of a section", () => {
    const n = make();
    n.stopAfter({ offset: at("Second") });
    n.playAt(at("Last one"));
    expect(n.state().stopsIn).toBe("section");
    finish();
    expect(n.state()).toMatchObject({ playing: false, active: true, ended: "limit" });
    // Someone who goes past it by hand has changed their mind.
    n.stopAfter({ offset: at("Second") });
    n.playAt(at("Second"));
    expect(n.state().stopsIn).toBeNull();
  });
});

describe("a voice that comes over the internet and can’t be reached", () => {
  const ONLINE = "Google UK English";
  const offline = (yes: boolean) => vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(!yes);
  afterEach(() => vi.restoreAllMocks());
  const picked = () => { const n = make(); n.setVoice(ONLINE, true); n.play(); return n; };

  it.each(["synthesis-failed", "network", "voice-unavailable", "audio-busy"])("gives way to one of the device at once (%s)", (error) => {
    const n = picked();
    expect(now().voice?.name).toBe(ONLINE);
    now().onerror?.({ error });
    vi.advanceTimersByTime(100);
    expect([said.length, now().voice?.localService, n.state().playing, n.state().silent]).toEqual([2, true, true, ""]);
  });

  it("gives way when it says nothing at all, also when voices have worked here before", () => {
    const n = make();
    n.play();
    finish();
    n.pause();
    n.setVoice(ONLINE, true);
    n.play();
    expect(now().voice?.name).toBe(ONLINE);
    vi.advanceTimersByTime(8000);
    expect([now().voice?.localService, n.state().silent, toasts]).toEqual([true, "", []]);
  });

  it("gives way when it falls silent without a connection", () => {
    const n = picked();
    finish();
    offline(true);
    vi.advanceTimersByTime(8000);
    expect([now().voice?.localService, n.state().playing, toasts]).toEqual([true, true, []]);
  });

  it("gets another try when the connection is back", () => {
    const n = picked();
    now().onerror?.({ error: "network" });
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new Event("online"));
    finish();
    expect([now().voice?.name, n.state().playing]).toEqual([ONLINE, true]);
  });

  it("says the browser can’t read aloud only when a voice of the device failed too, and a voice picked by hand is tried", () => {
    const n = picked();
    now().onerror?.({ error: "synthesis-failed" });
    vi.advanceTimersByTime(100);
    expect(n.state().silent).toBe("");
    now().onerror?.({ error: "synthesis-failed" });
    vi.advanceTimersByTime(100);
    expect(n.state().silent).toBe("voice");
    const before = said.length;
    n.setVoice("Samantha", true);
    vi.advanceTimersByTime(1000);
    expect([said.length > before, now().voice?.name, n.state().silent]).toEqual([true, "Samantha", ""]);
  });
});

describe("a passage that was asked for", () => {
  it("is not the whole text, even when the two end together", () => {
    const n = make();
    n.playAt(at("Second paragraph"), text().length);
    finish();
    expect(n.state()).toMatchObject({ playing: false, active: false, ended: "passage" });
  });
});

describe("a voice from elsewhere", () => {
  it("is slowed over hard passages too", () => {
    page("<p>One sentence that is hard going.</p>");
    const paid = { prime: vi.fn(), say: vi.fn(), stop: vi.fn(), rate: vi.fn() };
    const n = makeNarrator({ ...host(), slow: () => 2 });
    made.push(n);
    n.setPaid(paid);
    n.play();
    expect(paid.say.mock.calls[0][1]).toBe(0.5);
    n.setRate(1.5);
    expect(paid.rate).toHaveBeenLastCalledWith(0.75);
  });
});
