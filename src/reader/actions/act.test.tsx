// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { addTask, listKept, listTasks } from "../../lib/study";
import type { Highlight } from "../../lib/types";
import type { EngineHighlight, KitApi } from "../kit";
import { HighlightsTab } from "../HighlightsTab";
import { showPart, typeInto, type Shown } from "../test-reader";
import { ActionsHint } from "./ActionsHint";
import { ReaderActions } from "./ReaderActions";
import { asking, fromMarks } from "./suggest";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: false, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false }, data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askData: ai.data }));

const ADVICE = `<h2>Sleep</h2><p>Sleep files the day away. Put the phone in another room before bed. You should write down tomorrow’s first task.</p><p>Nothing else needs saying.</p>`;
const STORY = `<h2>The road</h2><p>The baker opened early. “You should go home,” said Marta. The street smelled of bread.</p>`;

let s: Shown | null = null;
beforeEach(() => { setCurrentUser(`act-${crypto.randomUUID()}`); localStorage.clear(); ai.settings.available = false; ai.settings.share = "all"; ai.data.mockReset(); });
afterEach(async () => { await s?.close(); s = null; localStorage.clear(); });
const open = async (html: string, o: Parameters<typeof showPart>[1] = {}) => { s = await showPart(<ReaderActions />, { html, ...o }); await s.run("actions"); await until(() => sheet()?.querySelector(".ra-list, .ra-none")); return s; };
const until = async (so: () => unknown) => { for (let i = 0; i < 200 && !so(); i++) await s!.act(() => new Promise((r) => setTimeout(r, 10))); };
const sheet = () => document.querySelector<HTMLElement>(".rx-sheet.ra");
const cards = () => [...document.querySelectorAll<HTMLElement>(".ra-list li")];
const press = async (where: Element, name: string) => { const b = [...where.querySelectorAll<HTMLElement>("button")].find((x) => x.textContent === name || x.getAttribute("aria-label")?.startsWith(name)); if (!b) throw new Error(`no ${name}`); await s!.act(() => b.click()); };

describe("what can I do with this", () => {
  it("marks only the sentence an action was made from, when one highlight holds several", async () => {
    const html = "<p>Put the phone in another room before bed. You should write down tomorrow’s first task. Try reading for two minutes.</p>";
    const all = "Put the phone in another room before bed. You should write down tomorrow’s first task. Try reading for two minutes.";
    const mark = { id: "h1", docId: "d1", kind: "text", color: "yellow", start: 0, end: all.length, text: all, prefix: "", suffix: "", note: "", tags: [], created: 1, updatedAt: 1, deleted: false } as unknown as Highlight;
    await open(html, { highlights: [mark] });
    await press(cards()[0], "Make this an action");
    await press(cards()[0], "Add");
    await until(() => cards()[0].querySelector(".ra-in"));
    await s!.run("actions");
    await until(() => cards()[0]?.querySelector(".ra-in"));
    expect(cards().map((c) => !!c.querySelector(".ra-in"))).toEqual([true, false, false]);
    expect((await listTasks())[0]).toMatchObject({ highlightId: "h1", text: "Put the phone in another room before bed" });
  });

  it("asks before words typed in the form are lost", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    await open(ADVICE);
    await press(cards()[0], "Make this an action");
    await s!.act(() => typeInto(cards()[0].querySelector("textarea"), "Phone in the kitchen"));
    const box = () => cards()[0]?.querySelector("textarea");
    await s!.act(() => { box()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await s!.act(() => { document.querySelector(".rx-scrim")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
    await s!.act(() => document.querySelector<HTMLElement>(".rx-x")!.click());
    await press(cards()[0], "Cancel");
    await press(cards()[1], "Make this an action");
    expect(asked).toHaveBeenCalledTimes(5);
    expect(box()!.value).toBe("Phone in the kitchen");
    asked.mockReturnValue(true);
    await s!.act(() => document.querySelector<HTMLElement>(".rx-x")!.click());
    expect(sheet()).toBeNull();
    // Thrown away on purpose, so they aren't there again. (Words the app was closed over are: typed.test.tsx.)
    expect(Object.keys(localStorage).filter((k) => k.startsWith("reader:typed:"))).toEqual([]);
    asked.mockRestore();
  });

  it("shows the sentences that read like advice, as they stand", async () => {
    await open(ADVICE);
    expect(cards().map((c) => c.querySelector(".ra-words")!.textContent)).toEqual(["Put the phone in another room before bed.", "You should write down tomorrow’s first task."]);
    expect(sheet()!.textContent).toContain("From “Sleep”");
    expect(sheet()!.textContent).not.toContain("Suggest actions with AI");
    expect(await listTasks()).toEqual([]); // nothing by itself
  });

  it("makes an action in the person’s own words, with when and how often, and keeps the place", async () => {
    await open(ADVICE);
    await press(cards()[0], "Make this an action");
    const box = cards()[0].querySelector("textarea")!;
    expect(box.value).toBe("Put the phone in another room before bed");
    await s!.act(() => typeInto(box, "Leave the phone in the kitchen"));
    await s!.act(() => typeInto(cards()[0].querySelector("input"), "After supper"));
    await press(cards()[0], "Every day");
    await press(cards()[0], "Add");
    await until(() => cards()[0].querySelector(".ra-in"));
    const [t] = await listTasks();
    expect(t).toMatchObject({ text: "After supper, leave the phone in the kitchen", repeat: "daily", docId: "d1", highlightId: "" });
    const [place] = await listKept("d1", "action-at");
    expect(place.key).toBe(t.id);
    expect((place.data as { offset: number }).offset).toBeGreaterThan(0);
    expect(sheet()!.textContent).toContain("See all your actions");
    // Again, it is known to be there.
    await s!.run("actions");
    await until(() => cards()[0]?.querySelector(".ra-in"));
    expect(cards()[0].textContent).toContain("In your actions");
    await press(cards()[0], "Remove");
    await until(() => !cards()[0].querySelector(".ra-in"));
    expect(await listTasks()).toEqual([]);
    await s!.act(() => s!.toasts.at(-1)!.action!.run());
    await until(() => cards()[0].querySelector(".ra-in"));
    expect(await listTasks()).toHaveLength(1);
  });

  it("asks when a vague action would begin", async () => {
    await open(ADVICE);
    await press(cards()[0], "Make this an action");
    await s!.act(() => typeInto(cards()[0].querySelector("textarea"), "Be more restful"));
    expect(cards()[0].textContent).toContain("What would you do first, and when?");
  });

  it("says so kindly when there is no advice, and stops", async () => {
    await open(STORY);
    expect(cards()).toHaveLength(0);
    expect(sheet()!.textContent).toContain("Nothing here reads like advice at first sight.");
    expect(sheet()!.querySelector("textarea")).toBeNull();
  });

  it("has the AI word suggestions on request, and leaves out what the text doesn’t back", async () => {
    ai.settings.available = true;
    ai.data.mockResolvedValue({ by: "Test", data: { actions: [
      { text: "Charge the phone in the kitchen", repeat: "daily", why: "So it can’t keep you up.", quote: "Put the phone in another room before bed." },
      { text: "Buy a new mattress", repeat: "once", why: "Comfort.", quote: "A good mattress changes everything you know" },
    ] } });
    await open(ADVICE);
    expect(ai.data).not.toHaveBeenCalled();
    await s!.press("Suggest actions with AI");
    await until(() => sheet()!.textContent!.includes("Charge the phone"));
    expect(cards()).toHaveLength(1);
    expect(sheet()!.textContent).toContain("So it can’t keep you up.");
    expect(sheet()!.textContent).toContain("Written by AI (Test)");
    expect(sheet()!.textContent).not.toContain("mattress");
    expect(cards()[0].querySelector("select")!.value).toBe("daily");
    await press(cards()[0], "Add: Charge");
    await until(() => cards()[0].querySelector(".ra-in"));
    expect((await listTasks())[0]).toMatchObject({ text: "Charge the phone in the kitchen", repeat: "daily" });
    expect(ai.data.mock.calls[0][0]).toBe("actions");
    expect(ai.data.mock.calls[0][1].context[0].text).toContain("Put the phone");
    // The answer is kept: there again, without asking.
    await s!.run("actions");
    await until(() => cards().length === 1 && sheet()!.textContent!.includes("Charge"));
    expect(ai.data).toHaveBeenCalledTimes(1);
  });

  it("sends nothing of a part when only a selection may go", async () => {
    ai.settings.available = true;
    ai.settings.share = "passage";
    await open(ADVICE);
    expect(sheet()!.textContent).not.toContain("Suggest actions with AI");
    expect(sheet()!.textContent).toContain("Your settings send only words you pick");
  });

  it("goes through what was marked, and ties the action to the highlight", async () => {
    const mark = (id: string, text: string, color: string): Highlight => ({ id, docId: "d1", color, text, note: "", start: 0, end: 0, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });
    s = await showPart(<ReaderActions />, { html: ADVICE, highlights: [mark("h1", "Nothing else needs saying.", "mint"), mark("h2", "Sleep files the day away.", "yellow")] });
    await s.run("actions", { text: "highlights" });
    await until(() => sheet()?.querySelector(".ra-list"));
    expect(cards().map((c) => c.querySelector(".ra-words")!.textContent)).toEqual(["Nothing else needs saying."]); // marked as something to do
    await press(cards()[0], "Make this an action");
    await press(cards()[0], "Add");
    await until(() => cards()[0].querySelector(".ra-in"));
    expect((await listTasks())[0].highlightId).toBe("h1");
  });

  it("is offered among the highlights that are things to do", async () => {
    const h: Highlight = { id: "h1", docId: "d1", color: "mint", text: "Nothing else needs saying.", note: "", start: 0, end: 0, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false };
    s = await showPart(<><ReaderActions /><HighlightsTab quoted={new Set()} meta={{ title: "A" }} onJump={() => {}} toNotepad={() => {}} onSearch={() => {}} /></>, { html: ADVICE, highlights: [h] });
    await s.press(/^Actionable 1|^Actionable1/);
    await s.press("What can I do with this?");
    await until(() => sheet());
    expect(sheet()!.querySelector('[aria-pressed="true"]')!.textContent).toBe("My highlights");
  });

  it("offers the way in only where there is advice", async () => {
    s = await showPart(<ActionsHint />, { html: STORY });
    expect(s.button("What can I do with this?")).toBeNull();
    await s.close();
    s = await showPart(<><ReaderActions /><ActionsHint /></>, { html: ADVICE });
    await s.press("What can I do with this?");
    await until(() => sheet());
    expect(sheet()!.textContent).toContain("From what you just read");
  });

  it("offers a reminder that has come, without interrupting", async () => {
    await addTask({ text: "Stretch", repeat: "daily", remind: "04:00", created: 1 });
    s = await showPart(<ReaderActions />, { html: ADVICE });
    await until(() => s!.r.offers.some((o) => o.id === "reminder"));
    const offer = s.r.offers.find((o) => o.id === "reminder")!;
    expect(offer.text).toBe("Stretch");
    expect(offer.actions.map((a) => a.label)).toEqual(["Done", "In an hour"]);
    await s.press("Done");
    await until(() => !s!.r.offers.length);
    await vi.waitFor(async () => expect((await listTasks())[0].log).toHaveLength(1));
  });
});

it("takes a mark over two paragraphs with its words apart, also to the AI", () => {
  const h = { id: "h", text: "You should drink water.Then walk.", words: "You should drink water.\nThen walk.", _pos: [0, 33] } as EngineHighlight, api = {} as KitApi;
  expect(asking({ mayReadAlong: true, context: (c) => [{ label: "", title: "", text: c!.passage!.text }] }, "d1", api, [h])!.ask.context).toEqual([{ label: "", title: "", text: h.words }]);
  const found = fromMarks({ ...api, text: () => h.text, root: document.createElement("div"), offsetOf: () => 0 } as unknown as KitApi, [h], () => true);
  expect(found.map((f) => f.words)).toEqual([h.words]);
});
