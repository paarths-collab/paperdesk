// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { keep, updateCard, updateTask } from "../../lib/study";
import type { Card, Highlight, Task } from "../../lib/types";
import { useCommand } from "../reader";
import { selectWords, showPart, type ShowOptions, type Shown } from "../test-reader";
import { AfterHighlight } from "./AfterHighlight";
import { saveHighlight } from "../highlightSaves";
import { hideMarks } from "./hide";
import { patient } from "./test-patient";
import * as define from "./define";

const ai = vi.hoisted(() => ({ on: false, asked: vi.fn() }));
vi.mock("../../lib/ai", async (original) => ({
  ...(await original<typeof import("../../lib/ai")>()),
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", available: ai.on }),
  askAi: ai.asked, askData: ai.asked,
}));

let s: Shown | null = null;
const explained = vi.fn();
/** The part that explains things, when it is there. */
function Explains() { useCommand("explain", (arg) => { explained(arg); }); return null; }
const show = async (o: ShowOptions = {}, extra?: React.ReactNode) => (s = patient(await showPart(<><AfterHighlight />{extra}</>, o)));
beforeEach(async () => { localStorage.clear(); hideMarks(false); ai.on = false; ai.asked.mockReset(); explained.mockReset(); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s?.close(); s = null; });

const cards = async (all = false): Promise<Card[]> => (await db().cards.toArray()).filter((c) => all || !c.deleted);
const tasks = async (all = false): Promise<Task[]> => (await db().tasks.toArray()).filter((t) => all || !t.deleted);
/** Marks words of the article in a colour, as the toolbar does. */
async function mark(text: string, color: string): Promise<Highlight> {
  selectWords(s!.page, text);
  await s!.run("highlight", { color });
  return s!.r.list.find((h) => h.text === text)!;
}
const last = () => s!.toasts[s!.toasts.length - 1];
const NEW = "blue", ACTION = "mint", WORD = "orange", CONFUSING = "coral", IMPORTANT = "yellow", IDEA = "purple";

describe("New knowledge", () => {
  it("becomes a flashcard at once, without AI", async () => {
    await show();
    const h = await mark("Psychologists call this the testing effect.", NEW);
    const [c, ...more] = await cards();
    expect(more).toEqual([]);
    expect(c).toMatchObject({ docId: "d1", highlightId: h.id, source: "auto", kind: "cloze", back: "testing effect", reviews: 0 });
    expect(c.front).toBe("Testing yourself is the strongest of these habits. Psychologists call this the {{testing effect}}.");
    expect(c.due).toBeGreaterThan(Date.now());
    expect(s!.toasts.map((t) => t.msg)).toEqual(["Flashcard made"]);
    expect(last().action?.label).toBe("Edit");
    expect(ai.asked).not.toHaveBeenCalled();
  });
  it("asks what a part is about when its heading is marked", async () => {
    await show({ html: "<h2>What helps</h2><h3>Testing</h3><p>Testing yourself is the strongest of these habits.</p><h2>Sources</h2><p>Nobody is ever going to ask for this line about the sources.</p>" });
    await mark("What helps", NEW);
    expect(await cards()).toMatchObject([{ kind: "basic", front: "What is “What helps” about?", back: "Testing yourself is the strongest of these habits.", context: "" }]);
    // A few words out of a heading are only those words.
    await mark("Sour", NEW);
    expect((await cards()).map((c) => c.front)).toContain("What is “Sources” about?"); // grown to the whole word, which is all of it
  });
  it("goes with the highlight when it is undone, and comes back with it", async () => {
    await show();
    await mark("Attention works like a spotlight.", NEW);
    const [made] = await cards();
    await s!.run("undo");
    expect(await cards()).toEqual([]);
    await s!.run("redo");
    expect(await cards()).toMatchObject([{ id: made.id, front: made.front }]);
    // …as often as you like, and without a word about it.
    await s!.run("undo"); await s!.run("redo"); await s!.run("undo");
    expect(await cards()).toEqual([]);
    expect(s!.toasts.map((t) => t.msg)).toEqual(["Flashcard made"]);
  });
  it("goes when the highlight is removed, and comes back when it is put back", async () => {
    await show();
    const h = await mark("Attention works like a spotlight.", NEW);
    await s!.act(() => s!.api.remove(h.id));
    expect(await cards()).toEqual([]);
    await s!.act(() => s!.api.putBack(h));
    expect(await cards()).toHaveLength(1);
    // Nothing new was made: it is the same card.
    expect(await cards(true)).toHaveLength(1);
  });
  it("stays when it was edited or answered", async () => {
    await show();
    await mark("Attention works like a spotlight.", NEW);
    const [c] = await cards();
    // An hour later…
    await db().cards.update(c.id, { created: c.created - 3_600_000, updatedAt: c.updatedAt - 3_600_000 });
    await updateCard(c.id, { back: "a spotlight, or a torch" });
    await s!.run("undo");
    expect(await cards()).toMatchObject([{ back: "a spotlight, or a torch" }]);
    await s!.run("redo");
    expect(await cards()).toHaveLength(1);
    await updateCard(c.id, { created: Date.now(), reviews: 1, last: Date.now() });
    await s!.run("undo");
    expect(await cards()).toHaveLength(1);
  });
});

describe("the other meanings", () => {
  it("Actionable: one tidy line in the list of actions", async () => {
    await show({ html: "<h2>What helps</h2><p>You should put the phone in another room. It helps.</p>" });
    const h = await mark("You should put the phone in another room.", ACTION);
    expect(await tasks()).toMatchObject([{ text: "Put the phone in another room", docId: "d1", highlightId: h.id, due: 0, repeat: "", done: false }]);
    expect(last().msg).toBe("Added to your actions");
    await s!.run("undo");
    expect(await tasks()).toEqual([]);
    await s!.run("redo");
    expect(await tasks()).toHaveLength(1);
    // Once it is ticked it is yours.
    const [t] = await tasks();
    await updateTask(t.id, { done: true, doneAt: Date.now() });
    await s!.run("undo");
    expect(await tasks()).toHaveLength(1);
  });
  it("New vocabulary: a word card that asks for its meaning", async () => {
    await show();
    const h = await mark("spotlight", WORD);
    expect(await cards()).toMatchObject([{ kind: "word", front: "spotlight", back: "", context: "Attention works like a spotlight.", highlightId: h.id, source: "auto" }]);
    expect(last()).toMatchObject({ msg: "Added to your words", action: { label: "Add meaning" } });
    await s!.act(() => last().action!.run());
    expect(document.querySelector(".rx-sheet h2")!.textContent).toBe("Look up");
  });
  it("New vocabulary: the same word a second time leads to the card there is", async () => {
    await show({ html: "<p>The ennui was great. Nobody likes ennui, they say here.</p>" });
    await mark("ennui", WORD);
    const p = s!.page.querySelector("p")!.firstChild as Text, i = p.data.lastIndexOf("ennui");
    window.getSelection()!.setBaseAndExtent(p, i, p, i + 5);
    await s!.run("highlight", { color: WORD });
    expect(s!.r.list).toHaveLength(2);
    expect(await cards()).toHaveLength(1);
    expect(last().msg).toBe("“ennui” is already in your words");
  });
  it("New vocabulary: a meaning that was looked up before makes the card the AI's, and Undo still takes it back", async () => {
    await show();
    const known = vi.spyOn(define, "knownMeaning").mockResolvedValueOnce("a beam of light");
    await mark("spotlight", WORD);
    expect(await cards()).toMatchObject([{ back: "a beam of light", source: "ai" }]);
    await s!.run("undo");
    expect(await cards()).toEqual([]);
    known.mockRestore();
  });
  it("New vocabulary: a whole sentence becomes an ordinary flashcard", async () => {
    await show();
    await mark("Working memory is the other half of the story.", WORD);
    expect(await cards()).toMatchObject([{ kind: "cloze" }]);
    expect(last().msg).toBe("Flashcard made");
  });
  it("Confusing: offers to explain, once asked does it, and stops offering when it isn’t wanted", async () => {
    await show({}, <Explains />);
    const h = await mark("It makes a small area bright and leaves the rest in the dark.", CONFUSING);
    expect(s!.r.offers).toMatchObject([{ text: "Shall I explain this?", detail: "It’s kept to clear up later, either way." }]);
    expect(explained).not.toHaveBeenCalled();
    await s!.press("Explain");
    const at = s!.api.get(h.id)!._pos!;
    expect(explained).toHaveBeenCalledWith({ offset: at[0], end: at[1] });
    expect(s!.r.offers).toEqual([]);
    // Waved away twice: enough for this sitting.
    for (const text of ["Attention works like a spotlight.", "Working memory is the other half of the story."]) { await mark(text, CONFUSING); await s!.press("Not now"); }
    await mark("Testing yourself is the strongest of these habits.", CONFUSING);
    expect(s!.r.offers).toEqual([]);
    expect(await cards()).toEqual([]);
  });
  it("Confusing: the offer goes with the highlight, and doesn’t come while an explanation is open", async () => {
    await show();
    await mark("Attention works like a spotlight.", CONFUSING);
    await s!.run("undo");
    expect(s!.r.offers).toEqual([]);
    await s!.act(() => s!.r.setSheet("explain"));
    await mark("Attention works like a spotlight.", CONFUSING);
    expect(s!.r.offers).toEqual([]);
  });
  it("Important and Interesting idea: said the first three times, then quietly kept", async () => {
    await show();
    await mark("Everyone loses the thread now and then.", IMPORTANT);
    await mark("Attention works like a spotlight.", IMPORTANT);
    await mark("Working memory", IDEA);
    await mark("Testing yourself", IMPORTANT);
    await mark("Psychologists", IMPORTANT);
    expect(s!.toasts.map((t) => t.msg)).toEqual(["Kept for this section’s summary", "Kept for this section’s summary", "Kept with your ideas", "Kept for this section’s summary"]);
    // The ones that make something always say so.
    for (const w of ["habits", "effect", "half", "area", "dark"]) await mark(w, WORD);
    expect(s!.toasts.slice(4).map((t) => t.msg)).toEqual(Array(5).fill("Added to your words"));
  });
  it("does nothing for a plain colour, and follows the meanings someone chose", async () => {
    await show({ settings: { meanings: { yellow: { label: "Learn", does: "new" }, blue: { label: "Just blue", does: "none" } } } });
    await mark("Attention works like a spotlight.", "blue");
    await mark("Working memory is the other half of the story.", "coral");
    expect(await cards()).toEqual([]);
    expect(s!.toasts).toEqual([]);
    await mark("Psychologists call this the testing effect.", "yellow");
    expect(await cards()).toHaveLength(1);
  });
});

describe.each([["with AI", true], ["without AI", false]])("every colour, %s", (_, on) => {
  it("does the same, and nothing is asked before somebody presses for it", async () => {
    ai.on = on;
    await show({}, <Explains />);
    await mark("Attention works like a spotlight.", NEW);
    await mark("Testing yourself is the strongest of these habits.", ACTION);
    await mark("the thread", WORD);
    expect((await cards()).map((c) => [c.kind, c.front, c.back, c.source]).sort()).toEqual([["cloze", "Attention works like a {{spotlight}}.", "spotlight", "auto"], ["word", "the thread", "", "auto"]]);
    expect((await tasks()).map((t) => t.text)).toEqual(["Testing yourself is the strongest of these habits"]);
    // Where a word's meaning would come from is the only difference.
    expect(last()).toMatchObject({ msg: "Added to your words", action: { label: on ? "Look up" : "Add meaning" } });
    await mark("Working memory is the other half of the story.", CONFUSING);
    expect([s!.r.offers.map((o) => o.text), explained.mock.calls.length]).toEqual([["Shall I explain this?"], 0]);
    await s!.press("Explain");
    expect(explained).toHaveBeenCalledOnce();
    await mark("nothing on it has stayed with you", IMPORTANT);
    await mark("Psychologists", IDEA);
    expect(s!.toasts.slice(-2).map((t) => t.msg)).toEqual(["Kept for this section’s summary", "Kept with your ideas"]);
    expect([(await cards()).length, (await tasks()).length]).toEqual([2, 1]);
    expect(ai.asked).not.toHaveBeenCalled();
  });
});

describe("changing the colour", () => {
  it("does what the new meaning says and takes back what the old one made", async () => {
    await show();
    const h = await mark("Testing yourself is the strongest of these habits.", NEW);
    await s!.act(() => s!.api.update(h.id, { color: ACTION }));
    expect([await cards(), (await tasks()).length]).toEqual([[], 1]);
    expect(last().msg).toBe("Flashcard changed to an action");
    await s!.run("undo");
    expect([(await cards()).length, await tasks()]).toEqual([1, []]);
    await s!.run("redo");
    expect([await cards(), (await tasks()).length]).toEqual([[], 1]);
    expect(s!.toasts).toHaveLength(2);
  });
  it("offers to keep what would go when nothing comes instead", async () => {
    await show();
    const h = await mark("Testing yourself is the strongest of these habits.", NEW);
    await s!.act(() => s!.api.update(h.id, { color: IMPORTANT }));
    expect(await cards()).toEqual([]);
    expect(last()).toMatchObject({ msg: "Flashcard removed", action: { label: "Keep it" } });
    await s!.act(() => last().action!.run());
    expect(await cards()).toMatchObject([{ source: "me" }]);
    // Now it is the person's own.
    await s!.act(() => s!.api.remove(h.id));
    expect(await cards()).toHaveLength(1);
  });
  it("does nothing for another colour with the same meaning, a note or a tag", async () => {
    await show({ settings: { meanings: { blue: { label: "", does: "new" }, cyan: { label: "", does: "new" } } } });
    const h = await mark("Testing yourself is the strongest of these habits.", NEW);
    await s!.act(() => s!.api.update(h.id, { color: "cyan" }));
    await s!.act(() => s!.api.update(h.id, { note: "Yes" }));
    expect(await cards()).toHaveLength(1);
    expect(s!.toasts).toHaveLength(1);
  });
  it("makes a card afresh when someone removed it and picks the meaning again", async () => {
    await show();
    const h = await mark("Testing yourself is the strongest of these habits.", NEW), [c] = await cards();
    await updateCard(c.id, { reviews: 3, deleted: true });
    await s!.act(() => s!.api.update(h.id, { color: IDEA }));
    await s!.act(() => s!.api.update(h.id, { color: NEW }));
    expect(await cards()).toMatchObject([{ id: c.id, reviews: 0, history: [] }]);
  });
});

describe("only new highlights", () => {
  const old = (id: string, text: string, color: string): Highlight => ({ id, docId: "d1", color, note: "", start: 0, end: 0, text, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });
  it("nothing for those that were there, or that arrive from another device", async () => {
    await show({ highlights: [old("a", "Attention works like a spotlight.", NEW)] });
    await s!.act(() => s!.api.setHighlights([old("a", "Attention works like a spotlight.", NEW), old("b", "Put it down.", ACTION), old("c", "Working memory", CONFUSING)]));
    expect([await cards(true), await tasks(true), s!.toasts, s!.r.offers]).toEqual([[], [], [], []]);
    // Undo after removing an old one brings back the highlight, not a card.
    await s!.act(() => s!.api.remove("a"));
    await s!.run("undo");
    expect(s!.r.list.some((h) => h.id === "a")).toBe(true);
    expect(await cards(true)).toEqual([]);
  });
  it("but a new colour on an old one counts, because someone picked it", async () => {
    await show({ highlights: [old("a", "Attention works like a spotlight.", IMPORTANT)] });
    await s!.act(() => s!.api.update("a", { color: NEW }));
    expect(await cards()).toMatchObject([{ id: "a:card", highlightId: "a" }]);
  });
});

describe("what is said", () => {
  it("mentions the note that came with it", async () => {
    await show({ settings: { colors: [NEW] } });
    await s!.act(() => { selectWords(s!.page, "Working memory is the other half of the story."); const a = s!.api.anchorFrom(window.getSelection()!.getRangeAt(0))!; s!.api.add(a, { note: "So true", color: NEW }); });
    expect(last().msg).toBe("Note saved, flashcard made");
  });
  it("says so when highlights are out of sight", async () => {
    await show({ html: "<p>Everyone loses the thread now and then. You reach the bottom of a page.</p>" });
    await s!.act(() => hideMarks(true));
    expect(document.documentElement.dataset.marks).toBe("off");
    await mark("Everyone loses the thread now and then.", IMPORTANT);
    expect(last()).toMatchObject({ msg: "Kept for the summary. Highlights are hidden on the page.", action: { label: "Show them" } });
    await s!.act(() => last().action!.run());
    expect(document.documentElement.dataset.marks).toBeUndefined();
    await s!.act(() => hideMarks(true));
    await s!.close(); s = null;
    // Other pages don't know about it.
    expect(document.documentElement.dataset.marks).toBeUndefined();
  });
  it("fills in a meaning that was looked up before", async () => {
    await show();
    await mark("spotlight", WORD);
    const [c] = await cards();
    await s!.run("undo");
    const { lookedUp } = await import("./define"), { passageAt } = await import("./make"), { textKey } = await import("../../lib/once");
    const i = s!.api.text().indexOf("spotlight"), p = passageAt(s!.api, i, i + 9);
    await keep("d1", "define", `${i}-${textKey(["spotlight", "Attention works like a spotlight.", "English"].join("\n"))}`, { word: "spotlight", kind: "noun", meaning: "a strong lamp", here: "what attention is like", example: "", translation: "" }, "Test AI");
    expect((await lookedUp("d1", p))?.data.meaning).toBe("a strong lamp");
    await db().cards.delete(c.id);
    await mark("spotlight", WORD);
    expect(await cards()).toMatchObject([{ front: "spotlight", back: "a strong lamp" }]);
    expect(last().action?.label).toBe("Edit");
    expect(ai.asked).not.toHaveBeenCalled();
  });
  it("says plainly when a card can’t be saved; the highlight stays", async () => {
    await show();
    const put = vi.spyOn(db().cards, "put").mockRejectedValue(new Error("This device has no room left."));
    await mark("Attention works like a spotlight.", NEW);
    expect(last().msg).toBe("The highlight is there, but a flashcard couldn’t be made. This device has no room left.");
    expect(s!.r.list).toHaveLength(1);
    put.mockRestore();
  });
  it("makes nothing and doesn’t claim the highlight is there when the highlight itself can’t be stored; then both follow", async () => {
    await show();
    // As the reading screen does.
    s!.api.on("op", ({ highlight }) => { void saveHighlight({ ...highlight, docId: "d1" }).catch(() => {}); });
    const disk = vi.spyOn(db().highlights, "put").mockImplementation(() => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); });
    await mark("Attention works like a spotlight.", NEW);
    expect(await cards()).toEqual([]);
    expect(s!.toasts).toEqual([]);
    disk.mockRestore();
    await vi.waitFor(async () => expect(await cards()).toHaveLength(1), { timeout: 8000 });
    expect(await db().highlights.count()).toBe(1);
  }, 15_000);
});
