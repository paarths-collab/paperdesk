// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { answersFor, answersLeft, askParts, batchOf, keepParts, keptPart, piecesOf, translatedByBrowser, WrongParts, type Target } from "../../lib/translate";
import { getKept, keep } from "../../lib/study";
import { selectWords, showPart, typeInto, type Shown, type ShowOptions } from "../test-reader";
import { besideOf, put, takeAll } from "./beside";
import { extraFor, slowFactor } from "./hard";
import { Language } from "./Language";

const ai = vi.hoisted(() => ({ on: true, asked: vi.fn(), used: 0 }));
vi.mock("../../lib/ai", async (real) => ({
  ...(await real<object>()), askData: ai.asked, useAiUsage: () => ({ quick: { used: ai.used, limit: 100 } }),
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: ai.on }),
}));

const HTML = `<h2>One</h2><p>The first paragraph is here.</p><ul><li>A thing in a list.</li></ul><p>The last one, which ends it.</p>`;
const HINDI: Target = { mode: "translate", lang: "Hindi" };
const sent = (call: unknown[]) => (call[1] as { context: { text: string }[] }).context.map((c) => c.text).join("\n");
const count = (text: string) => (text.match(/^\[\d+\] /gm) ?? []).length;
const answer = (word: string) => async (_t: string, o: { context: { text: string }[] }) => ({ by: "Test", data: { parts: Array.from({ length: count(o.context.map((c) => c.text).join("\n")) }, (_, i) => `${word} ${i + 1}`) } });
let s: Shown | null = null;
beforeEach(async () => { ai.on = true; ai.used = 0; ai.asked.mockReset(); ai.asked.mockImplementation(answer("अनुवाद")); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s?.close(); s = null; });
const wait = () => s!.act(() => new Promise((r) => setTimeout(r, 600)));
const show = async (o: ShowOptions = {}) => (s = await showPart(<Language />, { html: HTML, doc: { id: `d${Math.random()}` }, ...o }));
const beside = () => [...s!.page.querySelectorAll("rd-beside")].map((el) => el.shadowRoot!.querySelector("p")!.textContent);
const start = async () => { await s!.run("translate"); await wait(); await s!.press("Show it"); await wait(); };

describe("translations beside the text", () => {
  it("changes no place in the text, whatever stands beside it, and takes all of it away again", async () => {
    await show();
    const api = s!.api, text = api.text(), at = text.indexOf("list"), place = () => api.rangeAt(at, at + 4)!.toString();
    const block = s!.page.querySelector("li")!;
    for (const el of s!.page.querySelectorAll("h2, p, li")) put(api, el, { text: "Words that are not the item’s own.", lang: "hi", folded: false }, () => {});
    expect(api.text()).toBe(text);
    expect(place()).toBe("list");
    expect(besideOf(block)!.parentElement).toBe(block);
    put(api, block, { text: "Twice", lang: "hi", folded: true }, () => {});
    expect(block.querySelectorAll("rd-beside")).toHaveLength(1);
    expect(api.text()).toBe(text);
    takeAll(api);
    expect(s!.page.querySelector("rd-beside, [data-rd-folded]")).toBeNull();
  });
  it("asks only once switched on, keeps what comes, and costs nothing the second time", async () => {
    await show();
    await wait();
    expect(ai.asked).not.toHaveBeenCalled();
    const text = s!.api.text();
    await start();
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(beside()).toEqual(["अनुवाद 1", "अनुवाद 2", "अनुवाद 3", "अनुवाद 4"]);
    expect(s!.api.text()).toBe(text);
    await s!.press("Switch off Hindi translation");
    expect(beside()).toEqual([]);
    ai.on = false;
    await start();
    expect(beside()).toHaveLength(4);
    expect(ai.asked).toHaveBeenCalledTimes(1);
  });
  it("highlights and saves the same places with translations on", async () => {
    await show();
    await start();
    await s!.act(() => selectWords(s!.page, "first paragraph"));
    await s!.act(() => { s!.api.add({ start: s!.api.text().indexOf("first"), end: s!.api.text().indexOf("first") + 15, text: "first paragraph", prefix: "", suffix: "" }); });
    expect(s!.api.rangeOf(s!.api.highlights[0])!.toString()).toBe("first paragraph");
  });
  it("can show only the new words, and bring a paragraph back", async () => {
    await show();
    await s!.run("translate");
    await wait();
    await s!.press("Only new");
    await s!.press("Show it");
    await wait();
    const p = s!.page.querySelector("p")!;
    expect(p.hasAttribute("data-rd-folded")).toBe(true);
    await s!.act(() => besideOf(p)!.shadowRoot!.querySelector("button")!.click());
    expect(p.hasAttribute("data-rd-folded")).toBe(false);
  });
  it("leaves the last answers for other things unless told to go on", async () => {
    ai.used = 96;
    await show();
    await start();
    expect(ai.asked).not.toHaveBeenCalled();
    await s!.press("Go on");
    await wait();
    expect(ai.asked).toHaveBeenCalledTimes(1);
  });
  it("asks again once when the count is wrong, then leaves the paragraphs as they are", async () => {
    ai.asked.mockResolvedValue({ by: "Test", data: { parts: ["only one"] } });
    await show();
    await start();
    await wait();
    expect(ai.asked).toHaveBeenCalledTimes(2);
    expect(beside()).toEqual([]);
    expect(document.body.textContent).toContain("Some paragraphs stayed as they are.");
  });
  it("shows a translation on a tap, one paragraph at a time", async () => {
    await show();
    await s!.run("translate");
    await wait();
    await s!.press("On a tap");
    await s!.press("Show it");
    await wait();
    expect(ai.asked).not.toHaveBeenCalled();
    await s!.act(() => s!.page.querySelector("p")!.click());
    await wait();
    expect(beside()).toEqual(["अनुवाद 1"]);
    expect(count(sent(ai.asked.mock.calls[0]))).toBe(1);
    await s!.act(() => s!.page.querySelector("p")!.click());
    expect(beside()).toEqual([]);
  });
  it("reads the other words aloud, paragraph by paragraph, in that language", async () => {
    const said: { text: string; lang: string }[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 1; voice = null; onend: (() => void) | null = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [], cancel: () => {}, speak: (u: { text: string; lang: string; onend(): void }) => { said.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend(), 5); }, addEventListener: () => {}, removeEventListener: () => {} });
    try {
      await show();
      await start();
      await s!.run("translate");
      await wait();
      await s!.press("Read it in Hindi");
      await wait();
      expect(said.map((x) => x.text)).toEqual(["अनुवाद 1", "अनुवाद 2", "अनुवाद 3", "अनुवाद 4"]);
      expect(said[0].lang).toBe("hi");
    } finally { vi.unstubAllGlobals(); }
  });
  it("keeps the bar to one line while reading aloud", async () => {
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [], cancel: () => {}, speak: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
    try {
      await show();
      await start();
      await s!.run("translate");
      await wait();
      await s!.press("Read it in Hindi");
      await wait();
      const bar = document.querySelector(".lg-bar")!;
      expect(bar.hasAttribute("data-reading")).toBe(true);
      expect(bar.querySelector('[aria-label="Stop reading"]')!.textContent).toBe("Stop");
    } finally { vi.unstubAllGlobals(); }
  });
  it("saves no language until one has been typed, and takes an empty one as none", async () => {
    await show();
    await s!.run("translate");
    await wait();
    const select = () => document.querySelector<HTMLSelectElement>(".lg-pick select")!;
    const choose = () => s!.act(() => { select().value = "Other…"; select().dispatchEvent(new Event("change", { bubbles: true })); });
    await choose();
    expect((await getKept<{ lang?: string }>(s!.r.doc.id, "translate", "choice"))?.data.lang).toBeUndefined();
    const field = () => document.querySelector<HTMLInputElement>(".lg-pick input")!;
    await s!.act(() => typeInto(field(), "Swe"));
    await wait();
    expect((await getKept<{ lang?: string }>(s!.r.doc.id, "translate", "choice"))?.data.lang).toBeUndefined();
    expect(s!.saved).not.toContainEqual(expect.objectContaining({ translateTo: "Swe" }));
    await s!.act(() => typeInto(field(), "Swedish"));
    await s!.press("Show it");
    await wait();
    expect((await getKept<{ lang?: string }>(s!.r.doc.id, "translate", "choice"))!.data.lang).toBe("Swedish");
  });
  it("shows the usual language where an empty one was kept", async () => {
    await show();
    await keep(s!.r.doc.id, "translate", "choice", { lang: "" });
    await s!.run("translate");
    await wait();
    expect(document.querySelector<HTMLSelectElement>(".lg-pick select")!.value).toBe("Hindi");
    expect((s!.button("Show it") as HTMLButtonElement).disabled).toBe(false);
  });
  it("translates the whole of a long selection", async () => {
    const text = "This is one sentence of a long passage to translate. ".repeat(180).trim();
    await show({ html: `<p>${text}</p>` });
    await s!.act(() => selectWords(s!.page, text));
    await s!.run("translate");
    await wait();
    expect(document.querySelector(".lg-quote")!.textContent).toBe(text);
    expect(document.body.textContent).toContain("in about 3 AI answers");
    await s!.press("Translate");
    await wait();
    const asked = ai.asked.mock.calls.map((c) => sent(c).replace(/^\[\d+\] /gm, "")).join(" ");
    expect(asked.length).toBeGreaterThanOrEqual(text.length);
  });
  it("offers simpler words after several asks for help, once, and switches nothing on by itself", async () => {
    await show();
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    for (let i = 0; i < 5; i++) { now += 5000; await s!.act(() => s!.r.emit("helped", { kind: "confused" })); }
    clock.mockRestore();
    expect(document.body.textContent!.split("Would simpler words help?")).toHaveLength(2);
    expect(ai.asked).not.toHaveBeenCalled();
  });
  it("says what is needed without AI", async () => {
    ai.on = false;
    await show();
    await s!.run("translate");
    await wait();
    expect(document.body.textContent).toContain("Your browser can translate the whole page");
    expect((s!.button("Show it") as HTMLButtonElement).disabled).toBe(true);
  });
  it("says it more simply, labelled, in the same way", async () => {
    await show();
    await s!.run("simpler");
    await wait();
    await s!.press("Much simpler");
    await s!.press("Show it");
    await wait();
    expect((ai.asked.mock.calls[0][1] as { prompt: string }).prompt).toContain("Don’t translate");
    expect(beside()).toHaveLength(4);
    expect((await getKept<{ level: number }>(s!.r.doc.id, "translate", "choice"))!.data.level).toBe(2);
  });
  it("translates selected words, sending only those, and keeps them", async () => {
    await show();
    await s!.act(() => selectWords(s!.page, "first paragraph"));
    await s!.run("translate");
    await wait();
    await s!.press("Translate");
    await wait();
    expect(sent(ai.asked.mock.calls[0])).toBe("[1] first paragraph");
    expect(document.body.textContent).toContain("अनुवाद 1");
    expect((await keptPart(s!.r.doc.id, HINDI, "first paragraph"))!.text).toBe("अनुवाद 1");
  });
});

describe("what is sent and kept", () => {
  const long = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} says something about reading.`).join(" ");
  const quoted = (q: string) => [{ label: "", title: "", text: q }];
  it("keeps each piece of a long selection, and goes on from there after a failure", async () => {
    const all = answersFor(long);
    expect(all).toBeGreaterThan(3);
    let n = 0;
    ai.asked.mockImplementation(async () => { if (++n === all) throw new Error("network"); return { by: "T", data: { parts: [`fr ${n}`] } }; });
    const go = () => askParts([long], HINDI, quoted, new AbortController().signal, undefined, "long");
    await expect(go()).rejects.toThrow("network");
    expect(await answersLeft("long", HINDI, long)).toBe(1);
    ai.asked.mockClear().mockResolvedValue({ by: "T", data: { parts: ["end"] } });
    expect((await go()).parts).toEqual([[...Array.from({ length: all - 1 }, (_, i) => `fr ${i + 1}`), "end"].join(" ")]);
    expect(ai.asked).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["more than one press may take", 0, 3000, "is the most"],
    ["more than is left today", 98, 400, "you have 2 left today"],
  ])("does not start on %s", async (_what, used, sentences, says) => {
    ai.used = used;
    await show({ html: `<p>${"This is one sentence of a long passage to translate. ".repeat(sentences).trim()}</p>` });
    await s!.act(() => selectWords(s!.page, s!.api.text()));
    await s!.run("translate");
    await wait();
    expect(document.body.textContent).toContain(says);
    expect(document.querySelector("[role=\"dialog\"] .rx-btn.is-main")).toBeNull();
  });
  it("cuts a very long paragraph into sentences and joins the answers again", async () => {
    const long = "This is one sentence of a long paragraph. ".repeat(300).trim();
    expect(piecesOf(long).length).toBeGreaterThan(2);
    expect(piecesOf(long).join(" ")).toBe(long);
    expect(batchOf([{ text: long }, { text: "b" }])).toHaveLength(1);
    const out = await askParts([long, "Short."], HINDI, (q) => [{ label: "", title: "", text: q }], new AbortController().signal);
    expect(out.parts).toHaveLength(2);
  });
  it("gives up after two wrong counts", async () => {
    ai.asked.mockResolvedValue({ by: "T", data: { parts: [] } });
    await expect(askParts(["a"], HINDI, () => [], new AbortController().signal)).rejects.toThrow(WrongParts);
    expect(ai.asked).toHaveBeenCalledTimes(2);
  });
  it("keeps each language apart, under the paragraph’s own words", async () => {
    await keepParts("d", HINDI, [["a", "क"], ["b", "ख"]], "T");
    expect((await keptPart("d", HINDI, "b"))!.text).toBe("ख");
    expect(await keptPart("d", { mode: "translate", lang: "Tamil" }, "b")).toBeUndefined();
    expect(await keptPart("d", HINDI, "b changed")).toBeUndefined();
  });
  it("knows a page the browser has translated, and saves nothing on it", async () => {
    await show();
    const p = s!.page.querySelector("p")!;
    expect(translatedByBrowser(s!.api.root)).toBe(false);
    p.innerHTML = `<font style="vertical-align: inherit;">पहला</font>`;
    expect(translatedByBrowser(s!.api.root)).toBe(true);
    await s!.act(() => { s!.api.add({ start: 0, end: 3, text: "One", prefix: "", suffix: "" }); });
    expect(s!.ops).toHaveLength(0);
  });
});

describe("slower over hard passages", () => {
  it("takes longer at a sentence much harder than the item’s usual one, and comes back gently", async () => {
    const easy = "The cat sat on the mat and the sun was warm that day. ";
    const hard = "Notwithstanding considerable institutional heterogeneity, the epistemological presuppositions underlying contemporary macroeconomic interpretations necessitate extraordinarily circumspect reconsideration of methodological individualism. ";
    await show({ html: `<p>${easy.repeat(8)}${hard}${easy.repeat(3)}</p>` });
    const api = s!.api, at = (n: string, from = 0) => api.text().indexOf(n, from);
    const h = slowFactor(api, at("Notwithstanding")), after = slowFactor(api, at("The cat", at("Notwithstanding"))), later = slowFactor(api, api.text().lastIndexOf("The cat"));
    expect(slowFactor(api, 0)).toBe(1);
    expect(h).toBeGreaterThan(1.2);
    expect(h).toBeLessThanOrEqual(1 + 1 / 3);
    expect(after).toBeGreaterThan(1);
    expect(after).toBeLessThan(h);
    expect(later).toBe(1);
  });
  it("never speeds up, and slows by a third at most", () => {
    expect(extraFor(null, 8)).toBe(0);
    expect(extraFor(5, 8)).toBe(0);
    expect(extraFor(20, 8)).toBeCloseTo(1 / 3);
    expect(extraFor(11, 8)).toBeCloseTo(1 / 6);
  });
});
