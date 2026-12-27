// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError } from "../../lib/ai";
import { db } from "../../lib/db";
import { dayStart, daysLater } from "../../lib/recall";
import { addCard, addTask } from "../../lib/study";
import type { Card, Task } from "../../lib/types";
import * as places from "../../ui/actions/places";
import { useCommand, useReader } from "../reader";
import { selectWords, showPart, typeInto, type ShowOptions, type Shown } from "../test-reader";
import { AfterHighlight } from "./AfterHighlight";
import { firstDay } from "./TaskSheet";
import { dayMark } from "../../lib/tasks";
import { patient } from "./test-patient";

const ai = vi.hoisted(() => ({ on: false, asked: vi.fn() }));
vi.mock("../../lib/ai", async (original) => ({
  ...(await original<typeof import("../../lib/ai")>()),
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", available: ai.on }),
  askAi: ai.asked, askData: ai.asked,
}));

let s: Shown | null = null;
const explained = vi.fn();
function Explains() { useCommand("explain", (arg) => { explained(arg); }); return null; }
const show = async (o: ShowOptions = {}) => (s = patient(await showPart(<><AfterHighlight /><Explains /></>, o)));
beforeEach(async () => { localStorage.clear(); ai.on = false; ai.asked.mockReset(); explained.mockReset(); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s?.close(); s = null; });

const cards = async (): Promise<Card[]> => (await db().cards.toArray()).filter((c) => !c.deleted);
const tasks = async (): Promise<Task[]> => (await db().tasks.toArray()).filter((t) => !t.deleted);
const sheet = () => document.querySelector<HTMLElement>(".rx-sheet");
const title = () => sheet()?.querySelector("h2")?.textContent;
const fields = () => [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(".rx-sheet :is(textarea, input)")];
const last = () => s!.toasts[s!.toasts.length - 1];
const disabled = (name: string) => (s!.button(name) as HTMLButtonElement).disabled;
/** Selects words and picks one of the buttons behind ⋯. */
async function use(id: "card" | "task" | "define", words: string) {
  await s!.act(() => selectWords(s!.page, words));
  await s!.act(() => document.querySelector<HTMLElement>(`.kit-toolbar [data-act="${id}"]`)!.click());
}
const word = (w: string) => [...document.querySelectorAll<HTMLElement>(".af-gap button")].find((b) => b.textContent === w)!;
const TESTING = "Psychologists call this the testing effect.";

describe("the toolbar", () => {
  it("has the three behind ⋯, so it stays small", async () => {
    await show();
    const extra = (where: string) => [...document.querySelectorAll(`.kit-toolbar [data-extra="${where}"] button`)].map((b) => b.textContent);
    expect(extra("more")).toEqual(["Flashcard", "Action", "Look up"]);
    expect(extra("main")).toEqual([]);
  });
});

describe("Flashcard", () => {
  it("opens with one already made, and Save is all there is to do", async () => {
    await show();
    await use("card", TESTING);
    expect(title()).toBe("Flashcard");
    expect(document.querySelector(".af-gap")!.textContent).toContain("testing");
    await s!.press("Save");
    expect(sheet()).toBeNull();
    expect(await cards()).toMatchObject([{ docId: "d1", highlightId: "", source: "me", kind: "cloze", back: "testing effect", front: "Testing yourself is the strongest of these habits. Psychologists call this the {{testing effect}}." }]);
    expect(last().msg).toBe("Flashcard made");
    expect(ai.asked).not.toHaveBeenCalled();
    expect(s!.button("Suggest with AI")).toBeNull();
  });
  it("hides the words that are tapped; one must be hidden and some must stay", async () => {
    await show();
    await use("card", "Attention works like a spotlight.");
    expect(word("spotlight.").getAttribute("aria-pressed")).toBe("true");
    await s!.act(() => word("spotlight.").click());
    expect([disabled("Save"), sheet()!.textContent!.includes("Tap the word you want to be asked for.")]).toEqual([true, true]);
    await s!.act(() => word("works").click());
    // The keyboard goes from word to word.
    const group = document.querySelector<HTMLElement>(".af-gap")!;
    await s!.act(() => { word("works").focus(); group.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(document.activeElement?.textContent).toBe("like");
    await s!.press("Save");
    expect((await cards())[0]).toMatchObject({ front: "Attention {{works}} like a spotlight.", back: "works" });
  });
  it("can be a question, and keeps both sides while the other kind is looked at", async () => {
    await show();
    await use("card", "Attention works like a spotlight.");
    await s!.press("Question");
    const [q, a] = fields();
    expect([q.value, a.value]).toEqual(["What does “What attention does” say about attention?", "Attention works like a spotlight."]);
    await s!.act(() => typeInto(q, "What is attention like?"));
    await s!.act(() => typeInto(a, "A spotlight"));
    await s!.press("Hide a word");
    await s!.press("Question");
    expect(fields().map((f) => f.value)).toEqual(["What is attention like?", "A spotlight"]);
    await s!.act(() => typeInto(fields()[1], "  "));
    expect(disabled("Save")).toBe(true);
    await s!.act(() => typeInto(fields()[1], "A spotlight"));
    await s!.press("Save");
    expect((await cards())[0]).toMatchObject({ kind: "basic", front: "What is attention like?", back: "A spotlight", context: "Attention works like a spotlight.", source: "me" });
  });
  it("AI suggests only when it is asked, and only what the text really says", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: { cards: [
      { front: "What do psychologists call it?", back: "The testing effect", quote: "Psychologists call this the testing effect" },
      { front: "Who found it?", back: "Nobody knows", quote: "It was found by a team in another century altogether" },
    ] } });
    await show();
    await use("card", TESTING);
    expect(ai.asked).not.toHaveBeenCalled();
    await s!.press("Suggest with AI");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect([...document.querySelectorAll(".af-ideas .rx-tile")].map((b) => b.querySelector("b")!.textContent)).toEqual(["What do psychologists call it?"]);
    expect(sheet()!.textContent).toContain("Written by AI (Test)");
    await s!.press("What do psychologists call it?");
    expect(fields().map((f) => f.value)).toEqual(["What do psychologists call it?", "The testing effect"]);
    await s!.press("Save");
    expect((await cards())[0]).toMatchObject({ source: "ai", kind: "basic", back: "The testing effect" });
    // Kept: the same passage doesn't cost anything the second time.
    await use("card", TESTING);
    await s!.press("Suggest with AI");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".af-ideas .rx-tile")).toHaveLength(1);
  });
  it("says what went wrong with the AI, and the card can be made without it", async () => {
    ai.on = true;
    ai.asked.mockRejectedValue(new AiError("limit", ""));
    await show();
    await use("card", TESTING);
    await s!.press("Suggest with AI");
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toContain("You’ve reached today’s limit");
    await s!.press("Save");
    expect(await cards()).toHaveLength(1);
  });
  it("changes a card that is there, keeps where it came from, and can take it away and back", async () => {
    const c = await addCard({ docId: "d1", highlightId: "h9", front: "Memory is {{small}}.", back: "small", kind: "cloze", source: "auto", context: "Memory is small. That is fine." });
    await show();
    await s!.act(() => s!.r.emit("made", { card: c.id }));
    expect([title(), !!s!.button("Remove")]).toEqual(["Flashcard", true]);
    await s!.act(() => word("Memory").click());
    await s!.press("Save");
    expect(await cards()).toMatchObject([{ id: c.id, highlightId: "h9", front: "{{Memory}} is {{small}}.", back: "Memory, small", source: "me", context: "Memory is small. That is fine.", due: c.due }]);
    expect(last().msg).toBe("Flashcard saved");
    await s!.act(() => s!.r.emit("made", { card: c.id }));
    await s!.press("Remove");
    expect([await cards(), last().msg]).toEqual([[], "Flashcard removed"]);
    await s!.act(() => last().action!.run());
    expect(await cards()).toHaveLength(1);
  });
  it("stays open and says so when it can’t be saved", async () => {
    await show();
    await use("card", TESTING);
    vi.spyOn(db().cards, "put").mockRejectedValueOnce(new Error("No room left."));
    await s!.press("Save");
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toBe("That couldn’t be saved. No room left.");
    vi.restoreAllMocks();
    await s!.press("Save");
    expect(await cards()).toHaveLength(1);
  });
});

describe("Action", () => {
  it("keeps the selected words and offset when an action is rewritten, scheduled and edited again", async () => {
    const quote = "Put your phone in another room before coding.";
    await show({ html: `<p>Interruptions cost time and attention. ${quote}</p>` });
    await use("task", quote);
    await s!.act(() => typeInto(fields()[0], "Leave the phone in the kitchen"));
    await s!.press("Tomorrow");
    await s!.press("Save");
    const [task] = await tasks();
    expect(task).toMatchObject({ docId: "d1", highlightId: "", text: "Leave the phone in the kitchen", due: dayMark(daysLater(Date.now(), 1)) });
    const expected = { offset: s!.api.text().indexOf(quote), snippet: quote };
    expect((await places.placesOf([task])).get(task.id)).toEqual(expected);
    await s!.act(() => s!.r.emit("made", { task: task.id }));
    await s!.act(() => typeInto(fields()[0], "Put phone away at 9"));
    await s!.press("Save");
    expect((await places.placesOf(await tasks())).get(task.id)).toEqual(expected);
  });
  it("rolls back the action when the passage could not be saved, so retry only creates one", async () => {
    await show();
    await use("task", TESTING);
    const failed = vi.spyOn(places, "keepPlace").mockRejectedValueOnce(new Error("No space"));
    try { await s!.press("Save"); } finally { failed.mockRestore(); }
    expect(await tasks()).toEqual([]);
    expect(sheet()?.textContent).toContain("No space");
    await s!.press("Save");
    expect(await tasks()).toHaveLength(1);
    expect((await places.placesOf(await tasks())).size).toBe(1);
  });
  it("is one tidy line, some day, unless something else is picked", async () => {
    await show({ html: "<p>Do this. • You should put the phone in another room.</p>" });
    await use("task", "You should put the phone in another room.");
    expect([title(), fields()[0].value]).toEqual(["Action", "Put the phone in another room"]);
    expect(sheet()!.textContent).not.toContain("Remind me at");
    await s!.press("Save");
    expect(await tasks()).toMatchObject([{ docId: "d1", text: "Put the phone in another room", due: 0, repeat: "", remind: "", done: false }]);
    expect(last().msg).toBe("Added to your actions");
  });
  it("tomorrow at a time; the app says plainly that it can’t ring", async () => {
    await show();
    await use("task", "Testing yourself is the strongest of these habits.");
    await s!.press("Tomorrow");
    expect(sheet()!.textContent).toContain("Paperdesk shows it from then on, when it’s open. It can’t ring or wake your device.");
    await s!.act(() => typeInto(document.querySelector('input[type="time"]'), "18:30"));
    await s!.press("Save");
    expect((await tasks())[0]).toMatchObject({ due: dayMark(daysLater(Date.now(), 1)), remind: "18:30" });
  });
  it("a habit starts today, and some day has no time and no rhythm", async () => {
    await show();
    await use("task", "Testing yourself is the strongest of these habits.");
    await s!.press("Every day");
    expect(s!.button("Today")!.getAttribute("aria-pressed")).toBe("true");
    await s!.act(() => typeInto(document.querySelector('input[type="time"]'), "07:15"));
    await s!.press("Some day");
    expect(s!.button("Once")!.getAttribute("aria-pressed")).toBe("true");
    await s!.press("Save");
    expect((await tasks())[0]).toMatchObject({ due: 0, repeat: "", remind: "" });
  });
  it("a picked date, and weekdays that don’t begin on a Saturday", async () => {
    await show();
    await use("task", "Testing yourself is the strongest of these habits.");
    await s!.press("Pick a date");
    await s!.act(() => typeInto(document.querySelector('input[type="date"]'), ""));
    expect(disabled("Save")).toBe(true);
    await s!.act(() => typeInto(document.querySelector('input[type="date"]'), "2031-05-08"));
    await s!.press("Save");
    expect(new Date((await tasks())[0].due).toDateString()).toBe("Thu May 08 2031");
    const saturday = dayStart(new Date(2031, 4, 10, 12).getTime()), day = (t: number) => new Date(t).toDateString().slice(0, 3);
    expect([day(firstDay(saturday, "weekdays")), day(firstDay(daysLater(saturday, 1), "weekdays")), day(firstDay(saturday, "daily")), firstDay(0, "weekdays")]).toEqual(["Mon", "Mon", "Sat", 0]);
  });
  it("changes one that is there, and can take it away and back", async () => {
    const t = await addTask({ text: "Read a page", docId: "d1", due: daysLater(Date.now(), 3), repeat: "weekly", remind: "09:00" });
    await show();
    await s!.act(() => s!.r.emit("made", { task: t.id }));
    expect(["Pick a date", "Every week"].map((b) => s!.button(b)!.getAttribute("aria-pressed"))).toEqual(["true", "true"]);
    await s!.act(() => typeInto(fields()[0], "Read  two pages"));
    await s!.press("No reminder");
    await s!.press("Save");
    expect(await tasks()).toMatchObject([{ id: t.id, text: "Read two pages", due: t.due, repeat: "weekly", remind: "" }]);
    await s!.act(() => s!.r.emit("made", { task: t.id }));
    await s!.press("Remove");
    expect(await tasks()).toEqual([]);
    await s!.act(() => last().action!.run());
    expect(await tasks()).toHaveLength(1);
  });
});

describe("Look up", () => {
  const EFFECT = { word: "testing effect", kind: "noun", here: "Being asked about something makes it stick.", meaning: "Remembering better after a test.", example: "", translation: "" };
  it("asks what the word means here, once, and adds it to the words", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: EFFECT });
    await show();
    await use("define", "testing effect");
    // The AI is asked only on request.
    expect(ai.asked).not.toHaveBeenCalled();
    await s!.press("What it means here");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(ai.asked.mock.calls[0][0]).toBe("define");
    expect(ai.asked.mock.calls[0][1].prompt).toContain("“testing effect” mean in its sentence?");
    expect(sheet()!.querySelector("mark")!.textContent).toBe("testing effect");
    expect(sheet()!.textContent).toContain(EFFECT.here);
    expect(sheet()!.textContent).toContain("Written by AI (Test)");
    await s!.press("Add to my words");
    expect(await cards()).toMatchObject([{ kind: "word", front: "testing effect", back: EFFECT.meaning, context: TESTING, source: "ai", docId: "d1" }]);
    expect(last().msg).toBe("Added to your words");
    // The answer is kept, and the word is known.
    await use("define", "testing effect");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(sheet()!.textContent).toContain(EFFECT.here);
    expect([sheet()!.textContent!.includes("In your words"), s!.button("Add to my words")]).toEqual([true, null]);
  });
  it("keeps to the word alone when the settings say only words you select, whatever the hook says", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: EFFECT });
    await show({ settings: { ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "passage", sort: false } } });
    await use("define", "testing effect");
    await s!.press("What it means here");
    expect(ai.asked.mock.calls[0][1].context.map((c: { label: string }) => c.label)).toEqual(["Selected passage"]);
  });
  it("without AI there is room for a meaning of one’s own", async () => {
    await show();
    await use("define", "spotlight");
    expect(ai.asked).not.toHaveBeenCalled();
    expect(sheet()!.textContent).toContain("AI isn’t set up on this Paperdesk’s server. Your own words are the easiest to remember.");
    await s!.act(() => typeInto(fields()[0], "A strong narrow light"));
    await s!.press("Add to my words");
    expect(await cards()).toMatchObject([{ kind: "word", front: "spotlight", back: "A strong narrow light", source: "me" }]);
  });
  it("fills in the word that was waiting for its meaning, and doesn’t ask when it has one", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: { ...EFFECT, word: "spotlight" } });
    const waiting = await addCard({ docId: "d1", highlightId: "x", kind: "word", front: "Spotlight", back: "", source: "auto" });
    const known = await addCard({ docId: "d1", highlightId: "y", kind: "word", front: "clauses", back: "Parts of a sentence", source: "me" });
    await show({ html: "<p>Attention works like a spotlight in the dark.</p><p>A sentence with several clauses is long.</p>" });
    await use("define", "spotlight");
    await s!.press("What it means here");
    expect((await db().cards.get(waiting.id))).toMatchObject({ back: EFFECT.meaning, source: "ai" });
    await s!.press("Close");
    await use("define", "clauses");
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(sheet()!.textContent).toContain("Parts of a sentence");
    await s!.press("Edit");
    expect([title(), fields().map((f) => f.value)]).toEqual(["Word to learn", ["clauses", "Parts of a sentence"]]);
    expect(known.id).toBeTruthy();
  });
  it("can be stopped, asked again, and says when it fails", async () => {
    ai.on = true;
    let answer = (_: unknown) => {};
    ai.asked.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await show();
    await use("define", "testing effect");
    await s!.press("What it means here");
    expect(sheet()!.textContent).toContain("Looking up what it means here…");
    expect(disabled("Add to my words")).toBe(true);
    await s!.press("Stop");
    await s!.act(() => answer({ by: "Test", data: EFFECT }));
    expect(sheet()!.textContent).not.toContain(EFFECT.here);
    ai.asked.mockRejectedValueOnce(new AiError("network", ""));
    await db().kept.clear();
    await s!.press("What it means here");
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toContain("Couldn’t reach Paperdesk’s server");
    ai.asked.mockResolvedValueOnce({ by: "Test", data: EFFECT });
    await s!.press("Try again");
    expect(sheet()!.textContent).toContain(EFFECT.here);
  });
  it("without a selection it asks which word; a whole passage is explained instead", async () => {
    await show();
    await s!.run("define");
    expect(title()).toBe("Look up a word");
    await s!.act(() => typeInto(fields()[0], "spotlight"));
    await s!.press("Look up");
    expect(sheet()!.querySelector("mark")!.textContent).toBe("spotlight");
    await s!.press("Close");
    await use("define", "It holds only a few ideas at once, perhaps four.");
    expect(sheet()).toBeNull();
    expect(explained).toHaveBeenCalledTimes(1);
  });
});

describe("typed words in a sheet", () => {
  const outside = () => s!.act(() => document.querySelector(".rx-scrim")!.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })));
  const esc = (on: Element) => s!.act(() => on.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  const x = () => s!.act(() => document.querySelector<HTMLElement>(".rx-x")!.click());

  it.each(["card", "task"] as const)("asks before the %s sheet closes, however it is closed", async (id) => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    await show();
    await use(id, TESTING);
    if (id === "card") await s!.press("Question");
    await s!.act(() => typeInto(fields()[0], "My own words"));
    for (const shut of [outside, () => esc(fields()[0]), x, () => esc(document.body)]) {
      await shut();
      expect(fields()[0].value).toBe("My own words");
    }
    expect(asked.mock.calls).toEqual(Array(4).fill(["Leave without saving what you wrote?"]));
    // Another address (the browser's Back) asks too, and when the answer is no the address is as it was.
    const before = location.hash = `#/read/${s!.r.doc.id}`;
    await s!.act(async () => { await new Promise((ok) => setTimeout(ok, 50)); });
    await s!.act(async () => { location.hash = "#/inbox"; await new Promise((ok) => setTimeout(ok, 50)); });
    expect([asked.mock.calls.length, location.hash, sheet() !== null]).toEqual([5, before, true]);
    asked.mockReturnValue(true);
    await outside();
    expect(sheet()).toBeNull();
    expect([await cards(), await tasks()]).toEqual([[], []]);
    asked.mockRestore();
    location.hash = "";
  });

  it("keeps a sheet with typed words open against the reader’s keys when the focus has slipped out of it", async () => {
    // A part whose key opens another sheet, as “Ways to read” does with W.
    function Ways() { const r = useReader(); useCommand("ways", () => r.setSheet("ways")); return null; }
    s = patient(await showPart(<><AfterHighlight /><Ways /></>));
    await use("card", TESTING);
    await s!.press("Question");
    await s!.act(() => typeInto(fields()[0], "My own words"));
    // As when a pressed button goes away (“Suggest with AI”): the keys then land on the page.
    await s!.act(() => (document.activeElement as HTMLElement).blur());
    await s!.act(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true, cancelable: true })));
    expect([s!.r.sheet, fields()[0]?.value]).toEqual(["card", "My own words"]);
  });

  it("asks before a meaning in one’s own words is dropped", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    await show();
    await use("define", "effect");
    await s!.act(() => typeInto(document.querySelector(".rx-sheet textarea"), "what stays with you"));
    await outside();
    expect([asked.mock.calls.length, fields()[0].value]).toEqual([1, "what stays with you"]);
    asked.mockRestore();
  });

  it("closes without a word when nothing was changed", async () => {
    const asked = vi.spyOn(window, "confirm");
    await show();
    for (const id of ["card", "task"] as const) {
      await use(id, TESTING);
      await outside();
      expect(sheet()).toBeNull();
    }
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });
});
