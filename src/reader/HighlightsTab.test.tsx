// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../lib/db";
import { addCard, addTask } from "../lib/study";
import type { Card, Highlight } from "../lib/types";
import { AfterHighlight } from "./after/AfterHighlight";
import { hideMarks } from "./after/hide";
import { patient } from "./after/test-patient";
import { HighlightsTab } from "./HighlightsTab";
import { useCommand } from "./reader";
import { showPart, typeInto, type ShowOptions, type Shown } from "./test-reader";

const ai = vi.hoisted(() => ({ on: false, asked: vi.fn() }));
vi.mock("../lib/ai", async (original) => ({
  ...(await original<typeof import("../lib/ai")>()),
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", available: ai.on }),
  askAi: ai.asked, askData: ai.asked,
}));

const mark = (id: string, color: string, text: string, o: Partial<Highlight> = {}): Highlight => ({ id, docId: "d1", color, text, note: "", prefix: "", suffix: "", start: 0, end: 0, section: "", created: 1, updatedAt: 1, deleted: false, tags: [], ...o });
const LIST = [
  mark("thread", "yellow", "Everyone loses the thread now and then."),
  mark("light", "blue", "Attention works like a spotlight.", { note: "Like my torch.", tags: ["exam", "light"], section: "What attention does" }),
  mark("memory", "yellow", "Working memory is the other half of the story.", { tags: ["Exam"] }),
  mark("four", "coral", "perhaps four", { note: "Why four?" }),
  mark("testing", "yellow", "Testing yourself is the strongest of these habits."),
  mark("effect", "coral", "Psychologists call this the testing effect."),
];
const GONE = mark("gone", "blue", "Readers who take a walk between two chapters remember more of the first one.", { start: 200, end: 276 });

let s: Shown | null = null;
const explained = vi.fn(), jumped = vi.fn(), noted = vi.fn(), searched = vi.fn(), copied = vi.fn();
function Explains() { useCommand("explain", (arg) => { explained(arg); }); return null; }
const show = async (o: ShowOptions = {}, quoted: string[] = []) => {
  s = patient(await showPart(<><AfterHighlight /><Explains /><div id="rp-panel-highlights" tabIndex={-1}><HighlightsTab quoted={new Set(quoted)} meta={{ title: "Why attention wanders" }} onJump={jumped} toNotepad={noted} onSearch={searched} /></div></>, { highlights: LIST, ...o }));
  await s.act(() => {});
  return s;
};
beforeEach(async () => {
  localStorage.clear(); hideMarks(false); ai.on = false; ai.asked.mockReset();
  for (const f of [explained, jumped, noted, searched, copied]) f.mockReset();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { copied(t); } } });
  await Promise.all(db().tables.map((t) => t.clear()));
});
afterEach(async () => { await s?.close(); s = null; });

const items = () => [...document.querySelectorAll<HTMLElement>(".hl-item")];
const quotes = () => items().map((x) => x.querySelector(".q")!.textContent!.slice(1, 12));
const item = (words: string) => items().find((x) => x.textContent!.includes(words))!;
const chips = () => [...document.querySelectorAll<HTMLElement>(".hl-chips.is-filters button")].map((b) => b.textContent!.replace(/\s+/g, " ").trim());
/** Waits for something that takes many steps. */
const until = (so: () => unknown) => s!.act(async () => { for (let i = 0; i < 200 && !so(); i++) await new Promise((r) => setTimeout(r, 10)); });
/** Presses a button inside one highlight of the list. */
const on = (words: string, name: string) => s!.act(() => {
  const b = [...item(words).querySelectorAll<HTMLElement>("button")].find((x) => (x.getAttribute("aria-label") || x.textContent) === name);
  if (!b) throw new Error(`No “${name}” at “${words}”`);
  b.click();
});
const last = () => s!.toasts[s!.toasts.length - 1];
const bar = () => document.querySelector(".hl-walk");
const cards = async (): Promise<Card[]> => (await db().cards.toArray()).filter((c) => !c.deleted);
const now = (id: string) => s!.r.list.find((h) => h.id === id);

describe("the list", () => {
  it("shows them in reading order, each with what its colour stands for, its section, note and tags", async () => {
    await show({}, ["light"]);
    expect(quotes()).toEqual(["Everyone lo", "Attention w", "Working mem", "perhaps fou", "Testing you", "Psychologis"]);
    const light = item("spotlight");
    expect(light.querySelector(".hl-kind")!.textContent).toBe("New knowledgeWhat attention doesIn notes");
    expect([light.querySelector(".n")!.textContent, light.querySelector(".hl-tags")!.textContent]).toEqual(["Like my torch.", "#exam#light"]);
    await s!.act(() => light.querySelector<HTMLElement>(".jump")!.click());
    expect(jumped).toHaveBeenCalledTimes(1);
  });
  it("says what the colours do while there is nothing in it", async () => {
    await show({ highlights: [] });
    const page = document.querySelector("#rp-panel-highlights")!;
    expect(page.textContent).toContain("Highlights and notes you make show up here, in reading order.");
    expect([...page.querySelectorAll(".hl-legend dt")].map((x) => x.textContent)).toEqual(["Important", "New knowledge", "Confusing", "Actionable", "Interesting idea", "New vocabulary"]);
    expect(page.querySelector("a")!.getAttribute("href")).toBe("#/settings?section=colours");
  });
  it("draws a very long list a piece at a time", async () => {
    await show({ highlights: Array.from({ length: 130 }, (_, i) => mark(`n${i}`, "pink", "Attention works like a spotlight.")) });
    expect(items()).toHaveLength(100);
    await s!.press("Show more (30)");
    expect(items()).toHaveLength(130);
  });
});

describe("finding something", () => {
  it("by what the colours stand for: only those in use, with how many", async () => {
    await show();
    expect(chips()).toEqual(["All 6", "Important 3", "New knowledge 1", "Confusing 2", "#exam 2", "#light 1"]);
    await s!.press("Confusing 2");
    expect(quotes()).toEqual(["perhaps fou", "Psychologis"]);
    expect(s!.button("Confusing 2")!.getAttribute("aria-pressed")).toBe("true");
    await s!.press("Confusing 2");
    expect(items()).toHaveLength(6);
  });
  it("by tag, alone or together with a colour", async () => {
    await show();
    await s!.press("#exam 2");
    expect(quotes()).toEqual(["Attention w", "Working mem"]);
    await s!.press("New knowledge 1");
    expect(quotes()).toEqual(["Attention w"]);
    await s!.press("Confusing 2");
    expect([items().length, document.querySelector(".rp-empty")!.textContent]).toEqual([0, "None of these has that tag."]);
  });
  it("keeps a crowd of tags out of sight until it is wanted", async () => {
    await show({ highlights: LIST.map((h, i) => ({ ...h, tags: [`a${i}`, `b${i}`] })) });
    expect(chips().filter((c) => c.startsWith("#"))).toHaveLength(4);
    await s!.press("All 12 tags");
    expect(chips().filter((c) => c.startsWith("#"))).toHaveLength(12);
  });
  it("has nothing to choose from when there is one plain colour", async () => {
    await show({ highlights: [mark("a", "pink", "perhaps four"), mark("b", "pink", "in the dark")] });
    expect(document.querySelector(".hl-chips.is-filters")).toBeNull();
  });
  it("falls back to everything when nothing of a choice is left", async () => {
    await show();
    await s!.press("New knowledge 1");
    await s!.act(() => s!.api.remove("light"));
    expect(items()).toHaveLength(5);
  });
  it("leads to where the colours get their meaning", async () => {
    await show();
    await s!.press("More");
    const link = document.querySelector<HTMLAnchorElement>(".hl-more a")!;
    expect([link.textContent, link.getAttribute("href")]).toEqual(["Change what the colours do", "#/settings?section=colours"]);
  });
  it("copies what is shown as Markdown", async () => {
    await show();
    await s!.press("Confusing 2");
    await s!.press("More");
    await s!.press("Copy these as Markdown");
    expect(copied.mock.calls[0][0]).toContain("perhaps four");
    expect(copied.mock.calls[0][0]).not.toContain("spotlight");
    expect(last().msg).toBe("Notes copied as Markdown");
    await s!.press("All 6");
    await s!.press("Copy as Markdown");
    expect(copied.mock.calls[1][0]).toContain("spotlight");
  });
});

describe("going through them", () => {
  it("one after the other, with the text in view", async () => {
    await show();
    s!.button("Go through them")!.focus();
    await s!.press("Go through them");
    expect(bar()!.querySelector(".rx-say")!.textContent).toBe("Important 1 of 6: Everyone loses the thread now and then.");
    expect([document.activeElement?.getAttribute("aria-label"), s!.button("Previous one")!.getAttribute("aria-disabled")]).toEqual(["Next one", "true"]);
    expect(CSS.highlights.get("after-here")).toBeTruthy();
    await s!.press("Next one");
    expect(bar()!.textContent).toContain("New knowledge 2 of 6: Attention works like a spotlight.. Your note: Like my torch.");
    const key = (k: string) => s!.act(() => bar()!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
    await key("ArrowRight");
    await key("ArrowLeft");
    expect(bar()!.textContent).toContain("2 of 6");
    // One that goes meanwhile is left out.
    await s!.act(() => s!.api.remove("memory"));
    expect(bar()!.textContent).toContain("2 of 5");
    await key("Escape");
    expect([bar(), document.activeElement?.textContent, CSS.highlights.has("after-here")]).toEqual([null, "Go through them", false]);
  });
  it("only through the ones that are shown, and ends with Done", async () => {
    await show();
    await s!.press("#exam 2");
    await s!.press("Go through them");
    await s!.press("Next one");
    expect(bar()!.textContent).toContain("2 of 2");
    await s!.press("Done");
    expect(bar()).toBeNull();
  });
});

describe("one highlight", () => {
  it("gets a note, which is kept when the list changes under it", async () => {
    await show();
    await on("thread", "Add note");
    const box = () => item("thread").querySelector("textarea");
    expect(document.activeElement).toBe(box());
    await s!.act(() => typeInto(box(), "  This is me.  "));
    await on("thread", "Save note");
    expect([now("thread")!.note, last().msg, document.activeElement?.textContent]).toEqual(["This is me.", "Note saved", "Edit note"]);
    await on("thread", "Edit note");
    await s!.act(() => typeInto(box(), "This is me, always."));
    await s!.press("Confusing 2");
    expect(now("thread")!.note).toBe("This is me, always.");
  });
  it("gets tags: typed, picked from those in use, and taken off again", async () => {
    await show();
    await on("thread", "More actions");
    await on("thread", "Add a tag");
    await s!.act(() => typeInto(item("thread").querySelector("input"), "#mine, Exam"));
    await on("thread", "Add tag");
    expect(now("thread")!.tags).toEqual(["mine", "Exam"]);
    await on("thread", "Edit tags");
    await on("thread", "#light");
    expect(now("thread")!.tags).toEqual(["mine", "Exam", "light"]);
    await on("thread", "Edit tags");
    await on("thread", "Remove the tag mine");
    await on("thread", "Done");
    expect(now("thread")!.tags).toEqual(["Exam", "light"]);
    expect(chips()).toContain("#Exam 3");
  });
  it("goes to the notepad, or away and back", async () => {
    await show();
    await on("spotlight", "More actions");
    await on("spotlight", "To notepad");
    expect(noted.mock.calls[0][0].id).toBe("light");
    await on("spotlight", "Remove");
    expect([now("light"), last().msg, document.activeElement?.id]).toEqual([undefined, "Highlight removed", "rp-panel-highlights"]);
    await s!.act(() => last().action!.run());
    expect([now("light")?.note, last().msg]).toEqual(["Like my torch.", "Highlight restored"]);
  });
  it("shows what came of it, and opens that", async () => {
    await addCard({ docId: "d1", highlightId: "light", front: "Attention works like a {{spotlight}}.", back: "spotlight", kind: "cloze" });
    await addTask({ docId: "d1", highlightId: "testing", text: "Test myself", done: true });
    await show();
    expect(item("Testing yourself").textContent).toContain("Action, done");
    await on("spotlight", "Flashcard");
    expect(document.querySelector(".rx-sheet h2")!.textContent).toBe("Flashcard");
    await s!.press("Close");
    await on("Testing yourself", "Action, done");
    expect(document.querySelector<HTMLTextAreaElement>(".rx-sheet textarea")!.value).toBe("Test myself");
  });
});

describe("Hide on the page", () => {
  it("is remembered on this device; the list keeps them all", async () => {
    await show();
    await s!.press("More");
    await s!.press("Hide on the page");
    expect([document.documentElement.dataset.marks, items().length, s!.button("Hide on the page")!.getAttribute("aria-checked")]).toEqual(["off", 6, "true"]);
    await s!.close();
    expect(document.documentElement.dataset.marks).toBeUndefined();
    await show();
    expect(document.documentElement.dataset.marks).toBe("off");
    await s!.press("Show them");
    expect([document.documentElement.dataset.marks, document.querySelector(".hl-off")]).toEqual([undefined, null]);
  });
});

describe("highlights whose words have changed", () => {
  it("stand apart with their words, and can be searched for", async () => {
    await show({ highlights: [...LIST, GONE] });
    const group = document.querySelector(".hl-lost")!;
    expect(group.textContent).toContain("Couldn’t find these on the page");
    expect(group.textContent).toContain("Readers who take a walk between two chapters");
    expect(group.querySelector("button.jump")).toBeNull();
    await on("Readers who", "Search for it");
    expect(searched).toHaveBeenCalledWith("remember");
    // It isn't one of those to go through.
    await s!.press("Go through them");
    expect(bar()!.textContent).toContain("of 6");
  });
  it("can be marked again where the words come closest", async () => {
    await show({ highlights: [mark("old", "blue", "Testing yourself is the strongest of all the habits there are.", { start: 300, end: 362, note: "Keep me" })] });
    await on("Testing yourself", "Search for it");
    expect([searched.mock.calls.length, document.querySelector(".rx-offer")!.textContent]).toEqual([0, "Is this the place?You marked “Testing yourself is the strongest of all the habits there are.”Mark it here"]);
    await s!.press("Mark it here");
    expect(now("old")).toMatchObject({ text: "Testing yourself is the strongest of these habits.", note: "Keep me", color: "blue" });
    expect([document.querySelector(".hl-lost"), last().msg]).toEqual([null, "Marked here again"]);
  });
});

describe("Important: the summary of each section", () => {
  it("puts them together under their headings", async () => {
    await show();
    await s!.press("Important 3");
    expect([...document.querySelectorAll(".hl-part summary")].map((x) => x.textContent)).toEqual(["IntroductionYou’re here1", "What attention does1", "What helps1"]);
    expect([...document.querySelectorAll<HTMLDetailsElement>(".hl-part")].every((d) => d.open)).toBe(true);
    expect(s!.button("Write it as a short summary")).toBeNull();
  });
  it("AI writes one when it is asked, from these passages alone, and it is kept", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: { summary: "Working memory is small.", points: [], terms: [] } });
    const highlights = [...LIST, mark("ideas", "yellow", "It holds only a few ideas at once")];
    await show({ highlights });
    await s!.press("Important 4");
    expect(ai.asked).not.toHaveBeenCalled();
    await s!.press("Write it as a short summary");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(ai.asked.mock.calls[0][1]);
    expect(sent).toContain("It holds only a few ideas at once");
    expect(sent).not.toContain("spotlight");
    expect(document.querySelector(".hl-summary")!.textContent).toContain("Working memory is small.Written by AI (Test)");
    await s!.close();
    await show({ highlights });
    await s!.press("Important 4");
    expect(document.querySelector(".hl-summary")!.textContent).toContain("Working memory is small.");
    // Something else is marked: it says that it is from before, and can be written again.
    await s!.act(() => s!.api.remove("memory"));
    expect(document.querySelector(".hl-summary")!.textContent).toContain("What you marked has changed since then.");
    expect(ai.asked).toHaveBeenCalledTimes(1);
  });
});

describe("Confusing: clear these up", () => {
  it("explains each one; what is clear goes, or keeps its note without the colour", async () => {
    await show();
    await s!.press("Confusing 2");
    await s!.press("Clear these up");
    expect([bar()!.textContent!.includes("1 of 2"), explained.mock.calls.length]).toEqual([true, 1]);
    expect(explained.mock.calls[0][0]).toMatchObject({ offset: s!.api.text().indexOf("perhaps four") });
    await s!.press("It’s clear now");
    expect([now("four")!.color, now("four")!.note, last().msg]).toEqual(["slate", "Why four?", "Cleared up. Its note is kept"]);
    expect([bar()!.textContent!.includes("1 of 1"), explained.mock.calls.length]).toEqual([true, 2]);
    await s!.press("It’s clear now");
    expect([now("effect"), bar(), last().msg]).toEqual([undefined, null, "Cleared up, so the highlight is gone"]);
    await s!.act(() => last().action!.run());
    expect([now("effect")?.color, bar()!.textContent!.includes("1 of 1")]).toEqual(["coral", true]);
  });
});

describe("flashcards for older highlights", () => {
  it("are made at one press, and gone again with Undo", async () => {
    await show({ highlights: [...LIST, mark("rest", "blue", "It makes a small area bright and leaves the rest in the dark."), mark("word", "orange", "spotlight")] });
    expect(await cards()).toEqual([]);
    await s!.press("More");
    await s!.press("Make 3 flashcards from these");
    await until(() => last()?.msg === "3 flashcards made");
    expect((await cards()).map((c) => [c.highlightId, c.kind, c.source]).sort()).toEqual([["light", "cloze", "auto"], ["rest", "cloze", "auto"], ["word", "word", "auto"]]);
    expect([last().msg, s!.button("Make 3 flashcards from these")]).toEqual(["3 flashcards made", null]);
    await s!.act(() => last().action!.run());
    await until(() => last().msg === "3 flashcards removed");
    expect([await cards(), last().msg]).toEqual([[], "3 flashcards removed"]);
  });
  it("are made of many at once, one for each word, and what couldn’t be saved can be tried again", async () => {
    const many = Array.from({ length: 30 }, (_, i) => mark(`n${i}`, "blue", "Attention works like a spotlight."));
    await show({ highlights: [...many, mark("w1", "orange", "spotlight"), mark("w2", "orange", "spotlight", { start: 40 })] });
    vi.spyOn(db().cards, "put").mockRejectedValueOnce(new Error("No room left."));
    await s!.press("More");
    await s!.press("Make 32 flashcards from these");
    await until(() => last());
    expect([last().msg, (await cards()).length]).toEqual(["Not all flashcards could be made. No room left.", 0]);
    vi.restoreAllMocks();
    await s!.press("Make 32 flashcards from these");
    await until(() => last().msg.endsWith("made"));
    expect([last().msg, (await cards()).filter((c) => c.kind === "word").map((c) => c.front)]).toEqual(["31 flashcards made", ["spotlight"]]);
    expect(document.activeElement?.id).toBe("rp-panel-highlights");
  });
  it("stand in sight where a colour makes cards, and only for those without one", async () => {
    await addCard({ docId: "d1", highlightId: "light", front: "A", back: "B" });
    await show({ highlights: [...LIST, mark("rest", "blue", "It makes a small area bright and leaves the rest in the dark.")] });
    await s!.press("New knowledge 2");
    await s!.press("Make a flashcard from this");
    await until(() => last());
    expect(await cards()).toHaveLength(2);
    expect(last().msg).toBe("1 flashcard made");
  });
});
