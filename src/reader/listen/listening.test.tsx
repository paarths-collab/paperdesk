// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../../lib/types";
import { useCommand } from "../reader";
import { SETTINGS, selectWords, showPart, typeInto, type ShowOptions, type Shown } from "../test-reader";
import { Listening } from "./Listening";
import { PhonePlayer, StripPlayer } from "./Player";
import { changeVoices, now, putVoicesIn, said, takeVoicesOut, voice } from "./test-voice";

let s: Shown, done: string[] = [];
/** What the views do themselves. */
function View() {
  useCommand("done", () => { done.push("done"); });
  useCommand("check", () => { done.push("check"); });
  useCommand("next", () => { done.push("next"); });
  useCommand("faster", () => false);
  return null;
}
const show = async (o: ShowOptions = {}) => {
  s = await showPart(<><View /><Listening />{o.look === "studio" ? <StripPlayer /> : <PhonePlayer />}</>, o);
  // The reader tells the engine about the saved voice; here the test does.
  const v = { ...SETTINGS, ...o.settings }.voice;
  s.api.narrator.setVoice(v.name); s.api.narrator.setRate(v.rate);
};
const wait = (ms: number) => s.act(() => vi.advanceTimersByTimeAsync(ms));
/** Presses Listen as often as wanted: two presses in a row count as one. */
const listen = async (arg?: Parameters<Shown["run"]>[1]) => { await wait(500); await s.run("listen", arg); };
/** The voice says it all, and the quiet after it is over. */
const finish = () => s.act(async () => { now().onstart?.(); await vi.advanceTimersByTimeAsync(100); now().onend?.(); await vi.advanceTimersByTimeAsync(800); });
const state = () => s.api.narrator.state(), at = (words: string) => s.api.text().indexOf(words);
const page = () => document.body.textContent || "", labels = () => [...document.querySelectorAll("[aria-label='Listening'] button")].map((b) => b.getAttribute("aria-label"));
const voices = (patch: Partial<Settings["voice"]>): Partial<Settings> => ({ voice: { ...SETTINGS.voice, ...patch } });

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); putVoicesIn(); done = []; });
afterEach(async () => { await s.close(); vi.useRealTimers(); takeVoicesOut(); });

describe("listen", () => {
  it("one button: it starts, pauses, and goes on from the same sentence", async () => {
    await show();
    await listen();
    expect(now().text).toBe("Everyone loses the thread now and then.");
    await finish();
    expect(now().text).toMatch(/^You reach the bottom/);
    await s.press("Pause");
    expect(state()).toMatchObject({ playing: false, active: true });
    await wait(500);
    await s.press("Go on listening");
    expect(said).toHaveLength(3);
    expect(now().text).toMatch(/^You reach the bottom/);
  });

  it("two presses in a row are one", async () => {
    await show();
    await wait(500);
    await s.act(() => { s.r.run("listen"); s.r.run("listen"); });
    expect(state().playing).toBe(true);
  });

  it("starts at the selected words, and then lets go of them", async () => {
    await show();
    await s.act(() => selectWords(s.page, "small area bright"));
    await listen();
    expect(now().text).toBe("It makes a small area bright and leaves the rest in the dark.");
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it("starts where it is told to, reads just the passage it is given, and says nothing at its end", async () => {
    await show();
    await listen({ offset: at("holds only") });
    expect(now().text).toMatch(/^It holds only a few/);
    await listen({ offset: at("Attention works"), end: at("Attention works") + 10 });
    expect(now().text).toBe("Attention works like a spotlight.");
    await finish();
    expect(state()).toMatchObject({ playing: false, active: false, ended: "passage" });
    expect(page()).not.toContain("That’s the end");
  });

  it("starts at the line a guide marks", async () => {
    await show();
    s.r.attention!.follow(() => at("Psychologists"));
    await listen();
    expect(now().text).toBe("Psychologists call this the testing effect.");
  });

  it("says so when there is nothing to read", async () => {
    await show({ html: "<p> </p>" });
    await listen();
    expect(s.toasts.map((t) => t.msg)).toEqual(["There are no words to read here"]);
  });
});

describe("the keys", () => {
  it("steps by sentence while it speaks, and leaves the key to others when it doesn't", async () => {
    await show();
    await s.run("next");
    expect(done).toEqual(["next"]);
    await listen();
    await s.run("next");
    expect(now().text).toMatch(/^You reach/);
    await s.run("previous");
    expect(now().text).toMatch(/^Everyone/);
    expect(done).toEqual(["next"]);
  });

  it("changes the speed while it speaks, and keeps it for the next item", async () => {
    await show();
    expect(await s.run("faster")).toBe(false);
    await listen();
    expect(await s.run("faster")).toBe(true);
    expect(state().rate).toBe(1.25);
    await s.run("slower"); await s.run("slower");
    expect(state().rate).toBe(0.8);
    expect(s.saved).toEqual([1.25, 1, 0.8].map((rate) => ({ voice: { ...SETTINGS.voice, rate } })));
  });

  it("stops at the fastest speed there is", async () => {
    await show({ settings: voices({ rate: 3 }) });
    await listen();
    expect(await s.run("faster")).toBe(true);
    expect(s.saved).toEqual([]);
  });
});

describe("the players", () => {
  it("on a phone: nothing until it speaks, then what it does and how it stands", async () => {
    await show();
    expect(labels()).toEqual([]);
    await listen();
    expect(labels()).toEqual(["Stop listening", "1 min left, 1×. Voice and speed", "Back a sentence", "Pause", "On a sentence"]);
    await s.press("On a sentence");
    expect(now().text).toMatch(/^You reach/);
    await s.press("Stop listening");
    expect(state().active).toBe(false);
    expect(labels()).toEqual([]);
  });

  it("in the strip: one button, which stays the same one for the next press", async () => {
    await show({ look: "studio" });
    const button = s.button("Listen")!;
    button.focus();
    await wait(500);
    await s.press("Listen");
    expect(s.button("Pause")).toBe(button);
    expect(document.activeElement).toBe(button);
    await s.press("Stop listening");
    await wait(50);
    expect(document.activeElement).toBe(button);
    expect(button.textContent).toBe("Listen");
  });

  it("the time and the speed lead to the voice sheet", async () => {
    await show();
    await listen();
    await s.press(/Voice and speed$/);
    expect(s.r.sheet).toBe("voices");
  });
});

describe("the voice sheet", () => {
  const select = (label: RegExp) => [...document.querySelectorAll<HTMLSelectElement>(".ln-sheet select")].find((x) => label.test(x.getAttribute("aria-label") || document.querySelector(`label[for="${x.id}"]`)?.textContent || ""))!;
  const open = () => s.act(() => s.r.setSheet("voices"));

  it("lists the voices for this text first, plainly named, and keeps the one that is picked", async () => {
    await show();
    await open();
    const groups = [...select(/^Voice$/).querySelectorAll("optgroup")].map((g) => [g.label, [...g.children].map((o) => o.textContent)]);
    expect(groups).toEqual([["English", ["Daniel Enhanced, United Kingdom", "Samantha, United States", "Bells, United States"]], ["Over the internet", ["Google UK English"]], ["Other languages", ["Lekha, India"]]]);
    await s.act(() => typeInto(select(/^Voice$/), "Samantha"));
    expect(s.saved).toEqual([voices({ name: "Samantha" })]);
    await s.press("Try");
    expect(now()).toMatchObject({ text: "Everyone loses the thread now and then.", voice: { name: "Samantha" } });
    expect(state().active).toBe(false);
  });

  it("says when a voice sends the text away, and when the saved one isn't here", async () => {
    await show({ settings: voices({ name: "Google UK English" }) });
    await open();
    expect(document.querySelector(".ln-sheet")!.textContent).toContain("sends the text to the company that makes it");
    await s.close();
    await show({ settings: voices({ name: "Somebody else’s voice" }) });
    await open();
    expect(select(/^Voice$/).value).toBe("");
  });

  it("sets the speed, what is marked, and when to stop", async () => {
    await show();
    await listen();
    await open();
    expect(s.button("Try")).toBeNull();
    await s.act(() => typeInto(document.querySelector(".ln-sheet input[type=range]"), "5"));
    expect(state().rate).toBe(1.5);
    await s.press("The sentence");
    expect(CSS.highlights.has("kit-said")).toBe(true);
    await s.press("Nothing");
    expect(CSS.highlights.has("kit-said")).toBe(false);
    expect(document.querySelector(".kit-reading")).toBeNull();
    expect(s.saved).toEqual([voices({ rate: 1.5 }), voices({ rate: 1.5, mark: "sentence" }), voices({ rate: 1.5, mark: "none" })]);
    await s.act(() => typeInto(select(/^Stop after$/), "section"));
    expect(state().stopsIn).toBe("section");
    expect(labels()).toContain("This section only, 1.5×. Voice and speed");
    await finish(); await finish();
    expect(state()).toMatchObject({ playing: false, active: true, ended: "limit" });
    expect(s.toasts.map((t) => t.msg)).toEqual(["Paused at the end of the section"]);
    expect(select(/^Stop after$/).value).toBe("");
  });
});

describe("without a voice", () => {
  it("says once that there is no voice for the language, and marks the words", async () => {
    await show();
    s.api.root.lang = "fi";
    await listen();
    expect(page()).toContain("This device has no Finnish voice.");
    expect(page()).toContain("You can add one in its settings, or follow along silently.");
    expect(labels()[1]).toBe("1 min left, 1×, No voice. Voice and speed");
    expect(said).toHaveLength(0);
    await wait(15_000);
    expect(page()).not.toContain("This device has no");
    await s.press("Stop listening");
    await listen();
    expect(page()).not.toContain("This device has no");
    // Something is always marked then, whatever is set: it is all there is.
    await s.act(() => s.r.setSheet("voices"));
    expect(page()).toContain("This device has no Finnish voice.");
    expect(s.button("Nothing")).toBeNull();
    expect(s.button("Try")).toBeNull();
  });

  it("asks before it uses a voice that sends the text away", async () => {
    changeVoices([voice("Google français", "fr-FR", { localService: false })]);
    await show();
    s.api.root.lang = "fr";
    await listen();
    expect(page()).toContain("The French voice here works over the internet.");
    expect(said).toHaveLength(0);
    await s.press("Use it");
    await wait(400);
    expect(now().voice?.name).toBe("Google français");
    expect(s.saved).toEqual([voices({ name: "Google français" })]);
  });
});

describe("the end", () => {
  const html = "<p>One sentence.</p>";
  it("offers what comes next, once", async () => {
    await show({ html });
    await listen();
    await finish();
    expect(page()).toContain("That’s the end.");
    await s.press("Mark as finished");
    expect(done).toEqual(["done"]);
    await listen();
    await finish();
    expect(page()).not.toContain("That’s the end.");
    expect(s.toasts.map((t) => t.msg)).toEqual(["That’s the end"]);
  });

  it("doesn't offer to finish what is finished, and leaves the last word to another part", async () => {
    await show({ html, doc: { done: true } });
    await listen();
    await finish();
    expect(s.button("Mark as finished")).toBeNull();
    await s.act(() => s.r.offer({ id: "stop", text: "Time for a break?", actions: [], priority: 5 }));
    expect(s.r.offers.map((o) => o.id)).toEqual(["stop"]);
  });

  it("leaves it to the view with one sentence at a time, which says it itself", async () => {
    await show({ html });
    await listen();
    await s.act(() => s.r.setSheet("sentence"));
    await finish();
    expect(state().ended).toBe("text");
    await s.act(() => s.r.setSheet(null));
    expect(page()).not.toContain("That’s the end.");
  });

  it("goes away when it is started again", async () => {
    await show({ html });
    await listen();
    await finish();
    await listen();
    expect(page()).not.toContain("That’s the end.");
  });
});

describe("the page around it", () => {
  /** The page is scrolled down by so much. The words that are said stand 300 pixels from its top. */
  const scrollTo = (y: number) => s.act(async () => {
    s.api.yOf = () => 300;
    Object.defineProperty(window, "scrollY", { value: y, configurable: true });
    window.dispatchEvent(new Event("wheel"));
    window.dispatchEvent(new Event("scroll"));
    await vi.advanceTimersByTimeAsync(700);
  });
  afterEach(() => { Object.defineProperty(window, "scrollY", { value: 0, configurable: true }); });

  it("offers the way back to someone who scrolled away while it speaks, and to nobody else", async () => {
    await show();
    await listen();
    expect(document.documentElement.dataset.narrating).toBe("on");
    const goTo = vi.spyOn(s.api, "goTo");
    await scrollTo(3000);
    expect(s.button("Back to the voice")).not.toBeNull();
    expect(document.documentElement.dataset.narrating).toBe("off");
    await finish();
    expect(goTo).not.toHaveBeenCalled();
    await s.press("Back to the voice");
    expect(goTo).toHaveBeenCalledTimes(1);
    expect(s.button("Back to the voice")).toBeNull();
    // Reading on after a pause isn't getting lost.
    await scrollTo(0);
    await listen();
    expect(state().playing).toBe(false);
    await scrollTo(3000);
    expect(s.button("Back to the voice")).toBeNull();
  });

  it("isn’t pulled back by the next word right after a jump, before the browser has told of it", async () => {
    await show();
    await listen();
    const goTo = vi.spyOn(s.api, "goTo");
    s.api.yOf = () => 300;
    Object.defineProperty(window, "scrollY", { value: 3000, configurable: true });
    await s.act(() => now().onboundary?.({ name: "word", charIndex: 9 }));
    await s.act(async () => { window.dispatchEvent(new Event("scroll")); await vi.advanceTimersByTimeAsync(700); });
    expect(goTo).not.toHaveBeenCalled();
    expect(s.button("Back to the voice")).not.toBeNull();
  });

  it("lets the page arrive, rather than sending it off again with every word", async () => {
    await show();
    await listen();
    await scrollTo(3000);
    const goTo = vi.spyOn(s.api, "goTo"), word = (n: number) => s.act(() => now().onboundary?.({ name: "word", charIndex: n }));
    await s.press("Back to the voice");
    await word(9); await word(15);
    expect(goTo).toHaveBeenCalledTimes(1);
    // Something kept it from getting there.
    await wait(800);
    await word(19);
    expect(goTo).toHaveBeenCalledTimes(2);
  });

  it("takes a jump for a jump even right after it has gone back to the voice", async () => {
    await show();
    await listen();
    await scrollTo(3000);
    await s.press("Back to the voice");
    const move = (y: number) => { Object.defineProperty(window, "scrollY", { value: y, configurable: true }); window.dispatchEvent(new Event("scroll")); };
    // The page glides up to the voice, and at once somebody goes down again, to a place it has just come past.
    await s.act(async () => { move(1500); move(0); move(2000); await vi.advanceTimersByTimeAsync(700); });
    expect(s.button("Back to the voice")).not.toBeNull();
  });

  it("puts a paused voice away when it is left behind", async () => {
    await show();
    s.api.root.getBoundingClientRect = () => ({ top: -500, height: 5000 }) as DOMRect;
    await listen();
    await listen();
    expect(state()).toMatchObject({ playing: false, active: true });
    await scrollTo(0);
    await wait(40_000);
    expect(state().active).toBe(true);
    await scrollTo(3000);
    await wait(10_000);
    expect(state().active).toBe(true);
    await wait(16_000);
    expect(state().active).toBe(false);
  });

  it("doesn't dim the rest while words are being selected, nor when nothing is to be marked", async () => {
    await show();
    await listen();
    await s.act(() => selectWords(s.page, "spotlight"));
    expect(document.documentElement.dataset.narrating).toBe("off");
    expect(state().playing).toBe(true);
    await s.act(() => { window.getSelection()!.removeAllRanges(); document.dispatchEvent(new Event("selectionchange")); });
    expect(document.documentElement.dataset.narrating).toBe("on");
    await s.act(() => s.r.onSettings(voices({ mark: "none" })));
    expect(document.documentElement.dataset.narrating).toBe("off");
  });

  it("leaves the sentence to the guide when one is on", async () => {
    await show({ settings: { modes: { ...SETTINGS.modes, guide: "sentence" } } });
    await listen();
    now().onboundary?.({ name: "word", charIndex: 0 });
    expect(CSS.highlights.has("kit-word")).toBe(true);
    expect(CSS.highlights.has("kit-said")).toBe(false);
  });
});
