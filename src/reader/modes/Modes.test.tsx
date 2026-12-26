// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODES } from "../../lib/reading";
import type { ReadingModes } from "../../lib/types";
import { settle } from "../test-env";
import { ARTICLE, selectWords, showPart, type Shown, type ShowOptions } from "../test-reader";
import { Modes } from "./Modes";
import { clearLayout, layOut, marked, type Layout } from "./test-layout";

let s: Shown, page: Layout;
async function show(modes: Partial<ReadingModes> = {}, o: ShowOptions = {}) {
  s = await showPart(<Modes />, { settings: { modes: { ...DEFAULT_MODES, ...modes } }, ...o });
  page = layOut(s.api);
  // Everything was measured on an empty page when it came on: now there is one.
  await s.act(() => { window.dispatchEvent(new Event("scroll")); s.api.refresh(); });
}
afterEach(async () => { await s.close(); clearLayout(); localStorage.clear(); vi.useRealTimers(); });

const says = () => s.toasts[s.toasts.length - 1]?.msg;
const undo = () => s.act(() => s.toasts[s.toasts.length - 1].action!.run());
const at = (words: string) => s.api.text().indexOf(words);
const guide = () => marked(s.api, "kit-guide");
const html = document.documentElement;
/** A click where these words are, as a mouse or a finger makes it. */
const tap = (words: string, el?: Element) => s.act(() => {
  const { x, y } = page.point(words), on = el ?? s.api.rangeAt(at(words), at(words) + 1)!.startContainer.parentElement!, how = { bubbles: true, cancelable: true, clientX: x, clientY: y };
  on.dispatchEvent(new MouseEvent("pointerdown", how));
  on.dispatchEvent(new MouseEvent("click", how));
});
/** Scrolling by hand, and a moment of rest. */
const scroll = async (y: number) => { await s.act(() => { window.dispatchEvent(new Event("wheel")); page.scroll(y); }); await s.act(() => settle(300)); };

describe("the switches", () => {
  it.each([["spotlight", "Spotlight is"], ["bionic", "Bold beginnings are"], ["ruler", "Reading ruler is"], ["finger", "Finger tracking is"]] as const)("turn %s on and off and say so", async (id, words) => {
    await show();
    await s.run(id);
    expect([s.r.settings.modes[id], says(), html.dataset.modes]).toEqual([true, `${words} on`, id]);
    await s.run(id);
    expect([s.r.settings.modes[id], says(), html.dataset.modes]).toEqual([false, `${words} off`, undefined]);
  });
  // Taken off and put back, the page is styled twice over: seconds in a long book.
  it("write the aids that are on in one go, never taking them off in between", async () => {
    await show({ bionic: true });
    const seen: (string | null)[] = [], look = new MutationObserver((all) => all.forEach((m) => seen.push(m.oldValue)));
    look.observe(html, { attributeFilter: ["data-modes"], attributeOldValue: true });
    await s.run("ruler");
    await s.run("spotlight");
    look.disconnect();
    expect(seen).toEqual(["bionic", "bionic ruler"]);
    await s.close();
    expect(html.dataset.modes).toBeUndefined();
  });
  it("bring back the kind of dynamic highlighting used last, a sentence at first", async () => {
    await show();
    await s.run("guide");
    expect([s.r.settings.modes.guide, says()]).toEqual(["sentence", "Dynamic highlighting is on"]);
    await s.act(() => s.r.onSettings({ modes: { ...s.r.settings.modes, guide: "phrase" } }));
    await s.run("guide");
    expect([s.r.settings.modes.guide, says()]).toEqual(["off", "Dynamic highlighting is off"]);
    await s.run("guide");
    expect(s.r.settings.modes.guide).toBe("phrase");
  });
  it("say so when there is nothing to mark, and mark the terms of a list of them", async () => {
    await show({}, { html: "<h2>Commands</h2><pre>ls -la</pre>" });
    await s.run("guide");
    expect([s.r.settings.modes.guide, says()]).toEqual(["off", "There’s nothing here to mark sentence by sentence"]);
    await s.close();
    await show({}, { html: "<dl><dt>Attention</dt><dd>What the eyes rest on.</dd></dl>" });
    await s.run("guide");
    expect(guide()).toEqual(["Attention"]);
  });
  it("work together, and each leaves the others as they are", async () => {
    await show({ wpm: 300 });
    for (const id of ["guide", "spotlight", "bionic", "ruler", "finger"] as const) await s.run(id);
    expect(html.dataset.modes).toBe("guide spotlight bionic ruler finger");
    await s.run("spotlight");
    expect(s.r.settings.modes).toMatchObject({ guide: "sentence", spotlight: false, bionic: true, ruler: true, finger: true, wpm: 300 });
  });
});

describe("dynamic highlighting", () => {
  it("marks the sentence being read and moves with next and previous", async () => {
    await show();
    await scroll(40);
    await s.run("guide");
    const [first] = guide();
    expect(at(first)).toBeGreaterThan(0);
    expect(s.r.attention!.exact()).toBe(at(first));
    await s.run("next");
    expect(at(guide()[0])).toBeGreaterThan(at(first));
    await s.run("previous");
    expect(guide()).toEqual([first]);
  });
  it("starts with the first words of an item that was just opened, not in the middle of its first lines", async () => {
    await show({ guide: "sentence" });
    const [first] = guide();
    expect(s.api.text().trim().startsWith(first)).toBe(true);
    await s.run("next");
    expect(at(guide()[0])).toBeGreaterThan(at(first));
  });
  it("has a bar that says what its buttons do", async () => {
    await show({ guide: "sentence" });
    const bar = document.querySelector("[role=group][aria-label='Dynamic highlighting']")!;
    expect([...bar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Previous", "Move on by itself", "Next", "Slower", "Faster", "Turn off dynamic highlighting"]);
    expect(bar.querySelector(".rx-say")!.textContent).toBe("230/min230 words a minute");
    expect(bar.querySelector(".rx-say [aria-hidden]")!.textContent).toBe("230/min");
    await s.press("Next");
    expect(guide()).toHaveLength(1);
    await s.press("Faster");
    expect(s.r.settings.modes.wpm).toBe(250);
    expect(bar.querySelector("[role=status]")!.textContent).toBe("250 words a minute");
    await s.press("Turn off");
    expect([s.r.settings.modes.guide, guide(), document.querySelector(".rm-bar")]).toEqual(["off", [], null]);
    await undo();
    expect(s.r.settings.modes.guide).toBe("sentence");
  });
  it("changes its speed with the keys only while it is on", async () => {
    await show();
    expect(await s.run("faster")).toBe(false);
    await s.run("guide");
    expect(await s.run("faster")).toBe(true);
    expect([s.r.settings.modes.wpm, says()]).toEqual([250, "250 words a minute"]);
    await s.run("slower"); await s.run("slower");
    expect([s.r.settings.modes.wpm, says()]).toEqual([200, "200 words a minute"]);
  });
  it("goes to a word that is tapped, but leaves links, highlights and selecting alone", async () => {
    const start = ARTICLE.indexOf("Working"), words = "Working memory", flat = ARTICLE.replace(/<[^>]+>/g, ""), from = flat.indexOf(words);
    expect(start).toBeGreaterThan(0);
    await show({ guide: "sentence" }, {
      html: ARTICLE.replace("half of the story", '<a href="#x">half of the story</a>'),
      highlights: [{ id: "h1", docId: "d1", start: from, end: from + words.length, text: words, prefix: "", suffix: "", section: "", color: "yellow", note: "", created: 1, updatedAt: 1, deleted: false }],
    });
    await tap("small area");
    expect(guide()).toEqual(["It makes a small area bright and leaves the rest in the dark."]);
    await tap("half of the story");
    await tap("Working memory");
    expect(guide()).toEqual(["It makes a small area bright and leaves the rest in the dark."]);
    await tap("only a few");
    expect(guide()).toEqual(["It holds only a few ideas at once, perhaps four."]);
    await s.act(() => selectWords(s.page, "Psychologists"));
    await tap("Attention works");
    expect(guide()).toEqual(["It holds only a few ideas at once, perhaps four."]);
  });
  it("comes along when the page is scrolled by hand", async () => {
    await show({ guide: "sentence" });
    await tap("Everyone loses");
    await scroll(420);
    expect(at(guide()[0])).toBeGreaterThan(at("Attention works"));
  });
  it("goes along with the contents, a search result or a highlight", async () => {
    await show({ guide: "sentence" });
    await s.act(() => s.api.goTo(at("What helps")));
    expect(guide()).toEqual(["What helps"]);
  });
  it("moves on by itself until words are selected, a sheet opens or the tab is left", async () => {
    await show({ guide: "sentence", wpm: 900 });
    const pause = () => s.button("Pause");
    await s.press("Move on by itself");
    const [first] = guide();
    await s.act(() => settle(2600));
    expect(at(guide()[0])).toBeGreaterThan(at(first));
    expect(pause()).not.toBeNull();
    await s.act(() => selectWords(s.page, "Everyone"));
    expect(pause()).toBeNull();
    window.getSelection()!.removeAllRanges();
    await s.press("Move on by itself");
    await s.act(() => s.r.setSheet("ways"));
    expect(pause()).toBeNull();
    await s.act(() => s.r.setSheet(null));
    await s.press("Move on by itself");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await s.act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(pause()).toBeNull();
    hidden.mockRestore();
  });
  it("follows the voice, and leaves the buttons to the player", async () => {
    await show({ guide: "sentence" });
    const playing = vi.spyOn(s.api.narrator, "state").mockReturnValue({ ...s.api.narrator.state(), playing: true, active: true });
    vi.spyOn(s.api.narrator, "at").mockReturnValue([at("small area"), at("small area") + 5]);
    await s.act(() => settle(1100));
    expect(guide()).toEqual(["It makes a small area bright and leaves the rest in the dark."]);
    expect(document.querySelector(".rm-bar")).toBeNull();
    expect([await s.run("next"), await s.run("previous"), await s.run("faster")]).toEqual([false, false, false]);
    playing.mockRestore();
    await s.run("next");
    expect(guide()).toEqual(["Working memory is the other half of the story."]);
    expect(document.querySelector(".rm-bar")).not.toBeNull();
  });
  it("stays out of the way while the player is there, also when the voice waits", async () => {
    await show({ guide: "sentence" });
    const state = vi.spyOn(s.api.narrator, "state").mockReturnValue({ ...s.api.narrator.state(), playing: false, active: true });
    await s.act(() => s.api.narrator.playAt(0));
    await s.act(() => s.api.narrator.pause());
    // Scrolled away, the guide leads again, not the voice: only the player keeps its bar away now.
    await scroll(420);
    expect(document.querySelector(".rm-bar")).toBeNull();
    state.mockRestore();
  });
  it("without it, next and previous go by paragraph and show for a moment where that is", async () => {
    await show();
    await scroll(20);
    await s.run("next");
    expect(guide()).toEqual(["Working memory is the other half of the story. It holds only a few ideas at once, perhaps four."]);
    await s.run("next");
    expect(guide()).toEqual(["What helps"]);
    await s.run("previous");
    expect(guide()[0]).toMatch(/^Working memory/);
    await s.act(() => settle(1500));
    expect(guide()).toEqual([]);
    expect(s.saved).toEqual([]);
  });
});

describe("the spotlight", () => {
  it("dims everything but the sentence being read, and lets the person’s highlights step back too", async () => {
    const words = "nothing on it has stayed", from = ARTICLE.replace(/<[^>]+>/g, "").indexOf(words);
    await show({ guide: "sentence", spotlight: true }, { highlights: [{ id: "h1", docId: "d1", start: from, end: from + words.length, text: words, prefix: "", suffix: "", section: "", color: "yellow", note: "", created: 1, updatedAt: 1, deleted: false }] });
    await tap("small area");
    const [before, after] = marked(s.api, "kit-dim"), lit = guide()[0];
    expect(before + lit + after).toBe(s.api.text());
    expect(marked(s.api, "kit-veil")).toEqual([words]);
    expect(html.dataset.dimmed).toBe("on");
    await tap("Everyone loses");
    await s.run("next");
    expect(marked(s.api, "kit-veil")).toEqual([]);
  });
  it("lights everything when the page rests somewhere else while the voice goes on, but doesn’t flicker on the way", async () => {
    const long = Array.from({ length: 60 }, (_, i) => `<p>This is paragraph number ${i + 1} of a long text about a spotlight.</p>`).join("");
    await show({ guide: "sentence", spotlight: true, bionic: true }, { html: long });
    await tap("number 2 of");
    vi.spyOn(s.api.narrator, "state").mockReturnValue({ ...s.api.narrator.state(), playing: true, active: true });
    vi.spyOn(s.api.narrator, "at").mockReturnValue([at("number 2 of"), at("number 2 of") + 6]);
    await s.act(() => { window.dispatchEvent(new Event("wheel")); page.scroll(2400); });
    await s.act(() => settle(60));
    expect([html.dataset.dimmed, marked(s.api, "kit-dim").length, marked(s.api, "kit-head")]).toEqual(["on", 1, []]);
    await s.act(() => settle(700));
    expect([html.dataset.dimmed, marked(s.api, "kit-dim")]).toEqual([undefined, []]);
    expect(marked(s.api, "kit-head").length).toBeGreaterThan(20);
    await s.act(() => { page.scroll(0); });
    await s.act(() => settle(60));
    expect([html.dataset.dimmed, marked(s.api, "kit-dim").length]).toEqual(["on", 2]);
  });
  it("lights the paragraph being read when it is on by itself", async () => {
    await show({ spotlight: true });
    await tap("only a few");
    expect(document.querySelector(".kit-lit")!.textContent).toMatch(/^Working memory .* four\.$/);
    expect(marked(s.api, "kit-dim")).toHaveLength(2);
    expect(guide()).toEqual([]);
  });
});

describe("bold beginnings", () => {
  const html2 = '<h2>A heading</h2><p>Reading <em>slowly</em> with <code>someCode()</code> in 1984.</p>';
  it("draws the start of each word, not in headings, code or numbers, and leaves the page’s own text alone", async () => {
    await show({ bionic: true }, { html: html2 });
    expect(marked(s.api, "kit-head")).toEqual(["Rea", "sl", "wi", "i"]);
    expect(html.dataset.nobold).toBeUndefined();
    expect(document.querySelector("article")!.innerHTML).toBe(html2);
  });
  it("finds a word that is cut in two by a link or italics", async () => {
    await show({ bionic: true }, { html: "<p><b>U</b>nderstanding</p>" });
    expect(marked(s.api, "kit-head")).toEqual(["Under"]);
  });
  it("only stands out in the lit sentence while the spotlight is on", async () => {
    await show({ bionic: true, spotlight: true, guide: "sentence" });
    await tap("Attention works");
    expect(marked(s.api, "kit-head").join(" ")).toBe("Atte wo li a spot");
  });
  // A pasted transcript can be one paragraph of thousands of words: all of them drawn again at each step stutters.
  it("draws only what is within a screen of the window in a very long paragraph, and follows it", async () => {
    await show({ bionic: true }, { html: `<p>${Array.from({ length: 3000 }, (_, i) => `word${i} and`).join(" ")}</p>` });
    await scroll(3000);
    const first = marked(s.api, "kit-head").length;
    expect(first).toBeGreaterThan(20);
    expect(first).toBeLessThan(3000);
    const from = () => (CSS.highlights.get("kit-head") as unknown as { ranges: StaticRange[] }).ranges[0].startOffset, was = from();
    await scroll(6000);
    expect(from()).toBeGreaterThan(was);
  });
  it("changes nothing in a text without spaces between the words", async () => {
    await show({ bionic: true }, { html: "<p>注意力像一盏聚光灯。</p>" });
    expect([marked(s.api, "kit-head"), html.dataset.nobold]).toEqual([[], "on"]);
    await s.run("bionic");
    expect(html.dataset.nobold).toBeUndefined();
  });
});

describe("the ruler", () => {
  const ruler = () => document.querySelector<HTMLElement>(".rm-ruler")!;
  const band = () => [ruler().style.getPropertyValue("--from"), ruler().style.getPropertyValue("--to")].map(parseFloat);
  it("lies on the sentence of the guide", async () => {
    await show({ ruler: true, guide: "sentence" });
    await tap("small area");
    const [from, to] = band(), top = page.top("It makes a small");
    expect(from).toBeLessThan(top);
    expect(to).toBeGreaterThan(top + 30);
    expect(ruler().classList.contains("is-led")).toBe(true);
  });
  it("rests on whole lines a third of the way down, can be moved with the keyboard, and remembers where", async () => {
    await show({ ruler: true });
    await s.act(() => settle(150));
    const handle = document.querySelector<HTMLElement>("[role=slider][aria-label='Reading ruler']")!;
    expect(handle.getAttribute("aria-valuetext")).toBe("33% of the way down");
    const [was] = band();
    for (let i = 0; i < 5; i++) await s.act(() => handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
    expect(band()[0]).toBeGreaterThan(was);
    await s.run("ruler"); await s.run("ruler");
    expect(document.querySelector("[role=slider]")!.getAttribute("aria-valuetext")).toBe("48% of the way down");
  });
  it("goes with the mouse when nothing else leads", async () => {
    await show({ ruler: true });
    const { y } = page.point("Working memory");
    await s.act(() => document.querySelector("article p")!.dispatchEvent(Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 50, clientY: y }), { pointerType: "mouse" })));
    const [from, to] = band();
    expect(from).toBeLessThan(y);
    expect(to).toBeGreaterThan(y);
  });
});

describe("finger tracking", () => {
  const slide = (type: string, x: number, y: number, pointerType = "touch", buttons = 0) => s.act(() => s.page.querySelector("article")!.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons }), { pointerType, isPrimary: true })));
  it("marks the phrase under a finger that slides along a line, and brings the guide", async () => {
    await show({ finger: true, guide: "sentence" });
    const { x, y } = page.point("small area");
    await slide("pointerdown", x, y + 12); await slide("pointermove", x + 14, y + 12);
    expect(marked(s.api, "kit-finger")).toEqual(["It makes a small"]);
    expect(guide()).toEqual(["It makes a small area bright and leaves the rest in the dark."]);
    await s.run("next");
    expect(marked(s.api, "kit-finger")).toEqual([]);
  });
  it("leaves scrolling up and down, a plain tap and selecting alone", async () => {
    await show({ finger: true });
    const { x, y } = page.point("small area");
    await slide("pointerdown", x, y); await slide("pointermove", x + 10, y + 40);
    expect(marked(s.api, "kit-finger")).toEqual([]);
    await s.act(() => selectWords(s.page, "small"));
    await slide("pointerdown", x, y); await slide("pointermove", x + 40, y);
    expect(marked(s.api, "kit-finger")).toEqual([]);
  });
  it("works with a mouse, but not while a button is held", async () => {
    await show({ finger: true });
    const { x, y } = page.point("Working memory");
    await slide("pointermove", x, y, "mouse");
    expect(marked(s.api, "kit-finger")).toEqual(["Working memory is the"]);
    await slide("pointermove", x + 90, y, "mouse", 1);
    expect(marked(s.api, "kit-finger")).toEqual([]);
    await slide("pointermove", x, y, "mouse");
    await s.run("finger");
    expect(marked(s.api, "kit-finger")).toEqual([]);
  });
});

describe("highlighting the sentence being read", () => {
  const first = "Attention works like a spotlight.";
  it("takes the guide’s mark, and takes it off again the second time", async () => {
    await show({ guide: "sentence" });
    await tap("Attention works");
    await s.run("mark");
    expect(s.r.list.map((h) => [h.text, h.color])).toEqual([[first, "yellow"]]);
    expect(says()).toBe("Highlighted");
    await s.run("mark");
    expect([s.r.list, says()]).toEqual([[], "Highlight removed"]);
    await undo();
    expect([s.r.list.map((h) => h.text), says()]).toEqual([[first], "Highlight restored"]);
  });
  it("can be undone, and keeps the note of a highlight that is put back", async () => {
    await show();
    await s.run("mark", { offset: at("small area") });
    expect(s.r.list.map((h) => h.text)).toEqual(["It makes a small area bright and leaves the rest in the dark."]);
    await undo();
    expect([s.r.list, says()]).toEqual([[], "Highlight undone"]);
    await s.run("mark", { offset: at("small area"), color: "blue" });
    await s.act(() => s.api.update(s.r.list[0].id, { note: "remember this" }));
    await s.run("mark", { offset: at("small area"), color: "blue" });
    await undo();
    expect(s.r.list[0]).toMatchObject({ color: "blue", note: "remember this" });
  });
  it("gives a marked sentence another colour, and back", async () => {
    await show();
    await s.run("mark", { offset: at("small area"), color: "blue" });
    await s.run("mark", { offset: at("small area"), color: "coral" });
    expect([s.r.list.map((h) => h.color), says()]).toEqual([["coral"], "Colour changed"]);
    await undo();
    expect(s.r.list.map((h) => h.color)).toEqual(["blue"]);
  });
  it("leaves selected words to the highlight command, and has nothing to do in an empty text", async () => {
    await show();
    await s.act(() => selectWords(s.page, "Psychologists"));
    await s.run("mark", { color: "mint" });
    expect(s.r.list.map((h) => [h.text, h.color])).toEqual([["Psychologists", "mint"]]);
    await s.close();
    await show({}, { html: "<figure></figure>" });
    expect(await s.run("mark")).toBe(false);
  });
});

describe("leaving no trace", () => {
  const all = { guide: "sentence", spotlight: true, bionic: true, ruler: true, finger: true } as const;
  const traces = () => ({
    marks: [...(CSS.highlights as unknown as Map<string, unknown>).keys()].filter((k) => /guide|finger|dim|veil|head/.test(k)).sort(),
    page: [html.dataset.modes, html.dataset.dimmed, html.dataset.nobold].filter(Boolean),
    classes: document.querySelectorAll(".kit-lit, .kit-guide, .kit-finger").length, parts: document.querySelectorAll(".rm-ruler, .rm-bar").length,
  });
  const NONE = { marks: [], page: [], classes: 0, parts: 0 };
  it("when each one is switched off", async () => {
    await show(all);
    await tap("small area");
    expect(traces()).toEqual({ marks: ["kit-dim", "kit-guide", "kit-head"], page: ["guide spotlight bionic ruler finger", "on"], classes: 1, parts: 2 });
    for (const id of ["guide", "spotlight", "bionic", "ruler", "finger"] as const) await s.run(id);
    expect(traces()).toEqual(NONE);
    expect(document.querySelector("article")!.innerHTML.replace(/ class=""/g, "")).toBe(ARTICLE);
  });
  it("when the reader closes", async () => {
    await show(all);
    await tap("small area");
    await s.close();
    expect(traces()).toEqual(NONE);
  });
});

describe("in a browser that can’t draw on text", () => {
  it("still shows the place, with a class on the paragraph", async () => {
    await show();
    delete (globalThis as { Highlight?: unknown }).Highlight;
    await s.run("guide"); await s.run("spotlight"); await s.run("bionic");
    await tap("small area");
    const p = document.querySelector(".kit-guide")!;
    expect(p.textContent).toMatch(/^Attention works/);
    expect(p.classList.contains("kit-lit")).toBe(true);
    await s.run("next"); await s.run("next");
    expect(document.querySelectorAll(".kit-guide, .kit-lit")).toHaveLength(1);
    expect(document.querySelector(".kit-guide")!.textContent).toMatch(/^Working memory/);
  });
});

describe("marking the same sentence again", () => {
  it("never removes a highlight that has a note: it opens", async () => {
    await show({ guide: "sentence" });
    await s.run("mark", { color: "yellow" });
    await s.act(() => { s.api.update(s.api.highlights[0].id, { note: "Mine" }); });
    await s.run("mark", { color: "yellow" }); // as the key 1 does
    expect(s.api.highlights.map((h) => h.note)).toEqual(["Mine"]);
    expect(document.querySelector<HTMLTextAreaElement>(".kit-pop textarea")?.value).toBe("Mine");
  });
});
