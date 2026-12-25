import { describe, expect, it } from "vitest";
import { MOODS } from "../../lib/presets";
import { normalizeCard, normalizeSession, normalizeTask } from "../../lib/studyRows";
import type { Card, Doc, Session, Task } from "../../lib/types";
import { cardMinutes, cardsForToday, forTonight, goalText, goalToday, howLong, minutesToGo, moodHref, newestUnread, shareLines, sortActions, timeLeft, underWay, whenText } from "./logic";

// Wednesday 17 June 2026, nine in the evening.
const NOW = new Date(2026, 5, 17, 21, 0).getTime();
const at = (day: number, h = 12, m = 0) => new Date(2026, 5, day, h, m).getTime();
const doc = (id: string, over: Partial<Doc> = {}) => ({ id, title: id, words: 2300, progress: 0, openedAt: 0, addedAt: 1, done: false, ...over }) as Doc;
const card = (over: Partial<Card> = {}): Card => normalizeCard({ id: "c", front: "Q", back: "A", due: at(17, 9), last: at(10), ...over });
const session = (start: number, minutes: number): Session => normalizeSession({ id: `s${start}`, start, end: start + minutes * 60_000, ms: minutes * 60_000 });
const task = (text: string, over: Partial<Task> = {}): Task => normalizeTask({ id: text, text, created: at(1), ...over });
const ids = (docs: Doc[]) => docs.map((d) => d.id);

describe("what is under way", () => {
  it("is begun and not finished, the last opened first", () => {
    const docs = [doc("new"), doc("old", { openedAt: 5, progress: 0.4 }), doc("last", { openedAt: 9, progress: 0.1 }), doc("done", { openedAt: 10, progress: 1, done: true }), doc("peeked", { openedAt: 11, progress: 0.01 })];
    expect(ids(underWay(docs))).toEqual(["last", "old"]);
  });

  it("knows a long book is begun long before a percentage says so", () => {
    expect(ids(underWay([doc("book", { openedAt: 5, progress: 0.01, words: 120_000 })]))).toEqual(["book"]);
  });

  it("falls back to the newest thing nobody opened yet", () => {
    const docs = [doc("a", { addedAt: 3 }), doc("b", { addedAt: 8 }), doc("c", { addedAt: 9, openedAt: 2, progress: 0.5 }), doc("d", { addedAt: 10, done: true })];
    expect(newestUnread(docs)?.id).toBe("b");
    expect(newestUnread([docs[2], docs[3]])).toBeUndefined();
  });
});

describe("minutes left", () => {
  it("goes at their own pace, or an ordinary one until that is known", () => {
    const d = doc("a", { progress: 0.5 }); // 1150 words to go
    expect(minutesToGo(d, 0)).toBe(5);
    expect(minutesToGo(d, 115)).toBe(10);
    expect(minutesToGo(doc("a", { progress: 1 }), 0)).toBe(1);
  });

  it("is said in words, and not at all when the length isn't known", () => {
    expect([1, 12, 59, 60, 75, 95, 150, 599, 1234].map(howLong)).toEqual(["1 minute", "12 minutes", "59 minutes", "about 1 hour", "about 1½ hours", "about 1½ hours", "about 2½ hours", "about 10 hours", "about 21 hours"]);
    expect(timeLeft(doc("a"), 0)).toBe("10 minutes");
    expect(timeLeft(doc("scan", { words: 0 }), 0)).toBe("");
  });

  it("finds what can be finished tonight: begun things first, then the shortest", () => {
    const docs = [doc("long", { words: 9000 }), doc("short", { words: 300 }), doc("shorter", { words: 200 }), doc("almost", { words: 9000, progress: 0.8, openedAt: 4 }), doc("done", { words: 100, done: true }), doc("scan", { words: 0 })];
    expect(forTonight(docs, 0).map((x) => [x.d.id, x.min])).toEqual([["almost", 8], ["shorter", 1], ["short", 1]]);
    expect(forTonight(docs, 100).map((x) => x.d.id)).toEqual(["shorter", "short"]); // slower readers get fewer
  });
});

describe("moods", () => {
  it("open the item that way", () => {
    for (const m of MOODS) expect(moodHref(m.id, { id: "a b" }, true, 5)).toBe(`#/read/a%20b?preset=${m.id}`);
  });

  it("take revising to the cards when nothing is under way", () => {
    expect(moodHref("revising", { id: "a" }, false, 5)).toBe("#/practice");
    expect(moodHref("revising", { id: "a" }, false, 0)).toBe("#/read/a?preset=revising");
    expect(moodHref("studying", { id: "a" }, false, 5)).toBe("#/read/a?preset=studying");
  });
});

describe("cards for today", () => {
  it("counts what is due, up to the number a day, less what was answered today", () => {
    const due = Array.from({ length: 30 }, (_, i) => card({ id: `c${i}` }));
    expect(cardsForToday(due.slice(0, 5), 20, NOW)).toBe(5);
    expect(cardsForToday(due, 20, NOW)).toBe(20);
    const answered = Array.from({ length: 18 }, (_, i) => card({ id: `x${i}`, last: at(17, 8), due: at(20) }));
    expect(cardsForToday([...due, ...answered], 20, NOW)).toBe(2);
    expect(cardsForToday([card({ due: at(19) }), card({ suspended: true })], 20, NOW)).toBe(0);
  });

  it("starts a new day at 4 in the morning", () => {
    const answered = Array.from({ length: 20 }, (_, i) => card({ id: `x${i}`, last: at(17, 23), due: at(20) }));
    const cards = [card(), ...answered];
    expect(cardsForToday(cards, 20, at(18, 3))).toBe(0);
    expect(cardsForToday(cards, 20, at(18, 4))).toBe(1);
  });

  it("guesses the minutes", () => {
    expect([1, 5, 7, 20].map(cardMinutes)).toEqual([1, 2, 3, 8]);
  });
});

describe("today against the goal", () => {
  const sittings = [session(at(17, 20), 8), session(at(16, 20), 12), session(at(14, 9), 5), session(at(11, 9), 20), session(at(3, 9), 20)];

  it("adds up today and the last seven days", () => {
    const g = goalToday(sittings, 15, NOW)!;
    expect(g).toMatchObject({ minutes: 8, goal: 15, week: 4 });
    expect(g.days.map((d) => [d.day.slice(8), d.read])).toEqual([["11", true], ["12", false], ["13", false], ["14", true], ["15", false], ["16", true], ["17", true]]);
    expect(g.days.at(-1)!.letter).toBe(new Date(NOW).toLocaleDateString(undefined, { weekday: "narrow" }));
  });

  it("keeps the evening going after midnight, until 4", () => {
    expect(goalToday(sittings, 15, at(18, 1))).toMatchObject({ minutes: 8, week: 4 });
    expect(goalToday(sittings, 15, at(18, 5))).toMatchObject({ minutes: 0, week: 3 });
  });

  it("is gone without a goal, and before anything was read", () => {
    expect(goalToday(sittings, 0, NOW)).toBeNull();
    expect(goalToday([], 15, NOW)).toBeNull();
  });

  it("is said kindly", () => {
    expect(goalText({ minutes: 8, goal: 15 })).toBe("8 of 15 minutes today");
    expect(goalText({ minutes: 0, goal: 15 })).toBe("Today’s goal: 15 minutes");
    expect(goalText({ minutes: 15, goal: 15 })).toBe("15 minutes today, goal reached");
    expect(goalText({ minutes: 95, goal: 15 })).toBe("About 1½ hours today, goal reached");
  });
});

describe("actions", () => {
  it("come in the order they matter", () => {
    const tasks = [
      task("Some day"), task("Some day, newer", { created: at(2) }), task("Friday", { due: at(19) }), task("Tomorrow", { due: at(18) }),
      task("Weekly, on Mondays", { repeat: "weekly", due: at(15) }), task("Today", { due: at(17) }), task("Every day", { repeat: "daily" }),
      task("Rings later", { due: at(17), remind: "22:00" }), task("Rang", { due: at(17), remind: "18:30" }),
    ];
    expect(sortActions(tasks, NOW).map((t) => t.text)).toEqual([
      "Rang", "Today", "Rings later", "Every day", "Tomorrow", "Friday", "Some day, newer", "Some day", "Weekly, on Mondays",
    ]);
  });

  it("say when they are for", () => {
    const say = (over: Partial<Task>) => whenText(task("x", over), NOW);
    expect(say({})).toBe("");
    expect(say({ due: at(17) })).toBe("Today");
    expect(say({ due: at(17), remind: "18:30" })).toBe("18:30");
    expect(say({ due: at(18), remind: "18:30" })).toBe("Tomorrow");
    expect(say({ due: at(16) })).toBe("Yesterday");
    expect(say({ due: at(3) })).toBe(new Date(at(3)).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }));
    expect(say({ repeat: "daily" })).toBe("Every day");
    expect(say({ repeat: "weekly", due: at(15) })).toBe("Every week");
  });

  it("share the room on a small screen with the rest", () => {
    expect(shareLines(5, { others: 1, actions: 9, cards: 5 })).toEqual({ others: 1, actions: 3 });
    expect(shareLines(5, { others: 2, actions: 9, cards: 5 })).toEqual({ others: 2, actions: 2 });
    expect(shareLines(2, { others: 2, actions: 9, cards: 5 })).toEqual({ others: 0, actions: 1 });
    expect(shareLines(2, { others: 2, actions: 0, cards: 0 })).toEqual({ others: 2, actions: 0 });
    expect(shareLines(5, { others: -1, actions: 0, cards: 0 })).toEqual({ others: 0, actions: 0 });
  });
});
