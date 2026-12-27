// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { normalizeCard, normalizeSession, normalizeTask } from "../../lib/studyRows";
import type { Card, Doc, Session, Settings, Task } from "../../lib/types";

vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import { getSettings, listCards, listDocs, listSessions, listTasks, setSettings, updateTask } from "../deps";
import { Home } from "../Home";
import { byText, cleanup, click, flush, makeDoc, render, SETTINGS } from "../test-utils";
import { Toaster } from "../toast";

// Wednesday 17 June 2026, nine in the evening.
const at = (day: number, h = 12, m = 0) => new Date(2026, 5, day, h, m).getTime();
let now = at(17, 21);

interface Shelf { docs?: Partial<Doc>[]; sessions?: [number, number][]; cards?: number | Partial<Card>[]; tasks?: (Partial<Task> & { text: string })[]; settings?: Partial<Settings> }
async function home({ docs = [], sessions = [], cards = 0, tasks = [], settings = {} }: Shelf) {
  vi.mocked(listDocs).mockResolvedValue(docs.map((d) => makeDoc({ words: 2300, ...d })));
  vi.mocked(listSessions).mockResolvedValue(sessions.map(([start, min]): Session => normalizeSession({ id: `s${start}`, start, end: start + min * 60_000, ms: min * 60_000 })));
  const rows = {
    cards: (typeof cards === "number" ? Array.from({ length: cards }, () => ({})) : cards).map((c, i) => normalizeCard({ id: `c${i}`, front: "Q", back: "A", due: at(16), last: at(10), ...c })),
    tasks: tasks.map((t) => normalizeTask({ id: t.text, created: at(1), updatedAt: at(1), ...t })),
  };
  vi.mocked(listCards).mockImplementation(async () => rows.cards as never);
  vi.mocked(listTasks).mockImplementation(async () => rows.tasks as never);
  vi.mocked(getSettings).mockResolvedValue({ ...SETTINGS, ...settings });
  return render(<><Home /><Toaster /></>);
}
const block = (el: Element) => el.querySelector<HTMLElement>(".today");
const hrefs = (el: Element | null, selector: string) => [...(el?.querySelectorAll<HTMLAnchorElement>(selector) ?? [])].map((a) => a.getAttribute("href"));
const rows = (el: Element) => [...el.querySelectorAll(".today-actions li")].map((li) => li.querySelector(".today-words")!.textContent);

beforeEach(() => {
  now = at(17, 21);
  vi.useFakeTimers({ toFake: ["Date"], now });
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  location.hash = "#/";
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe("laptop workspace", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1060px)", addEventListener() {}, removeEventListener() {} })));
  afterEach(() => { vi.unstubAllGlobals(); });

  it("keeps the active book, review queue and actions beside an expandable plan", async () => {
    const el = await home({ docs: [{ id: "a", title: "Busy minds", openedAt: 5, progress: .42, goal: "Try one change" }],
      sessions: [[at(17, 20), 8]], tasks: [{ text: "Close my inbox", docId: "a" }], cards: 5 });
    expect(hrefs(el, ".today-read a")).toEqual(["#/read/a", "#/read/a?do=learning"]);
    expect(hrefs(el, ".desk-practice")).toEqual(["#/practice"]);
    expect(rows(el)[0]).toContain("Close my inbox");
    expect(el.querySelector(".feed-aside .today-goal")?.textContent).toContain("8 of 15 minutes today");
    const plan = el.querySelector<HTMLDetailsElement>(".feed-aside .reading-plan")!;
    expect(plan.open).toBe(true);
    expect(plan.querySelector(".rp-goal")?.textContent).toContain("Try one change");
    await click(plan.querySelector("summary"));
    await flush();
    expect(plan.open).toBe(false);
    const modes = el.querySelector('[aria-label="Reading modes"]');
    await click(modes);
    expect(hrefs(el, ".today-moods a")).toHaveLength(6);
    await click(modes);
    expect(el.querySelector(".today-moods")).toBeNull();
    await click(el.querySelector(".desk-write"));
    expect(el.querySelector(".compose-dialog")).toBeTruthy();
  });

  it("gives a new reader real ways to start and keeps the sample shelf separate", async () => {
    const el = await home({ settings: { setupAt: 0 } });
    expect(hrefs(el, ".desk-welcome a")).toEqual(["#/setup", "#/add"]);
    expect(hrefs(el, ".desk-sources a")).toContain("#/books");
    expect(el.querySelector(".reading-plan")).toBeNull();
    expect(el.querySelector(".feed-open")).toBeTruthy();
  });
});

describe("reading first", () => {
  it("offers the last item under way with one large button, and the others as small lines", async () => {
    const el = await home({ docs: [
      { id: "a", title: "First opened", openedAt: 5, progress: 0.5 }, { id: "b", title: "Last opened", openedAt: 9, progress: 0.25 },
      { id: "c", title: "Finished", openedAt: 10, progress: 1, done: true }, { id: "d", title: "New", addedAt: 99 },
    ] });
    const read = block(el)!.querySelector(".today-read")!;
    expect(read.querySelector("h2")!.textContent).toBe("Continue reading");
    expect(read.querySelector(".today-title")!.textContent).toBe("Last opened");
    expect(read.querySelector(".today-left")!.textContent).toBe("25% read, 8 minutes left");
    expect(read.querySelector("a.primary")!.textContent).toBe("Continue “Last opened”");
    expect(hrefs(read, "a")).toEqual(["#/read/b"]);
    expect(hrefs(block(el), ".today-others a")).toEqual(["#/read/a"]);
    expect(block(el)!.textContent).not.toContain("Finished");
  });

  it("uses the person's own pace once it is known", async () => {
    const slow = { ...normalizeSession({ id: "s", start: at(16), end: at(16) + 60 * 60_000, ms: 60 * 60_000 }), words: 6900 }; // 115 words a minute
    vi.mocked(listSessions).mockResolvedValue([slow]);
    vi.mocked(listDocs).mockResolvedValue([makeDoc({ id: "a", words: 2300, openedAt: 5, progress: 0.5 })]);
    const el = await render(<Home />);
    expect(el.querySelector(".today-left")!.textContent).toContain("10 minutes left");
  });

  it("offers the newest unread item when nothing is under way", async () => {
    const el = await home({ docs: [{ id: "a", title: "Older", addedAt: 1 }, { id: "b", title: "Newest", addedAt: 5 }, { id: "c", title: "Finished", addedAt: 9, done: true }] });
    expect(el.querySelector(".today-read h2")!.textContent).toBe("Next to read");
    expect(el.querySelector(".today-read .primary")!.textContent).toBe("Start reading “Newest”");
    expect(el.querySelector(".today-opens")!.textContent).toBe("Pick one to open “Newest” that way");
  });

  it("says nothing about minutes when the length isn't known", async () => {
    const el = await home({ docs: [{ id: "a", title: "A scan", words: 0, openedAt: 4, progress: 0.4 }] });
    expect(el.querySelector(".today-left")!.textContent).toBe("40% read");
  });

  it("shows nothing at all when everything is read and nothing waits", async () => {
    const el = await home({ docs: [{ id: "a", done: true, progress: 1, openedAt: 5 }] });
    expect(block(el)).toBeNull();
  });
});

describe("how are you feeling today", () => {
  it("opens the last item in a way that suits", async () => {
    const el = await home({ docs: [{ id: "a", openedAt: 5, progress: 0.5 }], cards: 3 });
    const moods = [...el.querySelectorAll(".today-moods a")];
    // Each says what it does under its name: a touch screen never shows a title.
    expect(moods.map((a) => a.textContent!.replace(/^\P{L}+/u, ""))).toEqual(["Tired: Reads to you", "Distracted: One sentence", "Focused: Quiet page", "Busy: 5 minutes", "Studying: Questions", "Revising: Flashcards"]);
    expect(moods.map((a) => a.getAttribute("href"))).toEqual(["tired", "distracted", "focused", "busy", "studying", "revising"].map((m) => `#/read/a?preset=${m}`));
    expect(moods[0].getAttribute("title")).toBe("Listen, with the words marked as they’re read");
  });

  it("takes Revising to the cards when nothing is under way", async () => {
    const el = await home({ docs: [{ id: "a" }], cards: 3 });
    expect(hrefs(el, ".today-moods a").at(-1)).toBe("#/practice");
    expect(hrefs(el, ".today-moods a")[0]).toBe("#/read/a?preset=tired");
  });
});

describe("today", () => {
  it("shows the minutes against the goal, and the week without scolding", async () => {
    const el = await home({ docs: [{ id: "a" }], sessions: [[at(17, 20), 8], [at(16, 20), 20], [at(14, 9), 5], [at(12, 9), 5]] });
    const goal = el.querySelector(".today-goal")!;
    expect(goal.querySelector("p")!.textContent).toBe("8 of 15 minutes today. You read on 4 of the last 7 days");
    expect(goal.querySelectorAll(".today-week i.is-read")).toHaveLength(4);
    expect(listSessions).toHaveBeenCalledExactlyOnceWith(new Date(2026, 3, 18, 4).getTime()); // sixty days, however long the history
  });

  it("is quiet without a goal", async () => {
    const el = await home({ docs: [{ id: "a" }], sessions: [[at(17, 20), 8]], settings: { goal: { minutes: 0 } } });
    expect(el.querySelector(".today-goal")).toBeNull();
    expect(block(el)).not.toBeNull();
  });

  it("counts the evening before until 4 in the morning", async () => {
    vi.setSystemTime(at(18, 3, 30));
    const el = await home({ docs: [{ id: "a" }], sessions: [[at(17, 23), 8]] });
    expect(el.querySelector(".today-goal p")!.textContent).toContain("8 of 15 minutes today");
    cleanup();
    vi.setSystemTime(at(18, 4, 1));
    const next = await home({ docs: [{ id: "a" }], sessions: [[at(17, 23), 8]] });
    expect(next.querySelector(".today-goal p")!.textContent).toContain("Today’s goal: 15 minutes");
  });

  it("leads to the cards that are due", async () => {
    const el = await home({ docs: [{ id: "a" }], cards: 5 });
    const line = byText(el, ".today-line", "to practise")!;
    expect(line.textContent).toBe("5 flashcards to practise, about 2 minutes");
    expect(line.getAttribute("href")).toBe("#/practice");
  });

  it("asks for no more cards than the person wants a day", async () => {
    const el = await home({ docs: [{ id: "a" }], cards: 40, settings: { recall: { ...SETTINGS.recall, perDay: 10 } } });
    expect(byText(el, ".today-line", "to practise")!.textContent).toBe("10 flashcards to practise, about 4 minutes");
  });

  describe("on a phone, whose bar has no room for Practice", () => {
    beforeEach(() => { vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 639.98px)", addEventListener() {}, removeEventListener() {} })); });
    afterEach(() => { vi.unstubAllGlobals(); });
    const line = async (cards: Partial<Card>[], more: Shelf = { docs: [{ id: "a" }] }) => {
      const a = (await home({ ...more, cards })).querySelector<HTMLAnchorElement>('.today-line[href="#/practice"]');
      cleanup();
      return a?.textContent ?? "";
    };

    it("with a card but none due the way into Practice stays", async () => {
      expect(await line([{ due: at(18) }])).toBe("Flashcards, next one tomorrow");
      expect(await line([{ due: at(20) }, { due: at(20), kind: "word" }, { due: at(24) }])).toBe("Flashcards, next 2 in 3 days");
      expect(await line([{ suspended: true }])).toBe("Flashcards"); // none of them is asked for now
      expect(await line([{ due: at(18) }], {})).toBe("Flashcards, next one tomorrow"); // nothing in the library, and nothing else to show
      expect(await line([{}, { due: at(18) }])).toBe("1 flashcard to practise, about 1 minute");
      expect(await line([])).toBe("");
    });

    it("says so once the day’s share is answered and more are due", async () => {
      const cards = [...Array.from({ length: 5 }, () => ({ last: now - 60_000, due: at(24) })), ...Array.from({ length: 8 }, () => ({}))];
      expect(await line(cards, { docs: [{ id: "a" }], settings: { recall: { ...SETTINGS.recall, perDay: 5 } } })).toBe("Flashcards, next 5 tomorrow");
    });
  });

  it("leaves that to the sidebar on a wide window", async () => {
    const el = await home({ docs: [{ id: "a" }], cards: [{ due: at(18) }] });
    expect(hrefs(el, ".today-line")).toEqual([]);
    cleanup();
    expect(block(await home({ cards: [{ due: at(18) }] }))).toBeNull();
  });
});

describe("actions from books", () => {
  const tasks = [
    { text: "Some day" }, { text: "Next week", due: at(24) }, { text: "Today", due: at(17), docId: "a" }, { text: "Done last week", done: true, doneAt: at(9) },
    { text: "On Mondays", repeat: "weekly" as const, due: at(15) }, { text: "Tomorrow", due: at(18) },
  ];

  it("shows the next three, those for today first", async () => {
    const el = await home({ docs: [{ id: "a", title: "The book" }], tasks });
    expect(rows(el)).toEqual(["Today", "Tomorrow", "Next week"]);
    expect(byText(el, ".today button", "All actions")).not.toBeNull();
  });

  it("opens all of them in place, with where they came from", async () => {
    const el = await home({ docs: [{ id: "a", title: "The book" }], tasks });
    await click(byText(el, ".today button", "All actions"));
    expect(rows(el)).toEqual(["Today, from The book", "Tomorrow", "Next week", "Some day", "On Mondays"]);
    expect(hrefs(el, ".today-actions a")).toEqual(["#/read/a"]);
    await click(byText(el, ".today button", "Show fewer"));
    expect(rows(el)).toHaveLength(3);
  });

  it("ticks one off where it stands, and takes it back with Undo", async () => {
    const el = await home({ docs: [{ id: "a" }], tasks });
    const box = () => el.querySelector<HTMLInputElement>(".today-actions input")!;
    await click(box());
    expect(updateTask).toHaveBeenCalledExactlyOnceWith("Today", { done: true, doneAt: now });
    expect(box().checked).toBe(true);
    expect(rows(el)).toEqual(["Today", "Tomorrow", "Next week"]);
    await click(byText(el, ".today-actions button", "Undo"));
    expect(updateTask).toHaveBeenLastCalledWith("Today", { done: false, doneAt: 0 });
    expect(box().checked).toBe(false);
    expect(document.activeElement).toBe(box());
    expect(byText(el, ".today-actions button", "Undo")).toBeNull();
  });

  it("ticks a habit for today only", async () => {
    const log = [at(16, 20)], habit = { text: "Walk", repeat: "daily" as const, log };
    const el = await home({ docs: [{ id: "a" }], tasks: [habit] });
    await click(el.querySelector(".today-actions input"));
    expect(updateTask).toHaveBeenCalledWith("Walk", { log: [...log, now] });
    cleanup();
    const later = await home({ docs: [{ id: "a" }], tasks: [{ ...habit, log: [...log, now] }] });
    expect(rows(later)).toEqual([]);
    expect(byText(later, ".today h2", "Nothing left to do today")).not.toBeNull();
    cleanup();
    vi.setSystemTime(at(18, 9));
    expect(rows(await home({ docs: [{ id: "a" }], tasks: [{ ...habit, log: [...log, now] }] }))).toEqual(["Walk"]);
  });

  it("puts the tick back and says so when it can't be saved", async () => {
    const el = await home({ docs: [{ id: "a" }], tasks });
    vi.mocked(updateTask).mockRejectedValueOnce(new Error("disk"));
    await click(el.querySelector(".today-actions input"));
    expect(el.querySelector<HTMLInputElement>(".today-actions input")!.checked).toBe(false);
    expect(el.querySelector(".toast.warn")!.textContent).toContain("Couldn’t save that.");
  });

  it("puts a reminder at the top once its time has come", async () => {
    vi.setSystemTime(at(17, 18, 29));
    const ringing = [...tasks, { text: "Ring Sam", due: at(17), remind: "18:30" }];
    const el = await home({ docs: [{ id: "a" }], tasks: ringing });
    expect(el.querySelector(".today-reminders")!.textContent).toBe("");
    expect(rows(el)).toEqual(["Today", "Ring Sam", "Tomorrow"]);
    vi.setSystemTime(at(17, 18, 30));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    const top = block(el)!.firstElementChild!;
    expect(top.className).toBe("today-reminders");
    expect(top.textContent).toBe("Ring SamReminder for 18:30");
    expect(top.getAttribute("aria-live")).toBe("polite");
    expect(rows(el)).toEqual(["Ring Sam", "Today", "Tomorrow"]); // still three in all
  });

  it("stay reachable with an empty library", async () => {
    const el = await home({ tasks: [{ text: "Walk", due: at(17) }] });
    expect(el.querySelector(".welcome")).not.toBeNull();
    expect(rows(el)).toEqual(["Walk"]);
  });
});

describe("the first screen of a phone", () => {
  const full: Shelf = {
    docs: ["a", "b", "c", "d"].map((id, i) => ({ id, openedAt: 9 - i, progress: 0.5 })), cards: 5,
    tasks: [1, 2, 3, 4].map((n) => ({ text: `Action ${n}`, due: at(17) })), sessions: [[at(17, 20), 8]],
  };
  const lines = async (height: number) => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", height);
    const el = await home(full);
    vi.unstubAllGlobals();
    return { others: el.querySelectorAll(".today-others li").length, actions: rows(el).length, cards: byText(el, ".today-line", "to practise") ? 1 : 0 };
  };
  it("gets as many small lines as it has room for", async () => {
    expect(await lines(932)).toEqual({ others: 2, actions: 2, cards: 1 });
    cleanup();
    expect(await lines(844)).toEqual({ others: 1, actions: 2, cards: 1 });
    cleanup();
    expect(await lines(640)).toEqual({ others: 0, actions: 1, cards: 1 });
  });
});

describe("the setup questions on Home", () => {
  it("are the first thing in an empty library, for someone new", async () => {
    const el = await home({ settings: { setupAt: 0 } });
    expect(hrefs(el, ".welcome a")).toEqual(["#/setup", "#/add"]);
    expect(block(el)).toBeNull();
    expect(el.querySelector(".setup-line")).toBeNull();
    expect(el.querySelectorAll(".feed-post")).toHaveLength(4); // the short reads are still there to try
  });

  it("make way for adding something once they were answered or skipped", async () => {
    const el = await home({});
    expect(byText(el, ".welcome h2", "Save something to read later")).not.toBeNull();
    expect(hrefs(el, ".welcome a")).not.toContain("#/setup");
  });

  it("are one line for someone who has a library, which goes for good when closed", async () => {
    const el = await home({ docs: [{ id: "a" }], settings: { setupAt: 0 } });
    expect(hrefs(el, ".setup-line a")).toEqual(["#/setup"]);
    expect(el.querySelector(".welcome")).toBeNull();
    await click(el.querySelector(".setup-line button"));
    expect(setSettings).toHaveBeenCalledExactlyOnceWith({ setupAt: now });
    expect(document.activeElement?.textContent).toContain("Start reading");
    cleanup();
    expect((await home({ docs: [{ id: "a" }] })).querySelector(".setup-line")).toBeNull();
  });
});

describe("the hint to install the app, on an iPhone", () => {
  const iphone = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1");
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it("waits until the questions are answered, and stands there also while the library is empty", async () => {
    iphone();
    const empty = (await home({})).querySelector(".install")!;
    expect(empty.textContent).toContain("Add to Home Screen");
    expect(empty.textContent).not.toContain("library of its own"); // nothing to leave behind yet
    cleanup();
    expect((await home({ docs: [{ id: "a" }], settings: { setupAt: 0 } })).querySelector(".install")).toBeNull();
  });

  it("then stands below what to read next, and goes for good when closed", async () => {
    iphone();
    const el = await home({ docs: [{ id: "a" }] }), hint = el.querySelector(".install")!;
    expect(hint.textContent).toContain("Add to Home Screen");
    expect(hint.textContent).toContain("begins with a library of its own, so turn on Sync or take a backup along first.");
    expect(block(el)!.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(hint.querySelector("button"));
    expect(el.querySelector(".install")).toBeNull();
    cleanup();
    expect((await home({ docs: [{ id: "a" }] })).querySelector(".install")).toBeNull();
  });
});

describe("finish tonight", () => {
  /** Enough long reads that the library's shelf, which shows five, is full before the short ones. */
  const fillShelf = Array.from({ length: 5 }, (_, i) => ({ id: `long${i}`, title: `Long ${i}`, words: 9000 }));

  it("lists what has fifteen minutes or less to go, in the side column and as a filter", async () => {
    const el = await home({ docs: [
      ...fillShelf, { id: "nearly", title: "Nearly done", words: 9000, progress: 0.9, openedAt: 4 }, { id: "short", title: "Short", words: 400 },
      { id: "read", title: "Read", words: 100, done: true },
    ] });
    const shelf = byText(el, ".feed-aside h3", "Finish tonight")!.nextElementSibling!;
    expect([...shelf.querySelectorAll("button")].map((b) => [b.title, b.querySelector("small")!.textContent])).toEqual([["Nearly done", "4 min"], ["Short", "2 min"]]);
    const filter = el.querySelector<HTMLSelectElement>(".feed-mode select")!;
    await act(async () => { filter.value = "Finish tonight"; filter.dispatchEvent(new Event("change", { bubbles: true })); });
    expect([...el.querySelectorAll(".feed-post .feed-open strong")].map((s) => s.textContent)).toEqual(["Nearly done", "Short"]);
    expect(el.querySelector(".feed-source")!.textContent).toContain("4 min left");
  });

  it("isn't listed again when the shelf above shows it all, and an empty library has no list at all", async () => {
    const el = await home({ docs: [{ id: "short", words: 400 }] });
    expect([...el.querySelectorAll(".feed-aside :is(h2, h3)")].map((h) => h.textContent!.replace("See all", ""))).toEqual(["Library", "Recommended for you"]);
    cleanup();
    expect([...(await home({})).querySelectorAll(".feed-aside h2")].map((h) => h.textContent!.replace("See all", ""))).toEqual(["Recommended for you"]);
  });

  it("isn't there when nothing is that short", async () => {
    const el = await home({ docs: [{ id: "long", words: 9000 }] });
    expect(byText(el, ".feed-aside h3", "Finish tonight")).toBeNull();
  });
});
