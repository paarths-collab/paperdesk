// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { dayKey, daysLater } from "../../lib/recall";
import { useLive } from "../../lib/useLive";
import { db } from "../../lib/db";
import { getNote, removeNote, saveNote, newNote } from "../../lib/repo";
import { listSessions, saveSession } from "../../lib/study";
import type { Note } from "../../lib/types";
import { cleanup, click, render, type } from "../test-utils";
import { noteDoc } from "./noteText";
import { useData, type Data } from "./useData";
import { parseHash } from "../router";
import Insights from "./Insights";

// The real database: the screen is about what was saved.
vi.mock("../deps", async () => {
  const repo = await import("../../lib/repo"), study = await import("../../lib/study"), live = await import("../../lib/useLive");
  return { ...repo, ...study, ...live };
});

const DAY = 86_400_000;
const show = (hash = "#/insights") => render(<Insights route={parseHash(hash)} />);
/** Waits for what is looked for: the database and the thinking take a moment. */
const until = async (check: () => unknown) => vi.waitFor(async () => { await act(async () => { await new Promise((done) => setTimeout(done, 20)); }); await check(); }, { timeout: 5000 });
const sitting = (i: number) => {
  const start = Date.now() - i * DAY - 3_600_000;
  return saveSession({ id: `s${i}`, kind: "read", docId: "gone", start, end: start + 600_000, ms: 600_000, words: 2000, modes: i % 2 ? ["spotlight"] : [], understood: i % 2 ? 5 : 2 });
};

beforeEach(async () => { await Promise.all([db().sessions.clear(), db().kept.clear(), db().notes.clear(), db().cards.clear(), db().outbox.clear(), db().tasks.clear(), db().highlights.clear(), db().docs.clear()]); });

describe("Insights", () => {
  it("says what will appear when there is nothing yet, without empty charts", async () => {
    const el = await show();
    await until(() => expect(el.textContent).toContain("Nothing to show yet"));
    expect(el.querySelector(".in-chart, .in-grid, table")).toBeNull();
    expect(el.textContent).not.toContain("%");
  });

  it("doesn’t say they told it, when a level may have been worked out for them", async () => {
    const start = Date.now() - 3_600_000;
    await saveSession({ id: "hard", kind: "read", docId: "gone", start, end: start + 600_000, ms: 600_000, words: 2000, modes: [], understood: 2 });
    const el = await show();
    await until(() => expect(el.textContent).toContain("Following all of it was hard in 1 sitting."));
    expect(el.textContent).not.toMatch(/told us|you rated/);
  });

  it("shows the week, what was followed, what helps and the year, and keeps the aid on when asked", async () => {
    for (let i = 0; i < 20; i++) await sitting(i);
    const el = await show();
    await until(() => expect(el.textContent).toContain("When the rest of the page was dimmed you followed more: 10 of 10 against 0 of 10."));
    expect(el.textContent).toContain("You read 70 minutes on 7 days.");
    expect(el.textContent).toContain("You followed most of it in 10 of 20 sittings.");
    // "The year" is the calendar year: early in January some of the 20 days belong to the one before.
    const thisYear = Array.from({ length: 20 }, (_, i) => new Date(Date.now() - i * DAY - 3_600_000)).filter((d) => d.getFullYear() === new Date().getFullYear()).length;
    expect(el.textContent).toContain(`${thisYear} ${thisYear === 1 ? "day" : "days"} with reading this year`);
    expect(el.textContent).toContain("Make a flashcard from a highlight");
    expect(el.querySelectorAll("table").length).toBeGreaterThanOrEqual(3);
    expect([...el.querySelectorAll('[role="grid"] [tabindex="0"]')]).toHaveLength(1);
    await click([...el.querySelectorAll("button")].find((b) => b.textContent === "Keep it on")!);
    const { getSettings } = await import("../../lib/repo");
    await until(() => expect(el.textContent).toContain("It’s on."));
    expect((await getSettings()).modes.spotlight).toBe(true);
    expect(await listSessions()).toHaveLength(20);
  });

  it("moves through the calendar with the arrows", async () => {
    await sitting(1);
    const el = await show();
    await until(() => expect(el.querySelector('[role="grid"] [tabindex="0"]')).not.toBeNull());
    const cell = () => el.querySelector<HTMLElement>('[role="grid"] [tabindex="0"]')!;
    const before = cell().getAttribute("aria-label");
    await act(async () => { cell().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); });
    expect(cell().getAttribute("aria-label")).not.toBe(before);
    expect(el.querySelector(".in-chosen")!.textContent).toContain("10 minutes");
  });

  const today = () => dayKey(Date.now()), noteNow = async () => (await db().notes.get(`day:${today()}`)) as Note | undefined;
  it("keeps one note for a day, titled with the date, and takes it up again after it was removed", async () => {
    let el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.querySelector("textarea")).not.toBeNull());
    expect(el.textContent).toContain("Nothing that day");
    const write = async (words: string) => {
      await type(el.querySelector("textarea")!, words);
      await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    };
    await write("Rain all day.\nRead by the window.");
    await until(async () => expect(el.textContent).toContain("Saved to your notes"));
    const note = (await noteNow())!;
    expect(note.title).toMatch(/^\w+ \d+ \w+ \d{4}$/);
    expect(note.text).toBe(`${note.title}\nRain all day.\nRead by the window.`);

    await removeNote(note.id);
    el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.querySelector("textarea")?.value).toBe(""));
    await write("Again.");
    await until(() => expect(el.textContent).toContain("Saved to your notes"));
    expect((await getNote(note.id))?.text).toBe(`${note.title}\nAgain.`);
    expect(await db().notes.count()).toBe(1);
  });

  const answers = (over: object) => saveSession({ id: "q", kind: "recall", docId: "gone", start: Date.now() - 60_000, end: Date.now(), ms: 14_000, words: 0, from: 2238, to: 2634, asked: 4, right: 4, ...over });
  it("shows the answers of a visit that was only questions, here and on the day", async () => {
    await answers({});
    let el = await show();
    await until(() => expect(el.textContent).toContain("You answered 4 of 4 questions right."));
    expect(el.textContent).toContain("Download as CSV");
    el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.textContent).toContain("Questions: 4 of 4 right."));
    expect(el.textContent).not.toContain("Nothing that day");
  });

  it("says what was done with a day, listening as listening", async () => {
    const start = Date.now() - 3_600_000;
    await saveSession({ id: "l", kind: "listen", docId: "gone", start, end: start + 1_200_000, ms: 1_200_000, words: 2000 });
    const el = await show(`#/insights?day=${dayKey(start)}`);
    await until(() => expect(el.textContent).toContain("You listened for 20 minutes"));
  });

  it("counts remembered ideas and first right answers as two things", async () => {
    const at = Date.now() - 3_600_000, history = [{ at, grade: "good" }];
    for (let i = 0; i < 3; i++) await db().cards.put({ id: `c${i}`, kind: "basic", docId: "", highlightId: "", front: "q", back: "a", context: "", source: "me", step: i ? 0 : 3, due: at + 9 * DAY, last: at, reviews: 1, right: 1, lapses: 0, suspended: false, history, created: at, updatedAt: at, deleted: false } as never);
    const el = await show();
    await until(() => expect(el.textContent).toContain("1 idea remembered. 3 ideas answered right for the first time this month."));
  });

  it("offers practice only when there is a card to practise, and else says when", async () => {
    const now = Date.now();
    await db().cards.put({ id: "m", kind: "basic", docId: "", highlightId: "", front: "q", back: "a", context: "", source: "me", step: -1, due: daysLater(now, 1), last: now, reviews: 3, right: 2, lapses: 1, suspended: false, history: [{ at: now, grade: "again" }], created: now, updatedAt: now, deleted: false } as never);
    const el = await show();
    await until(() => expect(el.textContent).toContain("It comes back tomorrow."));
    expect(el.textContent).not.toContain("Practise these");
  });

  it("doesn’t say nothing stands out after someone said no thanks", async () => {
    for (let i = 0; i < 20; i++) await sitting(i);
    const lib = await import("../../lib/learnState"), repo = await import("../../lib/repo");
    await repo.setSettings({ modes: repo.DEFAULT_SETTINGS.modes });
    let el = await show();
    await until(() => expect(el.textContent).toContain("you followed more"));
    await click([...el.querySelectorAll("button")].find((b) => b.textContent === "No thanks")!);
    await until(async () => expect(Object.keys((await lib.learnState()).no)).toHaveLength(1));
    el = await show();
    await until(() => expect(el.textContent).toContain("Nothing else stands out. You said no thanks to one suggestion."));
    expect(el.textContent).not.toContain("Nothing stands out yet");
  });

  it("takes the highlights of an item in Trash out, and keeps what was done", async () => {
    const at = Date.now() - 60_000;
    await db().docs.put({ id: "binned", title: "Old book", deleted: true, updatedAt: 1 } as never);
    await db().meta.put({ key: "docsRev", value: Date.now() });
    await db().highlights.put({ id: "h1", docId: "binned", text: "Gone with it", note: "", color: "yellow", created: at, updatedAt: at, deleted: false } as never);
    await db().tasks.put({ id: "t1", docId: "binned", highlightId: "", text: "Finished long ago", done: true, doneAt: at, due: 0, repeat: "", remind: "", log: [], created: at, updatedAt: at, deleted: false });
    const el = await show(`#/insights?day=${dayKey(at)}`);
    await until(() => expect(el.textContent).toContain("Finished long ago"));
    expect(el.textContent).not.toContain("Gone with it");
  });

  const open = async () => {
    const el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.querySelector("textarea")).not.toBeNull());
    return el;
  };
  const write = async (el: Element, words: string) => {
    await type(el.querySelector("textarea")!, words);
    await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
  };
  /** As another tab writes it: the same note, with these lines under the date. */
  const elsewhere = async (body: string) => {
    const old = await getNote(`day:${today()}`);
    await saveNote({ ...newNote(), ...old, id: `day:${today()}`, title: "T", text: `T\n${body}`, doc: { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "T" }] }, ...body.split("\n").map((l) => ({ type: "paragraph", content: [{ type: "text", text: l }] }))] } });
  };

  it("shows what was written elsewhere while nothing is typed here", async () => {
    const el = await open();
    await elsewhere("Alpha words");
    await until(() => expect(el.querySelector("textarea")!.value).toBe("Alpha words"));
  });

  it("keeps both when something was written elsewhere at the same time, without a copy", async () => {
    const el = await open();
    // Typed here before the other tab's words arrive.
    await type(el.querySelector("textarea")!, "Beta words");
    await elsewhere("Alpha words");
    await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    await until(() => expect(el.querySelector("textarea")!.value).toBe("Alpha words\nBeta words"));
    for (const more of [" one", " two", " three"]) {
      await write(el, el.querySelector("textarea")!.value + more);
      await until(async () => expect((await noteNow())!.text).toContain(more));
    }
    expect((await noteNow())!.text).toMatch(/Alpha words\nBeta words one two three$/);
    expect(await db().notes.count()).toBe(1);
  });

  it("brings a correction that wasn’t saved back once, not under what it corrects", async () => {
    const el = await open();
    await write(el, "Slept badly but read teh book on the train");
    await until(async () => expect((await noteNow())?.text).toContain("teh book"));
    // The page goes before the correction reaches the database.
    const stuck = vi.spyOn(db(), "transaction").mockImplementation((() => Promise.reject(new Error("gone"))) as never);
    await type(el.querySelector("textarea")!, "Slept badly but read the book");
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    cleanup();
    await act(async () => { await new Promise((done) => setTimeout(done, 50)); });
    stuck.mockRestore();
    const again = await open();
    // Past the pause, so that it is saved.
    await act(async () => { await new Promise((done) => setTimeout(done, 900)); });
    expect(again.querySelector("textarea")!.value).toBe("Slept badly but read the book");
    expect((await noteNow())!.text.split("\n").slice(1)).toEqual(["Slept badly but read the book"]);
  });

  it("doesn’t put words in Trash that this box never showed", async () => {
    const el = await open();
    await write(el, "One word");
    await until(async () => expect((await noteNow())?.text).toContain("One word"));
    await type(el.querySelector("textarea")!, "");
    await elsewhere("One word\nAnd a long sentence");
    await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    await until(() => expect(el.querySelector("textarea")!.value).toBe("One word\nAnd a long sentence"));
    expect((await noteNow())!.deleted).toBeFalsy();
  });

  it("adds under a note that has become more than plain lines, and leaves that as it is", async () => {
    const el = await open();
    await type(el.querySelector("textarea")!, "Typed here");
    await saveNote({ ...newNote(), id: `day:${today()}`, title: "T", text: "T\nitem", doc: { type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "T" }] }, { type: "bulletList", content: [] }] } });
    await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    await until(() => expect(el.textContent).toContain("Edit in Notes"));
    const note = (await noteNow())!;
    expect(note.text).toBe("T\nitem\nTyped here");
    expect(JSON.stringify(note.doc)).toContain("bulletList");
  });

  it("adds words that weren’t saved under a note that has become more than plain lines since", async () => {
    const rich = { type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "T" }] }, { type: "paragraph", content: [{ type: "text", text: "From the phone", marks: [{ type: "bold" }] }] }] };
    await saveNote({ ...newNote(), id: `day:${today()}`, title: "T", text: "T\nFrom the phone", doc: rich });
    localStorage.setItem(`reader:unsaved-note:day:${today()}`, JSON.stringify({ doc: noteDoc("T", "Call Priya"), text: "T\nCall Priya", quotes: [], at: Date.now() + 60_000 }));
    const el = await show(`#/insights?day=${today()}`);
    await until(async () => expect((await noteNow())!.text).toBe("T\nFrom the phone\nCall Priya"));
    expect(JSON.stringify((await noteNow())!.doc)).toContain("bold");
    await until(() => expect(el.textContent).toContain("Call Priya"));
    expect(localStorage.getItem(`reader:unsaved-note:day:${today()}`)).toBeNull();
  });

  it("leaves a note that holds more than plain lines to the notes editor", async () => {
    await saveNote({ ...newNote(), id: `day:${today()}`, title: "T", text: "T\nitem", doc: { type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "T" }] }, { type: "bulletList", content: [] }] } });
    const el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.textContent).toContain("Edit in Notes"));
    expect(el.querySelector("textarea")).toBeNull();
  });
});

describe("what is kept between visits", () => {
  it("holds no item’s words", async () => {
    await db().docs.put({ id: "d", title: "Long", html: "<p>Many words</p>", text: "Many words", leadImage: "data:x", addedAt: 1, updatedAt: 1, deleted: false } as never);
    let data: Data | Error | null = null;
    function Look() { data = useData(); return null; }
    await render(<Look />);
    await until(() => expect(data).not.toBeNull());
    expect((data as unknown as Data).docs).toMatchObject([{ title: "Long", html: "", text: "", leadImage: "" }]);
  });
});

describe("the suggestion on Home", () => {
  it("can be undone, back to how it was before", async () => {
    const { HomeSuggestion } = await import("./HomeSuggestion");
    const repo = await import("../../lib/repo");
    for (let i = 0; i < 20; i++) await sitting(i);
    await repo.setSettings({ modes: repo.DEFAULT_SETTINGS.modes, preset: "" });
    const Live = () => {
      const settings = useLive(() => repo.getSettings(), [], null), sessions = useLive(() => listSessions(), [], []);
      return settings && <HomeSuggestion docs={[]} settings={settings} sessions={sessions} />;
    };
    const el = await render(<Live />);
    const button = (name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;
    await until(() => expect(button("Keep it on")).toBeTruthy());
    await click(button("Keep it on"));
    await until(async () => expect(button("Undo")).toBeTruthy());
    expect((await repo.getSettings()).modes.spotlight).toBe(true);
    await click(button("Undo"));
    await until(() => expect(button("Keep it on")).toBeTruthy());
    expect((await repo.getSettings()).modes.spotlight).toBe(false);
  });
});
