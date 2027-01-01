// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { passageWords } from "../lib/highlightWords";
import type { Highlight } from "../lib/types";
import { create, type KitApi, type CreateOptions, type MeaningAnswer, type MeaningAsk } from "./kit";
import { toggleColor, validColors } from "../lib/palette";
import { installDomStubs, installHighlightAPI, removeHighlightAPI, settle, type FakeHighlight } from "./test-env";
import { clearLayout, layOut, type Layout } from "./modes/test-layout";

const ARTICLE = `
<p>There is a small sound a pencil makes when it underlines a sentence.</p>
<h2>The margin was the first interface</h2>
<p>Medieval scribes left notes in the margins of manuscripts.</p>
<p>That habit survived the printing press, the paperback and the photocopier.</p>
<h2>Coming back</h2>
<p>The real test of a reading tool is not the first visit.</p>`;

let root: HTMLElement;
let api: KitApi | null = null;

function mount(opts: Partial<CreateOptions> = {}) {
  api = create({ root, docId: "doc1", article: { title: "The Long Way", author: "Mara" }, ...opts });
  return api;
}
function hl(text: string, extra: Partial<Highlight> = {}): Highlight {
  const full = root.textContent || "";
  const start = full.indexOf(text);
  return {
    id: "h-" + start, docId: "doc1", color: "yellow", note: "", start, end: start + text.length, text,
    prefix: full.slice(Math.max(0, start - 32), start), suffix: full.slice(start + text.length, start + text.length + 32),
    section: "Introduction", created: 1, updatedAt: 1, deleted: false, ...extra,
  };
}
const para = (i: number) => root.querySelectorAll("p")[i] as HTMLParagraphElement;

beforeEach(() => {
  installDomStubs();
  document.body.innerHTML = "";
  root = document.createElement("article");
  root.innerHTML = ARTICLE;
  document.body.append(root);
});
afterEach(() => {
  api?.destroy();
  api = null;
  removeHighlightAPI();
  vi.restoreAllMocks();
});

describe("removing a highlight", () => {
  it("offers Undo, which brings it back with its colour and note", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ highlights: [hl("small sound", { color: "pink", note: "Mine" })], onHighlightsChange });
    const id = a.highlights[0].id;
    a.openHighlight(id);
    (document.querySelector('.kit-pop [data-x="delete"]') as HTMLButtonElement).click();
    expect(a.highlights).toHaveLength(0);
    const toastEl = document.querySelector(".kit-toast")!;
    expect(toastEl.textContent).toContain("Highlight removed");
    toastEl.querySelector("button")!.click();
    expect(a.highlights).toHaveLength(1);
    expect(a.highlights[0]).toMatchObject({ id, color: "pink", note: "Mine", deleted: false });
    expect(onHighlightsChange.mock.calls.map((c) => c[1].type)).toEqual(["remove", "add"]);
    expect(toastEl.querySelector("button")).toBeNull();
    expect(toastEl.textContent).toBe("Highlight restored");
  });
});

describe("create / destroy", () => {
  it("removes every listener, element, style, timer and observer it added", async () => {
    type Call = [EventTarget, string, unknown];
    const added: Call[] = [], removed: Call[] = [];
    for (const target of [window, document] as EventTarget[]) {
      const add = target.addEventListener.bind(target), rem = target.removeEventListener.bind(target);
      vi.spyOn(target, "addEventListener").mockImplementation((type: string, fn: unknown, o?: unknown) => { added.push([target, type, fn]); add(type, fn as EventListener, o as AddEventListenerOptions); });
      vi.spyOn(target, "removeEventListener").mockImplementation((type: string, fn: unknown, o?: unknown) => { removed.push([target, type, fn]); rem(type, fn as EventListener, o as EventListenerOptions); });
    }
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const before = document.head.querySelectorAll("style").length;
    const a = mount({ highlights: [hl("small sound")], position: { offset: 0, snippet: "" } });
    await settle();
    expect(added.length).toBeGreaterThan(8);
    expect(document.querySelector(".kit-toolbar")).not.toBeNull();
    expect(document.head.querySelectorAll("style").length).toBe(before + 2); // its own, and the colours of the marks
    a.toast("Hello");
    expect(document.querySelector(".kit-toast")).not.toBeNull();

    a.destroy();
    api = null;
    for (const [t, type, fn] of added) expect(removed.some(([t2, type2, fn2]) => t2 === t && type2 === type && fn2 === fn)).toBe(true);
    expect(document.querySelector(".kit-toolbar, .kit-pop, .kit-toast")).toBeNull();
    expect(document.head.querySelectorAll("style").length).toBe(before);
    expect(disconnect).toHaveBeenCalled();
    expect(a.isDestroyed()).toBe(true);
  });

  it("clears its timers (no toast or save fires after destroy)", async () => {
    // Every timer started from kit.js is either cleared by destroy or has already run.
    const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
    const live = new Set<unknown>();
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      const fromKit = /kit\.js/.test(new Error().stack || "");
      const id: unknown = realSet(() => { live.delete(id); fn(); }, ms);
      if (fromKit) live.add(id);
      return id;
    }) as typeof setTimeout);
    vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id: unknown) => { live.delete(id); realClear(id as number); }) as typeof clearTimeout);
    const onPosition = vi.fn();
    const a = mount({ onPosition });
    a.toast("x");
    window.dispatchEvent(new Event("scroll"));
    await settle(40);
    expect(live.size).toBeGreaterThan(0);
    a.destroy();
    api = null;
    expect(live.size).toBe(0);
    onPosition.mockClear();
    await settle(400);
    expect(onPosition).not.toHaveBeenCalled();
    expect(document.querySelector(".kit-toast")).toBeNull();
  });

  it("can be created twice on the same article, like React StrictMode does", async () => {
    const first = mount();
    first.destroy();
    const second = mount();
    await settle();
    expect(document.querySelectorAll(".kit-toolbar").length).toBe(1);
    expect(second.isDestroyed()).toBe(false);
  });

  it("removes the html data attributes it set", async () => {
    mount();
    window.dispatchEvent(new Event("scroll"));
    await settle(60);
    expect(document.documentElement.dataset.scroll).toBeDefined();
    api!.destroy();
    api = null;
    expect(document.documentElement.dataset.scroll).toBeUndefined();
  });
});

describe("highlights", () => {
  it("takes the injected highlights (ignoring deleted ones), in reading order", async () => {
    const onChange = vi.fn();
    const a = mount({ highlights: [hl("real test"), hl("small sound"), hl("Medieval scribes", { deleted: true })], onChange });
    expect(a.highlights.map((h) => h.text)).toEqual(["small sound", "real test"]);
    await settle();
    expect(onChange).toHaveBeenCalled();
    const list = onChange.mock.calls.at(-1)![0] as Highlight[];
    expect(list.map((h) => h.text)).toEqual(["small sound", "real test"]);
    expect("_pos" in list[0]).toBe(false);
  });

  it("add, update and remove each fire onHighlightsChange with one operation", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange, settings: { colors: ["blue", "pink"] } });
    const anchor = a.anchorFrom(a.rangeAt(...((): [number, number] => { const s = a.text().indexOf("Medieval"); return [s, s + 16]; })())!)!;
    expect(anchor.text).toBe("Medieval scribes");
    expect(anchor.section).toBe("The margin was the first interface");

    const h = a.add(anchor);
    let [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op.type).toBe("add");
    expect(op.highlight).toMatchObject({ id: h.id, docId: "doc1", color: "blue", text: "Medieval scribes", deleted: false });
    expect(op.highlight.updatedAt).toBeGreaterThan(0);
    expect(list).toHaveLength(1);

    a.update(h.id, { note: "Cold monks" });
    [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op).toMatchObject({ type: "update", highlight: { id: h.id, note: "Cold monks" } });

    a.remove(h.id);
    [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op).toMatchObject({ type: "remove", highlight: { id: h.id, deleted: true } });
    expect(list).toHaveLength(0);
    expect(a.highlights).toHaveLength(0);
  });

  it("a toolbar colour turns the selection into a highlight; the same words again change its colour", async () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange });
    const sel = window.getSelection()!;
    const pick = (text: string) => { const s = a.text().indexOf(text); sel.removeAllRanges(); sel.addRange(a.rangeAt(s, s + text.length)!); };
    pick("printing press");
    (document.querySelector('.kit-toolbar [data-color="mint"]') as HTMLButtonElement).click();
    expect(onHighlightsChange).toHaveBeenCalledTimes(1);
    expect(onHighlightsChange.mock.calls[0][1]).toMatchObject({ type: "add", highlight: { color: "mint", text: "printing press" } });
    expect(sel.isCollapsed).toBe(true);

    pick("printing press");
    (document.querySelector('.kit-toolbar [data-color="purple"]') as HTMLButtonElement).click();
    expect(onHighlightsChange.mock.calls[1][1]).toMatchObject({ type: "update", highlight: { color: "purple" } });
    expect(a.highlights).toHaveLength(1);
  });

  it("finds a passage again by its words when the offsets have moved", () => {
    const h = hl("printing press");
    const a = mount({ highlights: [{ ...h, start: h.start + 7, end: h.end + 7 }] });
    const r = a.rangeOf(a.highlights[0])!;
    expect(r.toString()).toBe("printing press");
  });

  it("setHighlights repaints with the new list", () => {
    const reg = installHighlightAPI();
    const onChange = vi.fn();
    const a = mount({ highlights: [hl("small sound")], onChange });
    const ranges = (name: string) => (reg.get(name) as FakeHighlight | undefined)?.ranges.map((r) => r.toString()) ?? [];
    expect(ranges("kit-yellow")).toEqual(["small sound"]);
    expect(ranges("kit-blue")).toEqual([]);

    a.setHighlights([hl("small sound", { deleted: true }), hl("real test", { color: "blue", note: "Yes" })]);
    expect(ranges("kit-yellow")).toEqual([]);
    expect(ranges("kit-blue")).toEqual(["real test"]);
    expect(ranges("kit-note")).toEqual(["real test"]);
    expect(onChange.mock.calls.at(-1)![0].map((h: Highlight) => h.text)).toEqual(["real test"]);

    a.destroy();
    api = null;
    expect([...reg.keys()].filter((k) => k.startsWith("kit-"))).toEqual([]);
  });

  it("keeps a change made here on screen until the store sends it back", () => {
    const a = mount();
    const s = a.text().indexOf("photocopier");
    const h = a.add(a.anchorFrom(a.rangeAt(s, s + 11)!)!);
    a.setHighlights([]); // an older list (the save hasn't landed yet)
    expect(a.highlights.map((x) => x.id)).toEqual([h.id]);
    a.setHighlights([{ ...a.get(h.id)!, updatedAt: h.updatedAt + 5 }]); // saved
    expect(a.highlights).toHaveLength(1);
    a.setHighlights([]); // then removed on another device
    expect(a.highlights).toHaveLength(0);
  });

  it("writes Markdown in reading order under each section", () => {
    const a = mount({ highlights: [hl("real test", { section: "Coming back", note: "Fourth visit" }), hl("small sound")] });
    const md = a.markdown({ title: "The Long Way", author: "Mara", source: "Sample", goal: "Find features" });
    expect(md).toContain("# The Long Way");
    expect(md).toContain("**Reading goal:** Find features");
    expect(md.indexOf("> small sound")).toBeLessThan(md.indexOf("> real test"));
    expect(md).toContain("## Coming back\n\n> real test\n\nFourth visit");
  });

  it("setSettings changes the toolbar's colours", () => {
    const a = mount();
    a.setSettings({ colors: ["coral", "lime"] });
    const ids = [...document.querySelectorAll<HTMLElement>(".kit-toolbar [data-color]")].map((b) => b.dataset.color);
    expect(ids).toEqual(["coral", "lime"]);
    expect(a.colors()).toEqual(["coral", "lime"]);
  });
});

describe("selection menu", () => {
  const bar = () => document.querySelector<HTMLElement>(".kit-toolbar")!;
  const btn = (act: string) => bar().querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
  const shown = () => [...bar().querySelectorAll<HTMLButtonElement>("button")].filter((b) => !b.closest("[hidden]"));
  const labels = () => shown().map((b) => b.textContent);
  const isOpen = () => bar().classList.contains("is-open");
  const moreOpen = () => btn("more").getAttribute("aria-expanded") === "true" && !bar().querySelector<HTMLElement>(".kit-extra")!.hidden;
  /** Selects text and waits for the toolbar, the way a selection made on the page does. */
  async function select(text: string, wait = 220) {
    const s = api!.text().indexOf(text);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(api!.rangeAt(s, s + text.length)!);
    document.dispatchEvent(new Event("selectionchange"));
    await settle(wait);
  }
  function touch(target: Element, type: string, x = 5, y = 5) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const at = [{ clientX: x, clientY: y }];
    Object.assign(e, { touches: type === "touchend" ? [] : at, changedTouches: at });
    target.dispatchEvent(e);
    return e;
  }
  const all = () => ({
    onMeaning: vi.fn(async () => ({ ok: true as const, meaning: "", word: null })),
    onAsk: vi.fn(), onSearch: vi.fn(), onToNotepad: vi.fn(), onSendToNote: vi.fn(), onChart: vi.fn(), onHighlightsChange: vi.fn(),
  });

  it("shows only Meaning, Highlight, Note and More at first", async () => {
    mount(all());
    await select("printing press");
    expect(isOpen()).toBe(true);
    expect(labels()).toEqual(["Meaning", "Highlight", "Note", "More"]);
    expect(moreOpen()).toBe(false);
  });

  it("hides Meaning when nothing handles it", async () => {
    mount();
    await select("printing press");
    expect(labels()).toEqual(["Highlight", "Note", "More"]);
  });

  it("More shows everything else with a visible label, as buttons the keyboard can reach", async () => {
    mount(all());
    await select("printing press");
    btn("more").click();
    expect(moreOpen()).toBe(true);
    // Each colour says what it means to the reader (Settings → Appearance).
    expect(labels().filter(Boolean)).toEqual(["Meaning", "Highlight", "Note", "More", "Important", "New", "Confusing", "Action", "Idea", "Word", "Ask AI", "To notepad", "Send to note…", "Search", "Listen", "Copy"]);
    expect(bar().querySelector(".kit-colors .kit-label")!.textContent).toBe("Colours");
    for (const b of shown()) {
      expect(b.tabIndex).toBe(0);
      expect(b.getAttribute("aria-label") || b.textContent).toBeTruthy();
      b.focus();
      expect(document.activeElement).toBe(b);
    }
  });

  it("Highlight uses the first chosen colour, like the H key", async () => {
    const o = all();
    const a = mount({ ...o, settings: { colors: ["pink", "blue"] } });
    await select("printing press");
    btn("highlight").click();
    expect(o.onHighlightsChange.mock.calls[0][1]).toMatchObject({ type: "add", highlight: { color: "pink", text: "printing press" } });
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(isOpen()).toBe(false);
    a.setSettings({ colors: ["lime"] });
    await select("paperback");
    btn("highlight").click();
    expect(o.onHighlightsChange.mock.calls[1][1]).toMatchObject({ type: "add", highlight: { color: "lime", text: "paperback" } });
  });

  it("More keeps the selection, places the menu again and closes on a second press", async () => {
    mount(all());
    await select("printing press");
    const measured = vi.spyOn(Range.prototype, "getBoundingClientRect");
    btn("more").click();
    expect(measured).toHaveBeenCalledTimes(1);
    expect(window.getSelection()!.toString()).toBe("printing press");
    expect(isOpen()).toBe(true);
    btn("more").click();
    expect(measured).toHaveBeenCalledTimes(2);
    expect(moreOpen()).toBe(false);
    expect(window.getSelection()!.toString()).toBe("printing press");
  });

  it("More stays open through the delayed refresh and closes for a new selection", async () => {
    mount(all());
    await select("printing press");
    btn("more").click();
    document.dispatchEvent(new Event("selectionchange"));
    await settle(220);
    expect(moreOpen()).toBe(true);
    await select("paperback");
    expect(isOpen()).toBe(true);
    expect(moreOpen()).toBe(false);
  });

  it("opens with More closed after the menu was closed, even for the same words", async () => {
    mount(all());
    await select("printing press");
    btn("more").click();
    api!.hideToolbar();
    await select("printing press");
    expect(isOpen()).toBe(true);
    expect(moreOpen()).toBe(false);
  });

  it("closing More takes the keyboard back to its button", async () => {
    mount(all());
    await select("printing press");
    btn("more").click();
    btn("copy").focus();
    await select("paperback");
    expect(document.activeElement).toBe(btn("more"));
  });

  it("every action under More still works", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      const o = all();
      const a = mount(o);
      const playFrom = vi.spyOn(a.narrator, "playAt").mockImplementation(() => {});
      const run = async (press: () => void) => {
        await select("printing press");
        btn("more").click();
        press();
        expect(isOpen()).toBe(false);
        expect(window.getSelection()!.isCollapsed).toBe(true);
      };
      await run(() => btn("ask").click());
      expect(o.onAsk.mock.calls[0][0]).toMatchObject({ text: "printing press" });
      await run(() => btn("search").click());
      expect(o.onSearch.mock.calls[0][0]).toMatchObject({ text: "printing press" });
      await run(() => btn("listen").click());
      expect(playFrom).toHaveBeenCalledTimes(1);
      await run(() => btn("copy").click());
      expect(writeText).toHaveBeenCalledWith("“printing press”\n— Mara, The Long Way");
      await run(() => btn("tonotepad").click());
      expect(o.onToNotepad.mock.calls[0][0]).toMatchObject({ text: "printing press" });
      await run(() => btn("sendnote").click());
      expect(o.onSendToNote.mock.calls[0][0]).toMatchObject({ text: "printing press" });
      await run(() => bar().querySelector<HTMLButtonElement>('[data-color="blue"]')!.click());
      expect(a.highlights.map((h) => h.color)).toEqual(["blue"]);
    } finally {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it("offers Chart under More only inside a table", async () => {
    root.insertAdjacentHTML("beforeend", "<table><tr><th>Year</th><th>Books</th></tr><tr><td>1936</td><td>12</td></tr></table>");
    const o = all();
    mount(o);
    await select("printing press");
    btn("more").click();
    expect(labels()).not.toContain("Chart");
    await select("1936");
    btn("more").click();
    expect(labels()).toContain("Chart");
    btn("chart").click();
    expect(o.onChart.mock.calls[0][0]).toMatchObject({ labels: ["1936"], series: [{ name: "Books", values: [12] }] });
  });

  it("works by touch: a tap runs once, even when a click follows, and keeps the selection for More", async () => {
    const o = all();
    mount(o);
    await select("printing press");
    const tap = (b: Element) => { expect(touch(b, "touchstart").defaultPrevented).toBe(true); touch(b, "touchend"); (b as HTMLElement).click(); };
    tap(btn("more").querySelector(".kit-label")!);
    expect(moreOpen()).toBe(true);
    expect(window.getSelection()!.toString()).toBe("printing press");
    // A menu taller than the window scrolls under the finger, and a tap on it still counts once.
    const tall = vi.spyOn(bar(), "scrollHeight", "get").mockReturnValue(500);
    expect(touch(btn("ask"), "touchstart").defaultPrevented).toBe(false);
    tall.mockRestore();
    // Sliding off a button is not a tap.
    touch(btn("ask"), "touchstart");
    touch(btn("ask"), "touchend", 60, 60);
    expect(o.onAsk).not.toHaveBeenCalled();
    tap(btn("ask"));
    expect(o.onAsk).toHaveBeenCalledTimes(1);
    await select("paperback");
    tap(btn("highlight"));
    expect(o.onHighlightsChange).toHaveBeenCalledTimes(1);
  });

  it("H, N and A still work, with More open or closed", async () => {
    const o = all();
    const a = mount(o);
    const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    await select("printing press");
    press("h");
    expect(a.highlights.map((h) => [h.text, h.color])).toEqual([["printing press", "yellow"]]);
    await select("paperback");
    btn("more").click();
    press("a");
    expect(o.onAsk.mock.calls[0][0]).toMatchObject({ text: "paperback" });
    await select("photocopier");
    btn("more").click();
    press("n");
    expect(document.querySelector(".kit-pop .kit-quote")!.textContent).toBe("“photocopier”");
  });
});

describe("meanings", () => {
  const card = () => document.querySelector<HTMLElement>(".kit-meaning");
  const said = () => card()?.querySelector(".kit-answer")?.textContent?.replace(/\s+/g, " ").trim();
  const x = (name: string) => card()!.querySelector<HTMLButtonElement>(`[data-x="${name}"]`)!;
  const word = (text: string, meaning = "A plain meaning.", extra: Partial<Highlight> = {}) => hl(text, { id: "w-" + text, lookup: { meaning, sentence: text }, ...extra });
  const saved = (s: MeaningAsk, meaning: string): MeaningAnswer => ({ ok: true, meaning, word: { ...hl(s.anchor.text), ...s.anchor, id: "new", lookup: { meaning, sentence: s.sentence } } });
  function pick(text: string) {
    const s = api!.text().indexOf(text), sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(api!.rangeAt(s, s + text.length)!);
  }
  function tapMeaning(text: string) {
    pick(text);
    document.querySelector<HTMLButtonElement>('.kit-toolbar [data-act="meaning"]')!.click();
  }
  /** Ranges measure as one box of this height at this place in the window. */
  function boxAt(top: number, left = 100, width = 60) {
    const b = { top, bottom: top + 20, left, right: left + width, width, height: 20 };
    Range.prototype.getBoundingClientRect = () => b as DOMRect;
    Range.prototype.getClientRects = () => [b] as unknown as DOMRectList;
  }
  /** Taps the article where the caret would land at this offset. */
  async function tapAt(offset: number, x = 110, y = 110) {
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = () => { const r = api!.rangeAt(offset, offset + 1)!; return { offsetNode: r.startContainer, offset: r.startOffset }; };
    try {
      para(0).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      para(0).dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: x, clientY: y }));
      await settle();
    } finally { delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint; }
  }

  it("shows that it's looking, then the meaning as plain text, with a link to My Words", async () => {
    let answer!: (a: MeaningAnswer) => void;
    const onMeaning = vi.fn((_: MeaningAsk) => new Promise<MeaningAnswer>((r) => { answer = r; }));
    const a = mount({ onMeaning });
    tapMeaning("printing press");
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(card()!.querySelector(".kit-asked")!.textContent).toBe("printing press");
    expect(said()).toBe("Finding the meaning…");
    expect(card()!.querySelector("textarea, input")).toBeNull();
    const ask = onMeaning.mock.calls[0][0];
    expect(ask).toEqual({
      anchor: a.anchorFrom(a.rangeAt(ask.anchor.start, ask.anchor.end)!),
      sentence: "That habit survived the printing press, the paperback and the photocopier.",
      paragraph: "That habit survived the printing press, the paperback and the photocopier.",
    });
    answer(saved(ask, "A machine <img src=x onerror=alert(1)> that prints books."));
    await settle();
    expect(card()!.querySelector("img")).toBeNull();
    expect(said()).toBe("A machine <img src=x onerror=alert(1)> that prints books. Written by AI. It can be wrong. Saved to My WordsRemove");
    expect(card()!.querySelector("a")!.getAttribute("href")).toBe("#/notes?view=words");
  });

  it("shows a problem in plain text, with Try again or Open Settings where that helps", async () => {
    const answers: MeaningAnswer[] = [
      { ok: false, code: "network", message: "Couldn’t reach the AI.", retry: true },
      { ok: false, code: "off", message: "AI is <b>off</b>.", retry: false },
      { ok: false, code: "too-long", message: "Use Ask AI under More.", retry: false },
    ];
    const onMeaning = vi.fn(async (_: MeaningAsk) => answers.shift()!);
    mount({ onMeaning });
    tapMeaning("printing press");
    await settle();
    expect(said()).toBe("Couldn’t reach the AI. Try again");
    x("retry").click();
    expect(said()).toBe("Finding the meaning…");
    await settle();
    expect(onMeaning).toHaveBeenCalledTimes(2);
    expect(onMeaning.mock.calls[1][0]).toEqual(onMeaning.mock.calls[0][0]);
    expect(said()).toBe("AI is <b>off</b>. Open Settings");
    expect(card()!.querySelector("a")!.getAttribute("href")).toBe("#/settings?section=ai");
    tapMeaning("paperback");
    await settle();
    expect(said()).toBe("Use Ask AI under More.");
    expect(card()!.querySelector("a, button")).toBeNull();
  });

  it("says so when the word couldn't be saved, or when the lookup itself breaks", async () => {
    const onMeaning = vi.fn(async (_: MeaningAsk): Promise<MeaningAnswer> => ({ ok: true, meaning: "Cheap book.", word: null }));
    mount({ onMeaning });
    tapMeaning("paperback");
    await settle();
    expect(said()).toBe("Cheap book. Written by AI. It can be wrong. This word wasn’t saved.");
    onMeaning.mockRejectedValueOnce(new Error("boom"));
    tapMeaning("photocopier");
    await settle();
    expect(said()).toContain("Couldn’t find the meaning.");
    expect(x("retry")).not.toBeNull();
  });

  it("opens a saved word without asking, also when it's selected with a comma or quote marks", async () => {
    root.querySelectorAll("p")[1].textContent = "He said “be candid,” and left.";
    const onMeaning = vi.fn();
    mount({ onMeaning, words: [word("candid", "Honest."), word("printing press", "A machine.")] });
    for (const text of ["candid", "candid,”", " candid,"]) {
      tapMeaning(text);
      expect(card()!.querySelector(".kit-asked")!.textContent).toBe("candid");
      expect(said()).toContain("Honest.");
      api!.closePopover();
    }
    tapMeaning("printing press,");
    expect(said()).toContain("A machine.");
    expect(onMeaning).not.toHaveBeenCalled();
  });

  it("trims punctuation for Meaning only, and keeps a selection that is nothing else", async () => {
    root.querySelectorAll("p")[1].textContent = "(“Don’t be a well-to-do fool!”) … he said.";
    const onMeaning = vi.fn(async (_: MeaningAsk): Promise<MeaningAnswer> => ({ ok: true, meaning: "x", word: null }));
    const a = mount({ onMeaning });
    tapMeaning("(“Don’t be a well-to-do fool!”)");
    tapMeaning("…");
    expect(onMeaning.mock.calls.map((c) => c[0].anchor.text)).toEqual(["Don’t be a well-to-do fool", "…"]);
    const { anchor } = onMeaning.mock.calls[0][0];
    expect(a.text().slice(anchor.start, anchor.end)).toBe(anchor.text);
    expect(anchor.prefix.endsWith("(“")).toBe(true);
    pick("fool!”");
    document.querySelector<HTMLButtonElement>('.kit-toolbar [data-act="highlight"]')!.click();
    expect(a.highlights[0].text).toBe("fool!”");
  });

  it("ignores an answer that comes after the card was closed", async () => {
    let answer!: (a: MeaningAnswer) => void;
    const onMeaning = vi.fn((_: MeaningAsk) => new Promise<MeaningAnswer>((r) => { answer = r; }));
    const a = mount({ onMeaning, words: [word("small sound", "A quiet noise.")] });
    tapMeaning("printing press");
    a.closePopover();
    tapMeaning("small sound");
    answer(saved(onMeaning.mock.calls[0][0], "Late."));
    await settle();
    expect(said()).toContain("A quiet noise.");
  });

  it("moves the card when the answer arrives only if the word is still on screen", async () => {
    let answer!: (a: MeaningAnswer) => void;
    const onMeaning = vi.fn((_: MeaningAsk) => new Promise<MeaningAnswer>((r) => { answer = r; }));
    mount({ onMeaning });
    for (const [scrolledTo, moves] of [[300, true], [-60, false], [window.innerHeight + 5, false]] as const) {
      boxAt(100);
      tapMeaning("printing press");
      const before = card()!.style.top;
      boxAt(scrolledTo);
      answer(saved(onMeaning.mock.calls.at(-1)![0], "A machine."));
      await settle();
      expect(said()).toContain("A machine.");
      expect(card()!.style.top !== before).toBe(moves);
    }
  });

  it("keeps the card on screen for a word near the bottom", () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
    mount({ words: [word("small sound")], onMeaning: vi.fn() });
    boxAt(window.innerHeight - 30);
    tapMeaning("small sound");
    const top = parseFloat(card()!.style.top);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + 200).toBeLessThanOrEqual(window.innerHeight - 8);
  });

  it("Remove takes the word away at once and Undo brings all of it back", async () => {
    const onWordsChange = vi.fn(), w = word("printing press", "A machine.");
    const a = mount({ words: [w], onWordsChange, onMeaning: vi.fn() });
    tapMeaning("printing press");
    x("remove").click();
    expect(card()).toBeNull();
    expect(a.words).toEqual([]);
    a.setWords([w]); // the list from before the save landed
    expect(a.words).toEqual([]);
    const toastEl = document.querySelector(".kit-toast")!;
    expect(toastEl.textContent).toContain("Word removed");
    toastEl.querySelector("button")!.click();
    expect(a.words.map((v) => v.id)).toEqual([w.id]);
    a.setWords([]); // the removal lands first
    expect(a.words.map((v) => v.id)).toEqual([w.id]);
    const back = onWordsChange.mock.calls[1][0].highlight;
    expect(onWordsChange.mock.calls.map((c) => c[0].type)).toEqual(["remove", "add"]);
    expect(back).toMatchObject({ id: w.id, lookup: w.lookup, deleted: false });
    expect("_pos" in back).toBe(false);
    a.setWords([{ ...back, updatedAt: back.updatedAt + 1 }]); // then Undo
    a.setWords([]); // removed on another device
    expect(a.words).toEqual([]);
  });

  it("the undo key takes back the removal of a word, not an older highlight", () => {
    const onWordsChange = vi.fn(), w = word("printing press", "A machine.");
    const a = mount({ words: [w], onWordsChange, onMeaning: vi.fn() });
    a.add(a.anchorFrom(a.rangeAt(a.text().indexOf("paperback"), a.text().indexOf("paperback") + 9)!)!);
    tapMeaning("printing press");
    x("remove").click();
    a.run("undo");
    expect(a.words.map((v) => v.id)).toEqual([w.id]);
    expect(a.highlights.map((h) => h.text)).toEqual(["paperback"]);
    expect(document.querySelector(".kit-toast")!.textContent).toBe("Word restored");
    a.run("redo");
    expect(a.words).toEqual([]);
    expect(document.querySelector(".kit-toast")!.textContent).toBe("Word removed");
    a.run("undo");
    a.run("undo");
    expect(a.highlights).toEqual([]);
    expect(a.words).toHaveLength(1);
  });

  it("writes formulas out in what it sends, saves and shows", async () => {
    root.querySelectorAll("p")[1].innerHTML = "Rest well. Take <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> of the pill daily, because <math><msup><mi>x</mi><mn>2</mn></msup></math> grows quickly. Then stop.";
    const onMeaning = vi.fn(async (_: MeaningAsk): Promise<MeaningAnswer> => ({ ok: true, meaning: "x", word: null }));
    const a = mount({ onMeaning });
    const from = a.text().indexOf("Take"), to = a.text().indexOf(" of the");
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(a.rangeAt(from, to)!);
    document.querySelector<HTMLButtonElement>('.kit-toolbar [data-act="meaning"]')!.click();
    const said = "Take 1/2 of the pill daily, because x² grows quickly.";
    expect(onMeaning.mock.calls[0][0].sentence).toBe(said);
    expect(onMeaning.mock.calls[0][0].paragraph).toBe(`Rest well. ${said} Then stop.`);
    expect(card()!.querySelector(".kit-asked")!.textContent).toBe("Take 1/2");
    api!.closePopover();
    // Words after a formula still find their own sentence.
    tapMeaning("stop");
    expect(onMeaning.mock.calls[1][0].sentence).toBe("Then stop.");
  });

  it("scrollTo finds highlights and words, and says when the place is gone", () => {
    const a = mount({ highlights: [hl("real test", { id: "h" })], words: [word("small sound", "x", { id: "w" }), word("gone", "x", { id: "g", start: 0, end: 4, text: "nowhere" })] });
    expect(a.scrollTo("h")).toBe(true);
    expect(a.scrollTo("w")).toBe(true);
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(a.scrollTo("g")).toBe(false);
    expect(a.scrollTo("never")).toBe(false);
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
  });

  it("keeps words out of highlights and underlines only the place each was read", () => {
    const reg = installHighlightAPI();
    const onChange = vi.fn();
    const a = mount({ highlights: [hl("real test")], words: [word("small sound"), word("gone", "x", { start: 0, end: 4, text: "nowhere" })], onChange });
    const ranges = (name: string) => (reg.get(name) as FakeHighlight | undefined)?.ranges.map((r) => r.toString());
    expect(ranges("kit-meaning")).toEqual(["small sound"]);
    expect(ranges("kit-yellow")).toEqual(["real test"]);
    expect(a.highlights.map((h) => h.text)).toEqual(["real test"]);
    expect(a.markdown()).not.toContain("small sound");
    onChange.mockClear();
    a.setWords([word("paperback")]);
    expect(ranges("kit-meaning")).toEqual(["paperback"]);
    expect(onChange).not.toHaveBeenCalled();
    a.destroy();
    api = null;
    expect([...reg.keys()].filter((k) => k.startsWith("kit-"))).toEqual([]);
  });

  it("tapping opens the word inside a highlighted line, the highlight elsewhere, and the word on a tie", async () => {
    boxAt(100);
    const line = "That habit survived the printing press";
    const a = mount({ highlights: [hl(line), hl("small sound")], words: [word("printing", "Putting ink on paper."), word("small sound", "A quiet noise.")] });
    const at = (t: string) => a.text().indexOf(t);
    await tapAt(at("printing") + 3);
    expect(said()).toContain("Putting ink on paper.");
    await tapAt(at("printing") + 8); // just past its last letter
    expect(said()).toContain("Putting ink on paper.");
    await tapAt(at("habit"));
    expect(document.querySelector(".kit-pop")!.getAttribute("aria-label")).toBe("Highlight");
    await tapAt(at("small"));
    expect(said()).toContain("A quiet noise.");
    // The empty space after the end of a line reads as the same spot, but isn't on the word.
    await tapAt(at("small sound") + 11, 400);
    expect(document.querySelector(".kit-pop")).toBeNull();
  });

  /** A finger at this spot of the page. */
  const finger = (type: string, target: Element = para(0)) =>
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 110, clientY: 110 }), { pointerType: "touch" }));

  it("the tap that opens a saved word's card can't also press what comes up under the finger", async () => {
    boxAt(100);
    const onWordsChange = vi.fn();
    const a = mount({ words: [word("small sound", "A quiet noise.")], onWordsChange, onMeaning: vi.fn() });
    await tapAt(a.text().indexOf("small sound") + 2);
    const click = (target: Element) => { const e = new MouseEvent("click", { bubbles: true, cancelable: true }); target.dispatchEvent(e); return e; };
    expect(click(card()!.querySelector("a")!).defaultPrevented).toBe(true);
    click(x("remove"));
    expect(onWordsChange).not.toHaveBeenCalled();
    expect(card()).not.toBeNull();
    // A moment later the buttons work.
    await settle(520);
    expect(click(card()!.querySelector("a")!).defaultPrevented).toBe(false);
    click(x("remove"));
    expect(onWordsChange).toHaveBeenCalledTimes(1);
  });

  it("scrolling by touch while waiting keeps the card, and a tap outside closes it", async () => {
    let answer!: (a: MeaningAnswer) => void;
    const onMeaning = vi.fn((_: MeaningAsk) => new Promise<MeaningAnswer>((r) => { answer = r; }));
    mount({ onMeaning });
    tapMeaning("printing press");
    finger("pointerdown");
    finger("pointercancel"); // the browser took the finger over for a scroll
    answer(saved(onMeaning.mock.calls[0][0], "A machine."));
    await settle();
    expect(said()).toContain("A machine.");
    finger("pointerdown", card()!); finger("pointerup", card()!);
    expect(card()).not.toBeNull();
    finger("pointerdown"); finger("pointerup");
    expect(card()).toBeNull();
  });

  it("shows a note of your own on a saved word, as plain text", () => {
    mount({ words: [word("small sound", "A quiet noise.", { note: "My <b>own</b> thought" }), word("paperback")], onMeaning: vi.fn() });
    tapMeaning("small sound");
    expect(card()!.querySelector(".kit-own")!.textContent).toBe("My <b>own</b> thought");
    tapMeaning("paperback");
    expect(card()!.querySelector(".kit-own")).toBeNull();
  });

  it("Esc closes only the card, then only More, then does what it did before", async () => {
    const onEscape = vi.fn();
    mount({ onEscape, words: [word("small sound")], onMeaning: vi.fn() });
    const esc = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    tapMeaning("small sound");
    esc();
    expect(card()).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    pick("printing press");
    document.dispatchEvent(new Event("selectionchange"));
    await settle(220);
    const bar = document.querySelector<HTMLElement>(".kit-toolbar")!, extra = bar.querySelector<HTMLElement>(".kit-extra")!;
    bar.querySelector<HTMLButtonElement>('[data-act="more"]')!.click();
    expect(extra.hidden).toBe(false);
    esc();
    expect(extra.hidden).toBe(true);
    expect(bar.classList.contains("is-open")).toBe(true);
    expect(onEscape).not.toHaveBeenCalled();
    esc();
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  describe("the sentence", () => {
    function sentence(html: string, text: string) {
      root.innerHTML = html;
      const onMeaning = vi.fn(async (_: MeaningAsk): Promise<MeaningAnswer> => ({ ok: true, meaning: "x", word: null }));
      mount({ onMeaning });
      tapMeaning(text);
      return onMeaning.mock.calls[0][0];
    }
    it("keeps Mr. and Dr. with their names, and line breaks out", () => {
      const s = sentence("<p>It rained. Mr. Carnegie\n   met Dr. Smith. They talked.</p><p>Next.</p>", "met");
      expect(s.sentence).toBe("Mr. Carnegie met Dr. Smith.");
      expect(s.paragraph).toBe("It rained. Mr. Carnegie met Dr. Smith. They talked.");
    });
    it("never runs into the next paragraph or a nested list", () => {
      expect(sentence("<p>No full stop here</p><p>Next one.</p>", "stop")).toMatchObject({ sentence: "No full stop here", paragraph: "No full stop here" });
      api!.destroy();
      expect(sentence("<ul><li>Outer words<ul><li>Inner words</li></ul></li></ul>", "Outer").sentence).toBe("Outer words");
    });
    it("takes every sentence a selection touches", () => {
      expect(sentence("<p>One. Two is here. Three is too. Four.</p>", "here. Three").sentence).toBe("Two is here. Three is too.");
    });
    it("uses the selection itself across paragraphs, readable", () => {
      expect(sentence("<p>It ended here.</p><p>Then it began again.</p>", "ended here.Then it")).toMatchObject({ sentence: "ended here. Then it", paragraph: "ended here. Then it" });
    });
    it("puts a space where a line break separates two lines", () => {
      const poem = { sentence: "Roses are red Violets are blue Sugar is sweet", paragraph: "Roses are red Violets are blue Sugar is sweet" };
      const html = "<p>Roses are red<br>Violets are <i>blu</i>e<br/><b>Sugar</b> is sweet</p>";
      for (const words of ["Roses", "Violets", "sweet", "redViolets"]) { expect(sentence(html, words)).toMatchObject(poem); api!.destroy(); }
      // The added spaces don't shift which sentence the words are in.
      expect(sentence("<p>One<br>two<br>three. Four is here. Five.</p>", "Four").sentence).toBe("Four is here.");
      api!.destroy();
      expect(sentence("<p>One<br>two<br>three. Four is here.<br>Five.</p>", "here.").sentence).toBe("Four is here.");
      api!.destroy();
      expect(sentence("<p>First line<br>ends here.</p><p>Then more.</p>", "lineends here.Then")).toMatchObject({ sentence: "line ends here. Then" });
    });
    it("cuts a very long sentence around the words, between words", () => {
      const s = sentence(`<p>${"many words ".repeat(100)}candid ${"more words ".repeat(100)}end.</p>`, "candid").sentence;
      expect(s.length).toBeLessThanOrEqual(400);
      expect(s.length).toBeGreaterThan(300);
      expect(s).toMatch(/^(many|words) .* candid .* (more|words)$/);
    });
    it("still gives a usable one for text in no paragraph", () => {
      const s = sentence(`${"far away text ".repeat(40)}. He was candid with us. <p>Next paragraph.</p>`, "candid");
      expect(s.sentence).toBe("He was candid with us.");
      expect(s.paragraph).not.toContain("Next paragraph");
      expect(s.paragraph.length).toBeLessThan(300);
    });
  });
});

describe("position", () => {
  // Block i (p or h2) sits at page y = 1000 * i; a range measures at its paragraph's y.
  function layout() {
    root.querySelectorAll("p, h2").forEach((el, i) => ((el as HTMLElement).dataset.y = String(1000 * i)));
    Range.prototype.getClientRects = function (this: Range) {
      const el = (this.startContainer.nodeType === 3 ? this.startContainer.parentElement : this.startContainer) as HTMLElement;
      const y = Number(el.closest<HTMLElement>("[data-y]")?.dataset.y ?? 0);
      return [{ top: y - window.scrollY, bottom: y + 20, left: 0, right: 10, width: 10, height: 20 }] as unknown as DOMRectList;
    };
  }

  it("restores the saved offset to the right place on the page", async () => {
    layout();
    const a0 = mount();
    const o = a0.offsetOf(para(2).firstChild!, 0); // "That habit…", the 4th block: y = 3000
    a0.destroy();
    mount({ position: { offset: o, snippet: a0.text().slice(o, o + 40) } });
    await settle();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 3000 - 72);
  });

  it("finds the spot by its words when the text has shifted", async () => {
    layout();
    const a0 = mount();
    const o = a0.offsetOf(para(3).firstChild!, 0); // "The real test…", y = 5000
    const snippet = a0.text().slice(o, o + 40);
    a0.destroy();
    mount({ position: { offset: 3, snippet } });
    await settle();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 5000 - 72);
  });

  it("doesn't move when the spot is near the start", async () => {
    layout();
    mount({ position: { offset: 5, snippet: "" } });
    await settle();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("saves the line under the header as offset + snippet", () => {
    const a = mount();
    root.getBoundingClientRect = () => ({ top: -900, bottom: 3000, left: 0, right: 600, width: 600, height: 3900, x: 0, y: -900, toJSON() {} });
    const node = para(2).firstChild as Text;
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = () => ({ offsetNode: node, offset: 5 });
    try {
      const p = a.position();
      expect(p.offset).toBe(a.offsetOf(node, 5));
      expect(p.snippet).toBe(a.text().slice(p.offset, p.offset + 40));
      expect(p.snippet.startsWith("habit survived")).toBe(true);
    } finally {
      delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it("saves nothing of a passage that is read as help", async () => {
    const onPosition = vi.fn(), onProgress = vi.fn();
    const a = mount({ onPosition, onProgress });
    await settle();
    onPosition.mockClear(); onProgress.mockClear();
    const from = a.text().indexOf("small sound");
    a.narrator.playAt(from, from + 11);
    a.narrator.stop();
    expect([onPosition.mock.calls.length, onProgress.mock.calls.length]).toEqual([0, 0]);
    a.narrator.playAt(from);
    expect(onPosition).toHaveBeenCalled();
  });

  it("saves after scrolling stops, and a pending save on destroy", async () => {
    const onPosition = vi.fn(), onProgress = vi.fn();
    const a = mount({ onPosition, onProgress });
    await settle();
    window.dispatchEvent(new Event("scroll"));
    await settle(60); // a frame: progress, then the 300 ms save timer starts
    expect(onProgress).toHaveBeenCalled();
    expect(onPosition).not.toHaveBeenCalled();
    a.destroy();
    api = null;
    expect(onPosition).toHaveBeenCalledTimes(1);
    expect(onPosition.mock.calls[0][0]).toEqual(expect.objectContaining({ offset: expect.any(Number), snippet: expect.any(String), progress: expect.any(Number) }));
  });
});

describe("keys", () => {
  it("Esc calls onEscape; F calls onToggleFocus; typing in a field does neither", () => {
    const onEscape = vi.fn(), onToggleFocus = vi.fn();
    mount({ onEscape, onToggleFocus });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
    const ta = document.createElement("textarea");
    document.body.append(ta);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onToggleFocus).toHaveBeenCalledTimes(1);
  });

  it("an open window or menu keeps the keys to itself, except Esc", () => {
    const onEscape = vi.fn(), onToggleFocus = vi.fn();
    mount({ onEscape, onToggleFocus });
    for (const open of ['<div role="dialog" aria-modal="true"></div>', '<div role="menu"></div>']) {
      const box = document.createElement("div");
      box.innerHTML = open;
      document.body.append(box);
      press("f");
      box.remove();
    }
    expect(onToggleFocus).not.toHaveBeenCalled();
    // One that is closed stays in the page as inert, and the card of reading settings isn't over the page.
    const closed = document.createElement("div");
    closed.innerHTML = '<div role="dialog" aria-modal="true" inert></div><div role="dialog"></div>';
    document.body.append(closed);
    press("f");
    expect(onToggleFocus).toHaveBeenCalledTimes(1);
    closed.remove();
  });

  it("nothing acts behind the window of a highlight, and Esc closes it", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange, highlights: [hl("small sound")] });
    a.openHighlight(a.highlights[0].id);
    select("paperback");
    press("m");
    press("1");
    expect(onHighlightsChange).not.toHaveBeenCalled();
    press("Escape");
    expect(document.querySelector(".kit-pop")).toBeNull();
  });

  it("puts the cursor in the note of a highlight that was clicked with a mouse", () => {
    const a = mount({ highlights: [hl("small sound", { note: "Old" })] });
    a.openHighlight(a.highlights[0].id);
    const ta = document.querySelector<HTMLTextAreaElement>(".kit-pop textarea")!;
    expect([document.activeElement === ta, ta.selectionStart]).toEqual([true, 3]);
    a.closePopover();
    document.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }));
    a.openHighlight(a.highlights[0].id);
    expect(document.activeElement).not.toBe(document.querySelector(".kit-pop textarea"));
  });

  it("a note being typed is kept when the reader closes", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange });
    const s = a.text().indexOf("paperback");
    a.openNote(a.anchorFrom(a.rangeAt(s, s + 9)!)!);
    (document.querySelector(".kit-pop textarea") as HTMLTextAreaElement).value = "Draft thought";
    a.destroy();
    api = null;
    expect(onHighlightsChange).toHaveBeenCalledTimes(1);
    expect(onHighlightsChange.mock.calls[0][1]).toMatchObject({ type: "add", highlight: { text: "paperback", note: "Draft thought" } });
  });
});

describe("colours", () => {
  it("keeps one to six known colours", () => {
    expect(validColors(undefined)).toEqual(["yellow", "blue", "coral", "mint", "purple", "orange"]);
    expect(validColors(["green", "nope", "blue"])).toEqual(["mint", "blue"]);
    expect(toggleColor(["yellow"], "yellow")).toEqual({ error: "Keep at least one colour" });
    expect(toggleColor(["yellow", "mint", "blue", "pink", "purple", "coral"], "lime").error).toMatch(/up to 6/);
    expect(toggleColor(["yellow"], "lime")).toEqual({ colors: ["yellow", "lime"] });
  });
});

describe("highlight popover", () => {
  it("never puts a hostile colour into the page (ignored, and escaped if it ever got through)", () => {
    const evil = `"><img src=x onerror="window.__pwned=1">`;
    const a = mount({ highlights: [hl("real test", { color: evil }), hl("small sound", { color: "constructor" })] });
    for (const h of a.highlights) {
      a.openHighlight(h.id);
      const pop = document.querySelector(".kit-pop")!;
      expect(pop).not.toBeNull();
      expect(pop.querySelector("img")).toBeNull();
      expect(pop.innerHTML).not.toContain("onerror");
      expect([...pop.querySelectorAll<HTMLElement>("[data-c]")].map((b) => b.dataset.c)).toEqual(a.colors());
      a.closePopover();
    }
  });

  it("Esc inside the popover's textarea closes it and keeps the typed note", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ highlights: [hl("real test")], onHighlightsChange });
    a.openHighlight(a.highlights[0].id);
    const ta = document.querySelector(".kit-pop textarea") as HTMLTextAreaElement;
    ta.value = "Kept thought";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".kit-pop")).toBeNull();
    expect(onHighlightsChange.mock.calls.at(-1)![1]).toMatchObject({ type: "update", highlight: { note: "Kept thought" } });
  });
});

/** Selects the first place these words are at. */
function select(text: string) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n: Node | null; (n = w.nextNode());) {
    const at = (n as Text).data.indexOf(text);
    if (at < 0) continue;
    const r = document.createRange();
    r.setStart(n, at); r.setEnd(n, at + text.length);
    const sel = window.getSelection()!;
    sel.removeAllRanges(); sel.addRange(r);
    return;
  }
  throw new Error("not in the article: " + text);
}
const press = (key: string, more: KeyboardEventInit = {}) => { const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }); document.body.dispatchEvent(e); return e; };

describe("undo and redo", () => {
  it("takes back an added, changed and removed highlight one by one, and makes the changes again", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange });
    select("small sound");
    const h = a.add(a.anchorFrom(window.getSelection()!.getRangeAt(0))!, { color: "blue" });
    a.update(h.id, { note: "Listen" });
    a.remove(h.id);
    expect(a.highlights).toHaveLength(0);

    expect(a.undo()).toBe("add"); // the removal
    expect(a.highlights[0]).toMatchObject({ id: h.id, color: "blue", note: "Listen", deleted: false });
    expect(a.undo()).toBe("update"); // the note
    expect(a.highlights[0].note).toBe("");
    expect(a.undo()).toBe("remove"); // the highlight itself
    expect(a.highlights).toHaveLength(0);
    expect(a.undo()).toBeNull();
    expect([a.canUndo(), a.canRedo()]).toEqual([false, true]);

    expect([a.redo(), a.redo(), a.redo(), a.redo()]).toEqual(["add", "update", "remove", null]);
    expect(a.highlights).toHaveLength(0);
    // Every step was handed over to be saved, one operation each.
    expect(onHighlightsChange.mock.calls.map((c) => c[1].type)).toEqual(["add", "update", "remove", "add", "update", "remove", "add", "update", "remove"]);
  });

  it("a new change ends what could be made again, and a highlight gone on another device is skipped", () => {
    const a = mount({ highlights: [hl("small sound"), hl("Medieval scribes")] });
    const [one, two] = a.highlights.map((h) => h.id);
    a.update(one, { color: "pink" });
    a.update(two, { color: "blue" });
    a.undo();
    expect(a.canRedo()).toBe(true);
    a.update(two, { color: "mint" });
    expect(a.canRedo()).toBe(false);
    a.setHighlights(a.highlights.filter((h) => h.id !== two).map((h) => ({ ...h })));
    expect(a.undo()).toBe("update"); // skips the change to the one that's gone
    expect(a.get(one)!.color).toBe("yellow");
  });

  it("works from the keyboard and says what it did", () => {
    const a = mount({ highlights: [hl("small sound")] });
    a.update(a.highlights[0].id, { color: "pink" });
    press("z", { ctrlKey: true });
    expect(a.highlights[0].color).toBe("yellow");
    expect(document.querySelector(".kit-toast")!.textContent).toBe("Change undone");
    press("z", { ctrlKey: true, shiftKey: true });
    expect(a.highlights[0].color).toBe("pink");
    press("z", { ctrlKey: true }); press("z", { ctrlKey: true });
    expect(document.querySelector(".kit-toast")!.textContent).toBe("Nothing to undo");
  });

  it("tells the rest of the reader who made a change", () => {
    const a = mount(), ops: string[] = [];
    const off = a.on("op", (o) => ops.push(`${o.by} ${o.type}`));
    select("small sound");
    a.add(a.anchorFrom(window.getSelection()!.getRangeAt(0))!);
    a.undo(); a.redo();
    off();
    a.undo();
    expect(ops).toEqual(["you add", "undo remove", "redo add"]);
  });
});

describe("the selection toolbar", () => {
  const settings = { colors: ["yellow", "blue", "coral"], meanings: { blue: { label: "Quote this", does: "none" } } } as unknown as CreateOptions["settings"];

  it("names every colour, in the person's own words where there are any", () => {
    mount({ settings });
    const chips = [...document.querySelectorAll<HTMLElement>(".kit-toolbar .kit-swatch")];
    expect(chips.map((c) => c.textContent)).toEqual(["Yellow", "Quote this", "Coral"]);
    expect(chips[1].getAttribute("aria-label")).toBe("Highlight Quote this (blue)");
  });

  it("runs buttons other parts of the reader added, from the toolbar, the popover and the keyboard", () => {
    const run = vi.fn();
    const a = mount({ highlights: [hl("small sound", { id: "one" })] });
    a.setActions([{ id: "explain", label: "Explain", icon: "bulb", run }, { id: "card", label: "Flashcard", icon: "cards", more: true, run }]);
    select("Medieval scribes");
    document.dispatchEvent(new Event("selectionchange"));
    expect(document.querySelector('.kit-toolbar [data-extra="main"] [data-act="explain"]')!.textContent).toBe("Explain");
    expect(document.querySelector('.kit-toolbar [data-extra="more"] [data-act="card"]')).not.toBeNull();
    press("e");
    expect(run.mock.calls[0][0]).toMatchObject({ text: "Medieval scribes", section: "The margin was the first interface" });
    expect(run.mock.calls[0][1]).toBeNull();
    a.openHighlight("one");
    (document.querySelector('.kit-pop [data-x="act:card"]') as HTMLButtonElement).click();
    expect(run.mock.calls[1][1]).toMatchObject({ id: "one" });
    expect(document.querySelector(".kit-pop")).toBeNull();
  });

  it("hands on the commands it doesn't do itself, and leaves the key alone when nothing takes it", () => {
    const onCommand = vi.fn((id: string) => id === "guide");
    mount({ onCommand: onCommand as unknown as CreateOptions["onCommand"] });
    expect(press("g").defaultPrevented).toBe(true);
    expect(press("s").defaultPrevented).toBe(false);
    expect(onCommand.mock.calls.map((c) => c[0])).toEqual(["guide", "spotlight"]);
    expect(press("x").defaultPrevented).toBe(false);
    expect(onCommand).toHaveBeenCalledTimes(2);
  });

  it("follows the person's own keys", () => {
    const onCommand = vi.fn(() => true);
    const a = mount({ onCommand, settings: { keys: { guide: "x" } } as unknown as CreateOptions["settings"] });
    press("x");
    expect(onCommand).toHaveBeenLastCalledWith("guide", undefined);
    a.setSettings({ keys: { guide: "y" } } as unknown as Parameters<KitApi["setSettings"]>[0]);
    press("x");
    expect(onCommand).toHaveBeenCalledTimes(1);
  });

  it("a number highlights the selected words in that colour", () => {
    const a = mount({ settings });
    select("small sound");
    press("2");
    expect(a.highlights.map((h) => [h.text, h.color])).toEqual([["small sound", "blue"]]);
  });
});

describe("places", () => {
  /** jsdom has no layout: 20px a character line by line, scrolled by scrollY. */
  function layOut() {
    let y = 0;
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
    vi.spyOn(window, "scrollTo").mockImplementation(((o: ScrollToOptions | number, top?: number) => { y = typeof o === "object" ? o.top ?? 0 : top ?? 0; }) as typeof window.scrollTo);
    const at = (offset: number) => offset * 20 - y;
    const box = (top: number, height = 18) => ({ top, bottom: top + height, height, left: 0, right: 300, width: 300, x: 0, y: top, toJSON() {} }) as DOMRect;
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) { return box(at(api!.offsetOf(this.startContainer, this.startOffset))); });
    Range.prototype.getClientRects = function (this: Range) { return [this.getBoundingClientRect()] as unknown as DOMRectList; };
    vi.spyOn(root, "getBoundingClientRect").mockImplementation(() => box(-y, (root.textContent || "").length * 20));
    const doc = document as unknown as { caretPositionFromPoint?: unknown };
    doc.caretPositionFromPoint = (_x: number, py: number) => {
      const r = api!.rangeAt(Math.max(0, Math.round((py + y) / 20)), Math.max(1, Math.round((py + y) / 20) + 1));
      return r && { offsetNode: r.startContainer, offset: r.startOffset };
    };
    return { y: () => y, off: () => { delete doc.caretPositionFromPoint; } };
  }

  it("lists the parts of the item, with what comes before the first heading", () => {
    const a = mount();
    expect(a.sections().map((x) => x.title)).toEqual(["Introduction", "The margin was the first interface", "Coming back"]);
    const [intro, margin] = a.sections();
    expect(a.text().slice(margin.start, margin.end)).toMatch(/^The margin was the first interface\s+Medieval/);
    expect(intro.end).toBe(margin.start);
  });

  it("remembers where a jump started: Back returns there and Forward goes again", () => {
    const page = layOut(), a = mount(), trails: number[][] = [];
    a.on("trail", (t) => trails.push([t.back, t.forward]));
    const far = a.sections()[2].start;
    expect(a.canGoBack()).toBe(false);
    expect(a.back()).toBe(false);
    a.goTo(far);
    const there = page.y();
    expect(there).toBeGreaterThan(1000);
    expect(a.back()).toBe(true);
    expect(page.y()).toBeLessThan(200);
    expect(a.forward()).toBe(true);
    expect(Math.abs(page.y() - there)).toBeLessThan(60);
    expect(trails).toEqual([[1, 0], [0, 1], [1, 0]]);
    page.off();
  });

  it("shows each place it goes to for the same time, however soon after the one before", () => {
    vi.useFakeTimers();
    try {
      const reg = installHighlightAPI(), a = mount(), at = a.text().indexOf("Medieval"), shown = () => { const h = reg.get("kit-flash"); return h ? String(h.ranges[0]) : null; };
      a.revealRange(1, 6);
      vi.advanceTimersByTime(400);
      expect(shown()).toBe("There");
      vi.advanceTimersByTime(600);
      a.revealRange(at, at + 8);
      vi.advanceTimersByTime(1200);
      expect(shown()).toBe("Medieval");
      vi.advanceTimersByTime(600);
      expect(shown()).toBe(null);
    } finally { vi.useRealTimers(); }
  });
  it("a short hop needs no way back", () => {
    const page = layOut(), a = mount();
    a.goTo(5);
    expect(a.canGoBack()).toBe(false);
    page.off();
  });

  it("keeps the words being read where they were when the page changes shape", () => {
    const page = layOut(), a = mount();
    window.scrollTo(0, 2000);
    const back = a.holdPlace();
    root.insertAdjacentHTML("afterbegin", "<p>" + "Twenty letters here. ".repeat(4) + "</p>"); // everything moves down
    back();
    expect(page.y()).toBe(2000 + 84 * 20);
    page.off();
  });

  describe("while the page finds its shape", () => {
    const taller = "<p>" + "Twenty letters here. ".repeat(4) + "</p>", MORE = 84 * 20; // (each letter is 20 pixels here)
    const scroll = (to: number) => { window.scrollTo(0, to); window.dispatchEvent(new Event("scroll")); };
    const turn = (width: number) => { vi.spyOn(window, "innerWidth", "get").mockReturnValue(width); window.dispatchEvent(new Event("resize")); };
    beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
    afterEach(() => { vi.useRealTimers(); });

    it("holds your place through a turned phone, also there and back", async () => {
      const page = layOut(), onPosition = vi.fn(); mount({ onPosition });
      scroll(2000);
      await vi.advanceTimersByTimeAsync(500);
      expect(onPosition).toHaveBeenCalledTimes(1);
      root.insertAdjacentHTML("afterbegin", taller); turn(400);
      expect(page.y()).toBe(2000 + MORE);
      window.dispatchEvent(new Event("scroll"));
      root.firstElementChild!.remove(); turn(900);
      expect(page.y()).toBe(2000);
      window.dispatchEvent(new Event("scroll"));
      await vi.advanceTimersByTimeAsync(500);
      expect(onPosition).toHaveBeenCalledTimes(1); // nobody read on, so there is nothing to save
      page.off();
    });

    it("holds it through a picture and a typeface that arrive late", async () => {
      const fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
      Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
      try {
        root.insertAdjacentHTML("beforeend", "<img>");
        const page = layOut(); mount();
        scroll(2000);
        await vi.advanceTimersByTimeAsync(500);
        root.insertAdjacentHTML("afterbegin", taller); root.querySelector("img")!.dispatchEvent(new Event("load"));
        expect(page.y()).toBe(2000 + MORE);
        root.insertAdjacentHTML("afterbegin", taller); fonts.dispatchEvent(new Event("loadingdone"));
        expect(page.y()).toBe(2000 + 2 * MORE);
        page.off();
      } finally { delete (document as { fonts?: unknown }).fonts; }
    });

    it("never pulls you back while you scroll or touch the page", async () => {
      root.insertAdjacentHTML("beforeend", "<img>");
      const page = layOut(); mount();
      scroll(2000);
      await vi.advanceTimersByTimeAsync(500);
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
        window.dispatchEvent(new Event(type));
        root.insertAdjacentHTML("afterbegin", taller); root.querySelector("img")!.dispatchEvent(new Event("load"));
        expect(page.y()).toBe(2000);
        await vi.advanceTimersByTimeAsync(500); // at rest again: held again
        root.firstElementChild!.remove(); root.querySelector("img")!.dispatchEvent(new Event("load"));
        expect(page.y()).toBe(2000 - MORE);
        scroll(2000);
        await vi.advanceTimersByTimeAsync(500);
      }
      page.off();
    });

    it("still holds them after a key, as before the browser's zoom", async () => {
      const page = layOut(); mount();
      scroll(2000);
      await vi.advanceTimersByTimeAsync(500);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "+" }));
      root.insertAdjacentHTML("afterbegin", taller); turn(400);
      expect(page.y()).toBe(2000 + MORE);
      page.off();
    });

    it("holds the sentence a guide marks when a picture above it arrives late", async () => {
      root.insertAdjacentHTML("beforeend", "<img>");
      const page = layOut(), a = mount();
      a.markedPlace = () => a.text().indexOf("That habit");
      scroll(a.text().indexOf("That habit") * 20 - 500);
      await vi.advanceTimersByTimeAsync(500);
      const before = page.y();
      para(1).insertAdjacentHTML("afterend", taller); root.querySelector("img")!.dispatchEvent(new Event("load"));
      expect(page.y()).toBe(before + MORE);
      page.off();
    });

    it("leaves the page to the keyboard: only another width moves the words", async () => {
      const page = layOut(); mount();
      scroll(2000);
      await vi.advanceTimersByTimeAsync(500);
      window.scrollTo(0, 2300); // the browser brings the text field into view
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("scroll"));
      expect(page.y()).toBe(2300);
      page.off();
    });
  });

  it("opens an item marked as not started at the beginning, whatever place it had", async () => {
    const page = layOut();
    expect(mount().restore({ offset: 150, snippet: "", progress: 0, restart: true })).toBe(false);
    await settle(60);
    expect(page.y()).toBe(0);
    page.off();
  });

  // Progress is only kept in steps of 1%: the first pages of a long book are read while it still says 0.
  it("opens a place saved by reading even while its share is still 0", async () => {
    root.insertAdjacentHTML("beforeend", `<p>${"A long book goes on and on. ".repeat(600)}</p>`);
    const page = layOut(), a = mount();
    expect(a.restore({ offset: 8000, snippet: "", progress: 0 })).toBe(true);
    await settle(60);
    expect(page.y()).toBeGreaterThan(8000 * 20 - 200);
    page.off();
  });

  it("counts the very bottom of the page as all of it, however tall the window is", async () => {
    const page = layOut(), a = mount(), tall = vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(3000);
    window.scrollTo(0, 3000 - window.innerHeight - 40);
    window.dispatchEvent(new Event("scroll"));
    await settle(60);
    expect(a.progress).toBeLessThan(1);
    window.scrollTo(0, 3000 - window.innerHeight);
    window.dispatchEvent(new Event("scroll"));
    await settle(60);
    expect(a.progress).toBe(1);
    tall.mockRestore();
    page.off();
  });

  it("measures the time left with the person's own speed", async () => {
    root.innerHTML = `<p>${"word ".repeat(2300)}</p>`;
    const onProgress = vi.fn(), a = mount({ onProgress });
    expect(a.totalMinutes).toBe(10);
    a.setPace(115);
    await settle();
    expect(a.totalMinutes).toBe(20);
    expect(onProgress).toHaveBeenCalled();
  });
});

describe("the place in the text when something lies over the page", () => {
  /** A sheet over the whole window: it is what the window shows at any point, with the paragraph somewhere under it. */
  function cover(page: Layout) {
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.textContent = "A sheet.";
    const open = (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint;
    Object.assign(document, {
      caretPositionFromPoint: () => ({ offsetNode: sheet.firstChild, offset: 0 }),
      elementsFromPoint: (_: number, y: number) => [sheet, ...[...root.querySelectorAll("p,h2")].filter((p) => { const r = p.getBoundingClientRect(); return r.top <= y && y < r.bottom; }), root, document.body],
    });
    return { sheet, page, away: () => { sheet.remove(); Object.assign(document, { caretPositionFromPoint: open }); } };
  }
  afterEach(() => { clearLayout(); delete (document as { elementsFromPoint?: unknown }).elementsFromPoint; });

  it("finds the same letter under it as without it", () => {
    const a = mount(), page = layOut(a), words = ["small sound", "sentence", "Medieval", "manuscripts", "paperback", "first visit."];
    const at = words.map((w) => page.point(w)), seen = at.map((p) => a.offsetAt(p.x, p.y)), over = cover(page);
    expect(seen).toEqual(words.map((w) => a.text().indexOf(w)));
    expect(at.map((p) => a.offsetAt(p.x, p.y))).toEqual(words.map(() => -1));
    expect(at.map((p) => a.textAt(p.x, p.y))).toEqual(seen);
    over.away();
    expect(at.map((p) => a.textAt(p.x, p.y))).toEqual(seen);
  });
  it("saves the line at the top as well, not the start of its paragraph", () => {
    root.insertAdjacentHTML("beforeend", "<p>A paragraph to scroll by.</p>".repeat(20));
    const onPosition = vi.fn(), a = mount({ onPosition }), page = layOut(a), habit = a.text().indexOf("the paperback");
    page.scroll(page.top(habit) - 72);
    const open = a.position();
    cover(page);
    expect(a.position()).toEqual(open);
    expect(a.position().offset).toBeGreaterThan(a.text().indexOf("That habit"));
    a.savePosition();
    expect(onPosition.mock.lastCall![0]).toMatchObject(open);
  });
});

describe("a pop-up near the foot of the window", () => {
  afterEach(() => vi.unstubAllGlobals());
  // A window 768 px high; the pop-up is 300.
  const openAt = (top: number, height = 300) => {
    vi.stubGlobal("innerHeight", 768);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height);
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue({ top, bottom: top + 20, left: 100, right: 200, width: 100, height: 20, x: 100, y: top, toJSON() {} });
    const a = mount({ highlights: [hl("small sound")] });
    a.openHighlight(a.highlights[0].id);
    return parseFloat((document.querySelector(".kit-pop") as HTMLElement).style.top);
  };
  it("stands under the words when there is room", () => expect(openAt(100)).toBe(132));
  it("goes above them when there is none below", () => expect(openAt(700)).toBe(390));
  it("stays in the window when it fits neither way", () => {
    expect(openAt(250, 700)).toBe(768 - 708);
  });
});

describe("a highlight over more than one paragraph, line or cell", () => {
  const PAGE = `<p>The paragraph ends here.</p>
<p>Two starts there,<br>and goes <em>on</em>.</p><ul><li>apples</li><li>pears</li></ul><table><tbody><tr><th>Year</th><th>Books</th></tr><tr><td>2020</td><td>12</td></tr></tbody></table>`;
  const anchor = (a: KitApi, from: string, to: string) => a.anchorFrom(a.rangeAt(a.text().indexOf(from), a.text().indexOf(to) + to.length)!)!;

  it("keeps the words with their breaks, and finds the passage as before", () => {
    root.innerHTML = PAGE;
    const a = mount();
    const all = anchor(a, "here.", "2020");
    expect(all.text).toBe(a.text().slice(all.start, all.end));
    expect(passageWords(all)).toBe("here.\nTwo starts there,\nand goes on.\napples\npears\nYear Books\n2020");
    const h = a.add(all);
    expect(a.rangeOf(h)!.toString()).toBe(all.text);
    expect(a.markdown({ title: "T" })).toContain("> here.  \n> Two starts there,  \n> and goes on.");
    expect(anchor(a, "goes", "on")).not.toHaveProperty("words");
  });

  it("gives them to a highlight made before, without saving it", () => {
    root.innerHTML = PAGE;
    const onHighlightsChange = vi.fn(), a = mount({ highlights: [hl("applespears")], onHighlightsChange });
    expect(passageWords(a.highlights[0])).toBe("apples\npears");
    expect(onHighlightsChange).not.toHaveBeenCalled();
  });

  it("passes over words that no longer belong to the text", () => {
    expect(passageWords({ text: "new words", words: "old\nwords" })).toBe("new words");
  });
});

describe("a highlight inside another one", () => {
  it("is drawn in its own colour only, and is the one a press opens", async () => {
    const reg = installHighlightAPI();
    const a = mount({ highlights: [hl("There is a small sound a pencil makes", { id: "out", color: "blue" }), hl("small sound", { id: "in" })] });
    const on = (c: string) => reg.get("kit-" + c)!.ranges.map(String);
    expect(on("blue")).toEqual(["There is a ", " a pencil makes"]);
    expect(on("yellow")).toEqual(["small sound"]);
    const node = para(0).firstChild!;
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = () => ({ offsetNode: node, offset: 13 });
    para(0).dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    await settle();
    delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    expect(document.querySelector<HTMLTextAreaElement>(".kit-pop")).not.toBeNull();
    (document.querySelector('.kit-pop [data-x="delete"]') as HTMLButtonElement).click();
    expect(a.highlights.map((h) => h.id)).toEqual(["out"]);
    expect(on("blue")).toEqual(["There is a small sound a pencil makes"]);
  });
});

describe("Undo after highlighting", () => {
  const buttons = () => [...document.querySelectorAll(".kit-toast button")].map((b) => b.textContent);
  const press = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(".kit-toast button")].find((b) => b.textContent === label)!.click();

  it("stays beside what the colour has to say, and takes the highlight back", () => {
    const a = mount(), edit = vi.fn(), at = a.text().indexOf("small sound");
    selectText(para(0), "small sound");
    a.run("highlight", { color: "yellow" });
    expect([a.highlights[0].start, buttons()]).toEqual([at, ["Undo"]]);
    a.toast("Flashcard made", false, { label: "Edit", run: edit });
    a.toast("Kept with your ideas");
    expect(buttons()).toEqual(["Undo"]);
    a.toast("Flashcard made", false, { label: "Edit", run: edit });
    expect(buttons()).toEqual(["Undo", "Edit"]);
    press("Undo");
    expect(a.highlights).toHaveLength(0);
    expect(buttons()).toEqual([]);
  });

  it("is gone when something else is said later, or the change was taken back with the keys", () => {
    vi.useFakeTimers();
    const a = mount();
    a.toast("Highlighted", false, { label: "Undo", stays: true, run: () => {} });
    vi.advanceTimersByTime(3500);
    a.toast("Marked as finished");
    expect(buttons()).toEqual([]);
    selectText(para(0), "small sound");
    a.run("highlight", { color: "yellow" });
    a.run("undo");
    expect(buttons()).toEqual([]);
    vi.useRealTimers();
  });
});

function selectText(el: Element, words: string) {
  const node = el.firstChild as Text, i = node.data.indexOf(words);
  window.getSelection()!.setBaseAndExtent(node, i, node, i + words.length);
}

describe("the number keys", () => {
  const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  it("do nothing once they are switched off", () => {
    const onCommand = vi.fn();
    const a = mount({ onCommand, settings: { keys: { digits: "" } } as never });
    press("1");
    expect(onCommand).not.toHaveBeenCalled();
    a.setSettings({ keys: {} } as never);
    press("1");
    expect(onCommand).toHaveBeenCalledWith("mark", expect.anything());
  });
});

describe("a command about a certain place", () => {
  it("isn't turned to the words selected in the meantime", () => {
    const onCommand = vi.fn(), a = mount({ onCommand }), run = vi.fn();
    a.setActions([{ id: "explain", label: "Explain", icon: "help", run }]);
    selectText(para(0), "small sound");
    a.run("explain", { offset: 5, end: 9 });
    expect(onCommand).toHaveBeenCalledWith("explain", { offset: 5, end: 9 });
    expect(run).not.toHaveBeenCalled();
    a.run("explain");
    expect(run).toHaveBeenCalled();
  });
});
