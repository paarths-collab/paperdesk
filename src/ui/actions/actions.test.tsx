// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { removeDoc, saveDoc } from "../../lib/repo";
import { daysLater } from "../../lib/recall";
import { dayMark } from "../../lib/tasks";
import { restoreFromTrash } from "../../lib/trash";
import { addTask, listTasks, updateTask } from "../../lib/study";
import { normalizeTask } from "../../lib/studyRows";
import type { Task } from "../../lib/types";
import { cleanup, click, flush, render, result } from "../test-utils";
import Actions from "./Actions";
import { asList, todoistCsv } from "./export";
import { dueReminders, remember, skipPassed } from "./reminders";
import { Reminding } from "./Reminding";

beforeEach(() => { setCurrentUser(`actions-${crypto.randomUUID()}`); localStorage.clear(); });
afterEach(cleanup);

const until = async (so: () => unknown) => { for (let i = 0; i < 100 && !so(); i++) await flush(2); expect(so()).toBeTruthy(); };
const button = (el: Element, name: string) => [...el.querySelectorAll<HTMLElement>("button, a")].find((b) => b.getAttribute("aria-label") === name || b.textContent === name) ?? null;
const titles = (el: Element) => [...el.querySelectorAll("section h2, .act-fold h2")].map((h) => h.textContent);
const under = (el: Element, id: string) => [...el.querySelectorAll(`#act-${id} ~ ul .act-text`)].map((x) => x.textContent);
const type = async (input: Element | null, value: string) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const { act } = await import("react");
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value); input!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const article = async (title: string) => (await saveDoc({ ...result({ title, url: "" }), kind: "article", sourceKey: `t:${title}` } as never)).id;

describe("the Actions screen", () => {
  it("says what it is for when there is nothing, and adds one by hand with an if-then plan", async () => {
    const el = await render(<Actions />);
    await until(() => el.querySelector(".empty"));
    expect(el.textContent).toContain("Nothing to do yet");
    await click(button(el, "Add an action"));
    await type(el.querySelector(".dlg textarea"), "Ring Sam");
    await type(el.querySelector('.dlg input[placeholder="After breakfast"]'), "after lunch");
    await click(button(el.querySelector(".dlg")!, "Add"));
    await until(() => under(el, "today").length === 1);
    expect(under(el, "today")).toEqual(["After lunch, ring Sam"]);
    expect((await listTasks())[0].due).toBeGreaterThan(0);
  });

  it("sorts them into today, habits, later, some day and done, and says where each is from", async () => {
    const doc = await article("Deep Work"), gone = await article("Old book"), now = Date.now();
    await addTask({ text: "Now", docId: doc, highlightId: "h9", due: daysLater(now, 0) });
    await addTask({ text: "Old", docId: gone, due: daysLater(now, -3) });
    await addTask({ text: "Soon", docId: "", due: daysLater(now, 3) });
    await addTask({ text: "Whenever", docId: "" });
    await addTask({ text: "Read", docId: "", repeat: "daily" });
    await addTask({ text: "Long ago", docId: "", done: true, doneAt: daysLater(now, -2) });
    await addTask({ text: "Finished", docId: gone, done: true, doneAt: now });
    await removeDoc(gone);
    const el = await render(<Actions />);
    await until(() => under(el, "today").length === 3);
    expect(titles(el)).toEqual(["Today", "Habits", "Later", "Some day", "Done", "Take them with you"]);
    // "Old" is still open and its item is in Trash: it waits there. What was finished stays.
    expect(under(el, "today")).toEqual(["Now", "Read", "Finished"]);
    expect(under(el, "later")).toEqual(["Soon"]);
    expect(under(el, "someday")).toEqual(["Whenever"]);
    expect(el.querySelector(".act-fold ul")).toBeNull(); // done is closed at first
    await until(() => el.querySelector("a.act-from"));
    expect(el.querySelector("a.act-from")!.getAttribute("href")).toBe(`#/read/${doc}?h=h9`);
    expect(el.textContent).toContain("From an item you removed");
    await restoreFromTrash("docs", gone);
    const again = await render(<Actions />);
    await until(() => under(again, "today").includes("Old"));
  });

  it("asks before what was typed is lost to Esc or a tap beside it", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    const el = await render(<Actions />);
    await until(() => button(el, "Add an action"));
    await click(button(el, "Add an action"));
    const esc = async () => { const { act } = await import("react"); await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }); };
    await type(el.querySelector(".dlg textarea"), "Ring the dentist");
    await esc();
    const { act } = await import("react");
    await act(async () => { el.querySelector(".dlg-back")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    await click(button(el.querySelector(".dlg")!, "Cancel"));
    expect(asked).toHaveBeenCalledTimes(3);
    expect(asked).toHaveBeenLastCalledWith("Leave without saving what you wrote?");
    expect(el.querySelector<HTMLTextAreaElement>(".dlg textarea")!.value).toBe("Ring the dentist");
    asked.mockReturnValue(true);
    await esc();
    expect(el.querySelector(".dlg")).toBeNull();
    // Nothing typed: nothing to ask.
    asked.mockClear();
    await click(button(el, "Add an action"));
    await esc();
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });

  it("keeps the words in the dialog and the focus on a box when an action changes", async () => {
    await addTask({ text: "Alpha", docId: "", due: daysLater(Date.now(), 0) });
    const other = await addTask({ text: "Beta", docId: "", due: daysLater(Date.now(), 0) });
    const el = await render(<Actions />);
    await until(() => under(el, "today").length === 2);
    const box = el.querySelector<HTMLInputElement>("#act-today ~ ul input")!;
    box.focus();
    await click(box);
    await until(() => el.querySelector(".is-done"));
    await flush(10);
    expect(document.activeElement).toBe(box);
    await click(button(el, "Add an action"));
    const words = el.querySelector<HTMLTextAreaElement>(".dlg textarea")!;
    await type(words, "Ring the dentist");
    // As another tab or a sync changes one.
    await updateTask(other.id, { text: "Gamma" });
    await until(() => el.textContent!.includes("Gamma"));
    expect(el.querySelector(".dlg textarea")).toBe(words);
    expect(words.value).toBe("Ring the dentist");
  });

  it("takes back only yesterday’s tick when today’s came after it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 17, 8));
    try {
      await addTask({ text: "Stretch", docId: "", repeat: "daily", created: new Date(2026, 5, 1).getTime() });
      const el = await render(<Actions />);
      await until(() => button(el, "I did it yesterday"));
      await click(button(el, "I did it yesterday"));
      await until(() => under(el, "today").length === 1 && !button(el, "I did it yesterday"));
      await click(el.querySelector("#act-today ~ ul input"));
      await until(() => el.querySelector("#act-today ~ ul .is-done"));
      await click(el.querySelector(".act-undo button"));
      await until(() => button(el, "I did it yesterday"));
      expect((await listTasks())[0].log).toEqual([new Date(2026, 5, 17, 8).getTime()]);
    } finally { vi.useRealTimers(); }
  });

  it("records a weekly habit on a later day of its week", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 18, 15)); // Thursday; it was made on a Monday
    try {
      await addTask({ text: "Water the plants", docId: "", repeat: "weekly", created: new Date(2026, 5, 1, 12).getTime() });
      const el = await render(<Actions />);
      await until(() => button(el, "I did it"));
      await click(button(el, "I did it"));
      await until(() => !button(el, "I did it"));
      expect((await listTasks())[0].log).toHaveLength(1);
      expect(el.textContent).toContain("1 of the last 4 weeks");
    } finally { vi.useRealTimers(); }
  });

  it("moves an action to where its new day is at once, also after a tick on this visit", async () => {
    await addTask({ text: "Alpha", docId: "", due: daysLater(Date.now(), 0) });
    const el = await render(<Actions />);
    await until(() => el.querySelector("input[type=checkbox]"));
    await click(el.querySelector("input[type=checkbox]"));
    await until(() => el.querySelector(".is-done"));
    await click(button(el, "Undo"));
    await until(() => !el.querySelector(".is-done"));
    await click(button(el, "Change “Alpha”"));
    await click(button(el.querySelector(".dlg")!, "Tomorrow"));
    await click(button(el.querySelector(".dlg")!, "Save"));
    await until(() => under(el, "later").length === 1);
    expect(under(el, "today")).toEqual([]);
    expect((await listTasks())[0].due).toBe(dayMark(daysLater(Date.now(), 1)));
  });

  it("keeps things true when how often changes", async () => {
    await addTask({ text: "Ended", docId: "", repeat: "daily", done: true, doneAt: 0 });
    await addTask({ text: "Once", docId: "", done: true, doneAt: Date.now() });
    const el = await render(<Actions />);
    await until(() => button(el, "Change “Once”"));
    await click(button(el, "Change “Once”"));
    await click(button(el.querySelector(".dlg")!, "Every day"));
    await click(button(el.querySelector(".dlg")!, "Save"));
    await until(() => under(el, "habits").includes("Once"));
    expect((await listTasks()).find((t) => t.text === "Once")).toMatchObject({ done: false, log: [expect.any(Number)] });
    await click(el.querySelector(".act-fold summary"));
    const fold = el.querySelector<HTMLDetailsElement>(".act-fold")!;
    const { act } = await import("react");
    await act(async () => { fold.open = true; fold.dispatchEvent(new Event("toggle")); });
    await until(() => button(el, "Change “Ended”"));
    await click(button(el, "Change “Ended”"));
    await click(button(el.querySelector(".dlg")!, "Once"));
    await click(button(el.querySelector(".dlg")!, "Save"));
    await until(() => !el.querySelector(".dlg"));
    expect((await listTasks()).find((t) => t.text === "Ended")!.doneAt).toBeGreaterThan(0);
    expect(el.textContent).not.toContain("Dec 31");
  });

  it("leaves the focus on “Add an action” after the very first one", async () => {
    const el = await render(<Actions />);
    await until(() => button(el, "Add an action"));
    const first = button(el, "Add an action")!;
    first.focus();
    await click(first);
    await type(el.querySelector(".dlg textarea"), "Ring Sam");
    await click(button(el.querySelector(".dlg")!, "Add"));
    await until(() => under(el, "today").length === 1);
    await until(() => document.activeElement === el.querySelector(".act-head button"));
  });

  it("ticks an action off where it stands, and takes the tick back", async () => {
    await addTask({ text: "Whenever", docId: "" });
    const el = await render(<Actions />);
    await until(() => el.querySelector("input[type=checkbox]"));
    await click(el.querySelector("input[type=checkbox]"));
    await until(() => el.querySelector(".is-done"));
    expect(under(el, "someday")).toEqual(["Whenever"]);
    expect((await listTasks())[0].done).toBe(true);
    await click(button(el, "Undo"));
    await until(() => !el.querySelector(".is-done"));
    expect((await listTasks())[0].done).toBe(false);
  });

  it("removes with Undo, and pauses and ends a habit", async () => {
    await addTask({ text: "Stretch", docId: "", repeat: "daily" });
    const el = await render(<Actions />);
    await until(() => button(el, "Change “Stretch”"));
    await click(button(el, "Change “Stretch”"));
    await click(button(el, "Remove"));
    await until(() => el.querySelector(".empty"));
    await click(button(el, "Undo"));
    await until(() => under(el, "habits").length === 1);
    await click(button(el, "Change “Stretch”"));
    await click(button(el, "Pause it"));
    await until(() => el.querySelector(".is-paused"));
    expect(under(el, "today")).toEqual([]);
    expect(el.textContent).toContain("Paused");
    await click(button(el, "Change “Stretch”"));
    await click(button(el, "End it"));
    await until(() => !under(el, "habits").length);
    expect((await listTasks())[0]).toMatchObject({ done: true, doneAt: 0 });
    await click(button(el, "Undo"));
    await until(() => under(el, "habits").length === 1);
  });

  it("changes the words, the repeat and the reminder, and offers the calendar", async () => {
    await addTask({ text: "Walk", docId: "" });
    const el = await render(<Actions />);
    await until(() => button(el, "Change “Walk”"));
    await click(button(el, "Change “Walk”"));
    const dlg = () => el.querySelector(".dlg")!;
    expect(dlg().textContent).toContain("Paperdesk can only remind you while it’s open.");
    expect(button(dlg(), "Add to my calendar")).toBeNull();
    await type(dlg().querySelector("textarea"), "Walk round the park");
    await click(button(dlg(), "Every day"));
    await type(dlg().querySelector("input[type=time]"), "07:30");
    expect(button(dlg(), "Google Calendar")!.getAttribute("href")).toContain("recur=RRULE%3AFREQ%3DDAILY");
    await click(button(dlg(), "Save"));
    await until(() => !el.querySelector(".dlg"));
    expect((await listTasks())[0]).toMatchObject({ text: "Walk round the park", repeat: "daily", remind: "07:30" });
  });

  it("draws a long list a bit at a time", async () => {
    await Promise.all(Array.from({ length: 200 }, (_, i) => addTask({ text: `Thing ${i}`, docId: "", created: i + 1 })));
    const el = await render(<Actions />);
    await until(() => el.querySelector(".show-more"));
    expect(el.querySelectorAll(".act-row")).toHaveLength(60);
    expect(el.textContent).toContain("Show more (140)");
  });
});

describe("taking them elsewhere", () => {
  const t = (over: Partial<Task>): Task => normalizeTask({ id: "x", text: "Walk", created: 1, ...over });
  const from = (x: Task) => (x.docId ? "Deep \"Work\", part 1" : "");
  it("copies a list with boxes and sources", () => {
    const list = asList([t({ docId: "d", due: new Date(2026, 5, 17, 4).getTime() }), t({ text: "Read", repeat: "weekdays", remind: "20:00" }), t({ text: "Old", done: true, doneAt: 5 })], from, Date.now());
    expect(list).toBe('## To do\n\n- [ ] Walk (due 2026-06-17; from “Deep "Work", part 1”)\n\n## Habits\n\n- [ ] Read (on weekdays at 20:00)\n\n## Done\n\n- [x] Old\n');
  });
  it("writes Todoist’s columns", () => {
    const { csv, rows, left } = todoistCsv([t({ docId: "d", text: "=SUM(1), then walk" }), t({ text: "Read", repeat: "daily", remind: "08:00" }), t({ text: "Gone", done: true })], from, "Europe/Berlin");
    const [head, first, second] = csv.split("\r\n");
    expect(head).toBe("TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG");
    expect(first).toBe('task,"SUM(1), then walk","From “Deep ""Work"", part 1”",4,1,,,,,,,,,');
    expect(second).toBe("task,Read,,4,1,,,every day at 08:00,en,Europe/Berlin,,,,");
    expect([rows, left]).toEqual([2, 0]);
    expect(todoistCsv(Array.from({ length: 305 }, (_, i) => t({ id: `${i}` })), from, "UTC").left).toBe(5);
  });
});

describe("reminders while the app is open", () => {
  const at = (h: number, m = 0) => new Date(2026, 5, 17, h, m).getTime();
  const t = (over: Partial<Task> = {}): Task => normalizeTask({ id: "r", text: "Stretch", repeat: "daily", remind: "18:00", created: at(9), ...over });
  it("come at their time, and not again once answered or before the hour is up", () => {
    expect(dueReminders([t()], {}, at(17, 59))).toHaveLength(0);
    expect(dueReminders([t()], {}, at(18))).toHaveLength(1);
    remember("r", { until: at(19) }, at(18));
    expect(dueReminders([t()], JSON.parse(localStorage.getItem("actions:reminded")!), at(18, 30))).toHaveLength(0);
    expect(dueReminders([t()], JSON.parse(localStorage.getItem("actions:reminded")!), at(19))).toHaveLength(1);
    expect(dueReminders([t({ log: [at(17)] })], {}, at(18))).toHaveLength(0);
    expect(dueReminders([t({ paused: true })], {}, at(18))).toHaveLength(0);
  });
  it("don’t ring for a time that had passed when it was chosen", () => {
    skipPassed({ id: "r", remind: "08:00" }, at(10));
    expect(dueReminders([t({ remind: "08:00", created: at(1) })], JSON.parse(localStorage.getItem("actions:reminded")!), at(10))).toHaveLength(0);
    expect(dueReminders([t({ remind: "08:00" })], {}, at(10))).toHaveLength(0);
  });
  it("show one quiet bar with Done and In an hour", async () => {
    const task = await addTask({ text: "Drink water", docId: "", repeat: "daily", remind: "04:00", created: 1 });
    const el = await render(<Reminding quiet={false} />);
    await until(() => el.querySelector(".reminding-bar"));
    expect(el.textContent).toContain("Drink water");
    await click(button(el, "In an hour"));
    await until(() => !el.querySelector(".reminding-bar"));
    localStorage.clear();
    await updateTask(task.id, {});
    await until(() => button(el, "Done"));
    await click(button(el, "Done"));
    await vi.waitFor(async () => expect((await listTasks())[0].log).toHaveLength(1));
    await click(button(el, "Undo"));
    await vi.waitFor(async () => expect((await listTasks())[0].log).toHaveLength(0));
  });
});
