// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRequest } from "../../lib/ai";
import { digestKey, FINISHED } from "../../lib/digest";
import { saveDoc } from "../../lib/repo";
import { getKept, keep, listCards, listKept } from "../../lib/study";
import type { Highlight } from "../../lib/types";
import * as after from "../check/after";
import { PART_MAX } from "../../lib/aiContext";
import { digestsOf } from "../../lib/digest";
import type { Section } from "../kit";
import { Navigation } from "../nav/Navigation";
import { useCommand, useReader, type CommandArg, type Reader } from "../reader";
import { Rescue } from "../rescue/Rescue";
import { SETTINGS, showPart, typeInto, type ShowOptions, type Shown } from "../test-reader";
import { Digest } from "./Digest";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: true, share: "all" }, ask: vi.fn(), data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askAi: ai.ask, askData: ai.data }));

const filler = (n: number) => "The mind wanders when a page asks too much of it at once, and that is no fault of the reader. ".repeat(n);
const ARTICLE = `
<p>Everyone loses the thread now and then. You reach the bottom of a page and nothing on it has stayed with you.</p>
<h2>What attention does</h2>
<p>Attention works like a spotlight. It makes a small area bright, but it leaves the rest of the room in the dark.</p>
<p>${filler(8)}</p>
<h2>What helps</h2>
<p>Testing yourself is the strongest of these habits. Psychologists call this the testing effect, because testing changes what is remembered.</p>
<p>${filler(8)}</p>
<p>Halfway down, a pause helps.</p>
<p>The secret at the end is patience. Nobody should know about patience before they get here.</p>`;
const DIGEST = { summary: "Testing yourself helps you remember. It takes little time.", points: [{ text: "Testing is the strongest habit.", quote: "Testing yourself is the strongest of these habits." }, { text: "Made up.", quote: "words that are nowhere in it" }], terms: [{ term: "testing effect", meaning: "Testing changes what is remembered." }] };

let told: { id: string; arg: CommandArg }[] = [], r: Reader, s: Shown | null = null, n = 0;
function Others() {
  r = useReader();
  useCommand("check", (arg) => { told.push({ id: "check", arg }); });
  useCommand("actions", (arg) => { told.push({ id: "actions", arg }); });
  return null;
}
async function show({ at, ...o }: ShowOptions & { at?: string } = {}): Promise<Shown> {
  s = await showPart(<><Others /><Navigation /><Rescue /><Digest /></>, { html: ARTICLE, ...o, doc: { id: `digest-${n++}`, ...o.doc } });
  if (at) readAt(at);
  return s;
}
const place = (words: string) => { const at = s!.api.text().indexOf(words); if (at < 0) throw new Error(`Not in the text: ${words}`); return at; };
const readAt = (words: string) => { const at = place(words); s!.r.attention!.follow(() => at); };
const sheet = () => document.querySelector<HTMLElement>("[role=dialog].rx-sheet");
const said = () => sheet()?.textContent ?? "";
const texts = (css: string) => [...document.querySelectorAll<HTMLElement>(css)].map((e) => e.textContent!.replace(/\s+/g, " ").trim());
async function seen(check: () => void): Promise<void> {
  for (let i = 0; ; i++) {
    try { check(); return; } catch (e) { if (i > 60) throw e; }
    await s!.act(() => {});
  }
}

beforeEach(() => {
  told = []; localStorage.clear();
  ai.settings = { enabled: true, available: true, share: "all" };
  ai.ask.mockReset();
  ai.data.mockReset().mockResolvedValue({ data: DIGEST, by: "Test" });
});
afterEach(async () => { await s?.close(); s = null; vi.restoreAllMocks(); });

describe("the main points of a part", () => {
  it("are sentences from what was read, without AI, each a way to its place, with what was marked important first", async () => {
    ai.settings.available = false;
    const mark: Highlight = { id: "h", docId: "x", start: 0, end: 0, text: "strongest of these habits", prefix: "", suffix: "", section: "", color: "yellow", note: "", created: 1, updatedAt: 1, deleted: false };
    await show({ at: "Halfway down", highlights: [mark] });
    await s!.run("digest");
    expect(sheet()!.querySelector("h2")!.textContent).toBe("Main points");
    expect(texts(".rx-top p")[0]).toBe("“What helps”, as far as you’ve read");
    expect(texts(".rx-group h3")).toEqual(["You marked as important"]);
    expect(texts(".dg-own li").join(" ")).toContain("testing effect");
    expect(texts(".dg-own li").join(" ")).not.toContain("strongest of these habits");
    expect(said()).not.toContain("patience");
    expect(said()).not.toContain("spotlight");
    expect(ai.data).not.toHaveBeenCalled();
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.press(/^Psychologists call/);
    expect(reveal).toHaveBeenCalled();
    expect(sheet()).toBeNull();
  });

  it("go to the part just finished when the next one has only begun", async () => {
    await show({ at: "Testing yourself is" });
    s!.r.attention!.follow(() => place("What helps"));
    await s!.run("digest");
    expect(texts(".rx-top p")[0]).toBe("“What attention does”, the part you just finished");
  });

  it("are written by the AI on request, from what was read only, kept, and there again without AI", async () => {
    await show({ at: "Halfway down" });
    await s!.run("digest");
    await s!.press("Write a summary");
    await seen(() => expect(said()).toContain("Testing is the strongest habit."));
    const req = ai.data.mock.calls[0][1] as AiRequest;
    expect(req.context![0].text).toContain("what is remembered");
    expect(JSON.stringify(req.context)).not.toContain("patience");
    expect(said()).not.toContain("Made up.");
    expect(texts(".dg-terms dt")).toEqual(["testing effect"]);
    expect((await listKept(s!.r.doc.id, "digest"))).toHaveLength(1);

    await s!.press("Add this term to my flashcards");
    await seen(() => expect(said()).toContain("The terms are in your flashcards."));
    expect(await listCards(s!.r.doc.id)).toMatchObject([{ kind: "word", front: "testing effect", source: "ai" }]);
    await s!.press("Put this in my notepad");
    expect(s!.opened.at(-1)).toContain("clip: **Main points: What helps**");

    await s!.press("Go on reading");
    ai.settings = { ...ai.settings, available: false };
    await s!.run("digest");
    await seen(() => expect(said()).toContain("Testing is the strongest habit."));
    expect(ai.data).toHaveBeenCalledTimes(1);
    // Further back it would give away what comes later.
    await s!.press("Go on reading");
    readAt("Everyone");
    await s!.run("digest");
    expect(said()).not.toContain("Testing is the strongest habit.");
  });

  it("say why there is only the text's own when only picked words may be sent", async () => {
    ai.settings.share = "passage";
    await show({ at: "Halfway down" });
    await s!.run("digest");
    expect(said()).toContain("your settings send only words you pick");
    expect(s!.button("Write a summary")).toBeNull();
  });

  it("say that they rest on the last pages only, when only a part may be sent", async () => {
    ai.settings.share = "part";
    await show({ html: `<h2>Springs</h2><p>The first pages are about rain.</p>${`<p>${filler(8)}</p>`.repeat(10)}<p>Testing yourself is the strongest of these habits.</p>`, at: "Testing yourself" });
    s!.r.attention!.follow(() => s!.api.text().length);
    await s!.run("digest");
    await s!.press("Write a summary");
    await seen(() => expect(said()).toContain("It tells only the last pages you read of this part."));
    const req = ai.data.mock.calls[0][1] as AiRequest;
    expect(req.context![0].text).not.toContain("about rain");
    expect(req.context![0].text.length).toBeLessThanOrEqual(PART_MAX);
    // Kept as what it is, also for the item's page.
    const [kept] = digestsOf(await listKept(s!.r.doc.id, "digest"));
    expect(kept.start).toBeGreaterThan(0);
    expect(kept.title).toBe("Springs, the last pages");
    await s!.press("Go on reading");
    await s!.run("digest");
    await seen(() => expect(said()).toContain("It tells only the last pages you read of this part."));
  });

  it("show the rewritten summary of the last pages from then on, and keep one of them for the item", async () => {
    ai.settings.share = "part";
    let answers = 0;
    ai.data.mockImplementation(async () => ({ data: { ...DIGEST, summary: `Answer ${++answers}.` }, by: "Test" }));
    const pages = Array.from({ length: 30 }, (_, i) => `<p>Page ${i}. ${filler(8)}</p>`).join("");
    await show({ html: `<h2>Springs</h2>${pages}` });
    const openAt = async (words: string) => { readAt(words); await s!.run("digest"); };
    const shows = (n: number) => seen(() => expect(texts(".dg-summary")).toEqual([`Answer ${n}.`]));
    await openAt("Page 4.");
    await s!.press("Write a summary");
    await shows(1);
    for (const [n, words] of [[2, "Page 12."], [3, "Page 20."]] as const) {
      await s!.press("Go on reading");
      await openAt(words);
      await seen(() => expect(said()).toContain("Written when you had read less of it."));
      await s!.press("Write it again");
      await shows(n);
      await s!.press("Go on reading");
      await s!.run("digest");
      await shows(n);
      expect(said()).not.toContain("Written when you had read less of it.");
    }
    const rows = await listKept(s!.r.doc.id, "digest");
    expect(rows).toHaveLength(3);
    expect(digestsOf(rows).map((d) => [d.title, d.summary])).toEqual([["Springs", "Answer 1."], ["Springs, the last pages", "Answer 3."]]);
  });

  it("lead on to questions and to things to do", async () => {
    await show({ at: "Halfway down" });
    await s!.run("digest");
    await s!.press("Ask me about it");
    await s!.run("digest");
    await s!.press("What can I do with this?");
    expect(told.map((t) => t.id)).toEqual(["check", "actions"]);
    expect(told[1].arg.offset).toBe(place("What helps"));
  });

  it("is one sheet with the story so far, with a choice between them", async () => {
    await show({ at: "Halfway down" });
    await s!.run("digest");
    await s!.press("Everything so far");
    expect(sheet()!.querySelector("h2")!.textContent).toBe("The story so far");
    await s!.press("This part");
    expect(sheet()!.querySelector("h2")!.textContent).toBe("Main points");
    await s!.press("Go on reading");
    await s!.run("recap");
    expect(s!.button("Everything so far")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("copes with a text of one paragraph, and with Hindi", async () => {
    await show({ html: "<p>ध्यान एक रोशनी की तरह है। यह छोटी जगह को उजला करता है और बाकी अँधेरे में रहता है।</p>".repeat(1), doc: { lang: "hi" } });
    await s!.run("digest");
    expect(said()).toContain("Read a little further");
  });
});

describe("before reading", () => {
  it("says how long, how hard and what is in it, at once and without AI", async () => {
    ai.settings.available = false;
    await show();
    await s!.run("overview");
    await seen(() => expect(texts(".rx-group h3")).toContain("How it begins"));
    expect(texts(".rx-top p")[0]).toMatch(/^About \d+ min · (Easy|Ordinary|Takes some effort)$/);
    expect(texts(".dg-parts li span")).toEqual(["What attention does", "What helps"]);
    expect(texts(".rx-foot button")).toEqual(["Start reading", "Listen instead", "Save for later"]);
    expect(s!.button("Tell me more")).toBeNull();
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("picks nothing out of the middle of a book, or of a story that isn't marked as one", async () => {
    ai.settings.available = false;
    const told = ["“Where is the necklace?” asked Clara.", "“Gone,” said the constable.", "“Gone where?” cried Alice."].map((t) => `<p>${t}</p>`).join("");
    for (const o of [{ html: `${told}${ARTICLE}` }, { doc: { kind: "book" as const, genre: "" } }]) {
      await show(o);
      await s!.run("overview");
      await seen(() => expect(texts(".rx-group h3")).toContain("How it begins"));
      expect(texts(".rx-group h3")).not.toContain("Sentences that say a lot");
      await s!.close();
    }
    await show();
    await s!.run("overview");
    await seen(() => expect(texts(".rx-group h3")).toContain("Sentences that say a lot"));
  });

  it("says “Start reading” on a short text whose first screen is already a fair share of it", async () => {
    await show();
    await s!.act(() => s!.r.api!.goTo(0));
    await s!.act(() => Object.defineProperty(s!.r.progress, "pct", { value: 0.1, configurable: true }));
    await s!.run("overview");
    expect(texts(".rx-foot button")[0]).toBe("Start reading");
    await s!.close();
    await show({ doc: { progress: 0.1 } });
    await s!.act(() => Object.defineProperty(s!.r.progress, "pct", { value: 0.1, configurable: true }));
    await s!.run("overview");
    expect(texts(".rx-foot button")[0]).toBe("Continue reading");
  });

  it("says more when asked, without spoilers, and keeps it", async () => {
    ai.data.mockResolvedValue({ data: { about: "A piece about attention.", points: ["Why minds wander."], good: "Anyone who reads.", minutes: 0 }, by: "Test" });
    await show({ doc: { genre: "Fiction" } });
    await s!.run("overview");
    await s!.press("Tell me more");
    await seen(() => expect(said()).toContain("A piece about attention."));
    expect((ai.data.mock.calls[0][1] as AiRequest).prompt).toContain("It is a story");
    await s!.press("Start reading");
    await s!.run("overview");
    await seen(() => expect(said()).toContain("A piece about attention."));
    expect(ai.data).toHaveBeenCalledTimes(1);
  });

  it("sends nothing of an item kept away from AI", async () => {
    await show({ doc: { noAi: true } });
    await s!.run("overview");
    expect(s!.button("Tell me more")).toBeNull();
    expect(said()).toContain("You keep this item away from AI.");
  });

  it("keeps what they want from it as the reading goal", async () => {
    const doc = await saveDoc({ kind: "article", title: "Aim", author: "", siteName: "", url: "", sourceKey: "", html: ARTICLE, text: "x", words: 10, leadImage: "", published: "", summary: "", genre: "General", tags: [], userSet: {}, previewOnly: false, extractor: "test" });
    await show({ doc: { id: doc.id } });
    await s!.run("overview");
    await s!.act(() => typeInto(document.querySelector("#dg-aim"), "How to remember more"));
    await s!.press("Start reading");
    const { getDoc } = await import("../../lib/repo");
    await seen(() => expect(s!.toasts.map((t) => t.msg)).toContain("Goal saved"));
    expect((await getDoc(doc.id))!.goal).toBe("How to remember more");
  });
});

describe("a text without headings", () => {
  const LONG = Array.from({ length: 80 }, (_, i) => `<p>Part ${i} of this long text starts here. ${filler(2)}</p>`).join("");
  it("gets a contents list at once, which can be renamed and cut, and is used by the whole reader", async () => {
    await show({ html: LONG });
    await s!.run("contents");
    expect(said()).toContain("This text has no headings");
    await s!.press("Make a contents list");
    await seen(() => expect(texts(".nv-list b").length).toBeGreaterThan(1));
    expect(texts(".nv-list b")[0]).toBe("Part 0 of this long text starts…");
    expect(s!.api.sections().length).toBeGreaterThan(1);
    expect(s!.api.root.querySelector("h2")).toBeNull();
    await s!.press("Edit this list");
    const field = document.querySelector<HTMLInputElement>(".dg-edit input")!;
    await s!.act(() => { field.focus(); field.value = "The start"; field.blur(); });
    await seen(() => expect(s!.api.sections()[0].title).toBe("The start"));
    const before = s!.api.sections().length;
    await s!.press(/^Remove “The start”/);
    await seen(() => expect(s!.api.sections().length).toBeLessThanOrEqual(before));
    await s!.act(() => s!.toasts.at(-1)!.action!.run());
    await seen(() => expect(s!.api.sections()[0].title).toBe("The start"));
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("can have its parts named by the AI", async () => {
    await show({ html: LONG });
    await s!.run("contents");
    await s!.press("Make a contents list");
    ai.data.mockImplementation(async (_t: string, req: AiRequest) => {
      const parts = req.context![0].text.split(/\[\d\]\n/).filter(Boolean);
      return { data: { summary: "", points: parts.map((p, i) => ({ text: `Name ${i + 1}`, quote: p.slice(0, 60) })), terms: [] }, by: "Test" };
    });
    await seen(() => expect(s!.button("Name the parts with AI")).not.toBeNull());
    await s!.press("Name the parts with AI");
    await seen(() => expect(texts(".nv-list b")[0]).toBe("Name 1"));
    expect(said()).toContain("Named by AI (Test).");
  });
});

describe("the contents list", () => {
  it("shows what a read part said, and the way to its main points", async () => {
    await show({ at: "Halfway down" });
    const at = s!.api.sections()[1];
    await keep(s!.r.doc.id, "digest", digestKey(at.start, at.end, "abc", at.title), { ...DIGEST, summary: "Attention is one light. More follows." }, "Test");
    await s!.run("contents");
    await seen(() => expect(texts(".nv-gist")).toEqual(["Attention is one light."]));
    expect(s!.button("What is this about?")).not.toBeNull();
    await s!.press("Main points of “What attention does”");
    expect(texts(".rx-top p")[0]).toBe("“What attention does”");
  });

  it("stays quick with sixty chapters", async () => {
    const html = Array.from({ length: 60 }, (_, i) => `<h2>Chapter ${i + 1}</h2><p>${filler(3)}</p>`).join("");
    await show({ html });
    s!.r.attention!.follow(() => s!.api.sections()[59].start + 20);
    await s!.run("contents");
    expect(document.querySelectorAll(".nv-points").length).toBe(60);
    await s!.press("Main points of “Chapter 3”");
    expect(texts(".rx-top p")[0]).toBe("“Chapter 3”");
  });
});

describe("the offer after a section", () => {
  let ends: ((x: Section) => void)[] = [], ticks: (() => void)[] = [];
  beforeEach(() => {
    ends = []; ticks = [];
    vi.spyOn(after, "watchSections").mockImplementation((_a, _b, fn) => { ends.push(fn); return () => {}; });
  });
  const on = { settings: { recall: { ...SETTINGS.recall, questions: true } } };
  const offer = () => document.querySelector(".rx-offer b")?.textContent;
  const seconds = (k: number) => s!.act(() => { for (let i = 0; i < k; i++) ticks.forEach((t) => t()); });
  async function sectionEnds(o = on) {
    // The part takes its own clock when it is mounted, so it is mounted after the clock is watched.
    const attention = await import("../attention"), make = attention.makeAttention;
    vi.spyOn(attention, "makeAttention").mockImplementation((...a) => { const t = make(...a); return { ...t, on: (fn) => { ticks.push(fn); return () => {}; } }; });
    await show(o);
    // (A page without layout counts as all on screen: put them in the middle of the text.)
    s!.api.progress = 0.3;
    await s!.act(() => ends.forEach((e) => e(s!.api.sections()[1])));
  }

  it("comes after a quiet moment, once for a part, and opens its main points", async () => {
    await sectionEnds();
    await seconds(3);
    expect(offer()).toBeUndefined();
    await seconds(8);
    expect(offer()).toBe("Main points of “What attention does”?");
    await s!.press("Show them");
    expect(texts(".rx-top p")[0]).toBe("“What attention does”");
    await s!.press("Go on reading");
    await s!.act(() => ends.forEach((e) => e(s!.api.sections()[1])));
    await seconds(12);
    expect(offer()).toBeUndefined();
  });

  it("gives way to the one question", async () => {
    await sectionEnds();
    await s!.act(() => s!.r.offer({ id: "quick-question", text: "One quick question?", actions: [] }));
    await seconds(2);
    await s!.act(() => s!.r.withdraw("quick-question"));
    await seconds(20);
    expect(offer()).toBeUndefined();
  });

  it("stays away after “Not today” to the question, also for the same section", async () => {
    await sectionEnds();
    await s!.act(() => s!.r.offer({ id: "quick-question", text: "One quick question?", actions: [{ label: "Not today", run: () => after.notToday.set() }] }));
    // Refused before the next look.
    await s!.press("Not today");
    await seconds(20);
    expect(offer()).toBeUndefined();
    await s!.act(() => ends.forEach((e) => e(s!.api.sections()[2])));
    await seconds(20);
    expect(offer()).toBeUndefined();
  });

  it("keeps four minutes from the last one", async () => {
    await sectionEnds();
    const now = Date.now(), clock = vi.spyOn(Date, "now").mockReturnValue(now);
    await seconds(12);
    expect(offer()).toBe("Main points of “What attention does”?");
    await s!.press("Show them");
    await s!.press("Go on reading");
    clock.mockReturnValue(now + 3 * 60_000);
    await s!.act(() => ends.forEach((e) => e(s!.api.sections()[2])));
    await seconds(20);
    expect(offer()).toBeUndefined();
    clock.mockReturnValue(now + 5 * 60_000);
    await s!.act(() => ends.forEach((e) => e(s!.api.sections()[0])));
    await seconds(20);
    expect(offer()).toContain("Main points of");
  });

  it("isn't made to someone who didn't ask to be questioned", async () => {
    await sectionEnds({ settings: { recall: { ...SETTINGS.recall, questions: false } } });
    expect(ends).toEqual([]);
  });
});

describe("finishing", () => {
  let ticks: (() => void)[] = [];
  let make: typeof import("../attention").makeAttention;
  beforeAll(async () => { make = (await import("../attention")).makeAttention; });
  async function open(o: ShowOptions = {}) {
    ticks = [];
    const attention = await import("../attention");
    vi.spyOn(attention, "makeAttention").mockImplementation((...a) => { const t = make(...a); return { ...t, read: { ms: 60_000, words: 500 }, on: (fn) => { ticks.push(fn); return () => {}; } }; });
    await show(o);
  }
  const card = () => document.querySelector(".fin");
  const end = () => s!.act(() => { s!.api.progress = 1; ticks.forEach((t) => t()); });

  it("shows one card below the text, keeps their sentence, and not a second time", async () => {
    await open({ doc: { id: "finish-1", goal: "What helps memory" } });
    await keep("other", "x", "", 1);
    expect(card()).toBeNull();
    await end();
    await seen(() => expect(card()).not.toBeNull());
    expect(card()!.textContent).toContain("You wanted to know: What helps memory Did you find it?");
    expect(card()!.previousElementSibling).toBeNull();
    await s!.act(() => typeInto(card()!.querySelector("input"), "Test myself more"));
    await s!.press("Keep");
    expect(s!.opened.at(-1)).toBe("clip: **What I take from it**\n\nTest myself more");
    await s!.close();
    await open({ doc: { id: "finish-1" } });
    await end();
    await s!.act(() => {});
    expect(card()).toBeNull();
  });

  it("keeps what was typed when the card is taken down, until it is answered or closed", async () => {
    await open({ doc: { id: "finish-2" } });
    await end();
    await seen(() => expect(card()).not.toBeNull());
    await s!.act(() => typeInto(card()!.querySelector("input"), "Sleep on it"));
    // A turned phone or a reload: the card is taken down and the reader made again.
    await s!.close();
    await open({ doc: { id: "finish-2", progress: 1 } });
    await seen(() => expect(card()?.querySelector("input")?.value).toBe("Sleep on it"));
    await s!.press("Close this card");
    await s!.close();
    await open({ doc: { id: "finish-2" } });
    await end();
    await s!.act(() => {});
    expect(card()).toBeNull();
  });

  it("doesn't come back to an item that isn't finished any more", async () => {
    await keep("finish-3", FINISHED, "", { said: "Half a thought", back: true });
    await open({ doc: { id: "finish-3", progress: 1 } });
    await s!.act(() => {});
    expect(card()).toBeNull();
    // Read to its end again, it is finished again, and what was typed is still there.
    await end();
    await seen(() => expect(card()?.querySelector("input")?.value).toBe("Half a thought"));
  });

  it("is still there with what was typed when the reader had scrolled up before a reload", async () => {
    await keep("finish-5", FINISHED, "", { said: "Slowing down helps" });
    await open({ doc: { id: "finish-5", progress: 0.6 } });
    await seen(() => expect(card()?.querySelector("input")?.value).toBe("Slowing down helps"));
  });

  it("stays away after it is taken back as finished, until it is marked so again", async () => {
    await open({ doc: { id: "finish-4" } });
    await end();
    await seen(() => expect(card()).not.toBeNull());
    // As the button that says Finished does it: the item's own flag changes, and the reader is drawn again.
    const mark = (done: boolean) => s!.act(() => { s!.r.doc.done = done; s!.r.onSettings({ size: done ? 20 : 19 }); });
    await mark(true);
    await mark(false);
    await end();
    await s!.act(() => {});
    expect(card()).toBeNull();
    await seen(async () => expect((await getKept("finish-4", FINISHED))?.data).toEqual({ said: "", back: true }));
    await mark(true);
    await seen(() => expect(card()).not.toBeNull());
  });

  it("is not for someone who only skimmed down to look, or who had finished it before", async () => {
    await open({ doc: { progress: 1 } });
    await end();
    await s!.act(() => {});
    expect(card()).toBeNull();
  });
});
