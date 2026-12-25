import { describe, expect, it } from "vitest";
import { daysLater } from "./recall";
import { normalizeTask } from "./studyRows";
import { dayOf, isForToday, isReminded, isTicked, tick, timeToday } from "./tasks";
import type { Task } from "./types";

// Wednesday 17 June 2026, nine in the evening.
const NOW = new Date(2026, 5, 17, 21, 0).getTime();
const at = (day: number, h = 0, m = 0) => new Date(2026, 5, day, h, m).getTime();
const task = (over: Partial<Task> = {}): Task => normalizeTask({ id: "t", text: "Walk", created: at(1, 12), ...over });

describe("the day of an action", () => {
  it("takes a bare date as that day, and a late night as the evening before", () => {
    expect(dayOf(at(18))).toBe(at(18, 4)); // midnight, as a date field gives it
    expect(dayOf(at(18, 1, 30))).toBe(at(17, 4));
    expect(dayOf(at(18, 9))).toBe(at(18, 4));
  });

  it("knows what is for today", () => {
    expect(isForToday(task({ due: at(17) }), NOW)).toBe(true);
    expect(isForToday(task({ due: at(14) }), NOW)).toBe(true); // still open from Sunday
    expect(isForToday(task({ due: at(18) }), NOW)).toBe(false);
    expect(isForToday(task({ due: daysLater(NOW, 1) }), NOW)).toBe(false);
    expect(isForToday(task(), NOW)).toBe(false); // no date
  });

  it("keeps today going until 4 in the morning", () => {
    const t = task({ due: at(18) });
    expect(isForToday(t, at(18, 0, 30))).toBe(false);
    expect(isForToday(t, at(18, 3, 59))).toBe(false);
    expect(isForToday(t, at(18, 4))).toBe(true);
  });

  it("has habits on their days only", () => {
    const sunday = at(21, 12), monday = at(22, 12);
    expect(isForToday(task({ repeat: "daily" }), sunday)).toBe(true);
    expect(isForToday(task({ repeat: "daily", due: at(22) }), sunday)).toBe(false); // starts tomorrow
    expect(isForToday(task({ repeat: "weekdays" }), sunday)).toBe(false);
    expect(isForToday(task({ repeat: "weekdays" }), monday)).toBe(true);
    expect(isForToday(task({ repeat: "weekdays" }), at(22, 1))).toBe(false); // one at night: still Sunday
    expect(isForToday(task({ repeat: "weekly", created: at(1, 12) }), monday)).toBe(true); // made on a Monday
    expect(isForToday(task({ repeat: "weekly", created: at(1, 12), due: at(17) }), monday)).toBe(false); // chosen for Wednesdays
    expect(isForToday(task({ repeat: "weekly", created: at(1, 12), due: at(17) }), at(24, 8))).toBe(true);
  });
});

describe("ticking off", () => {
  it("finishes a single action, and takes it back", () => {
    const t = task({ due: at(17) }), done = { ...t, ...tick(t, true, NOW) };
    expect(done).toMatchObject({ done: true, doneAt: NOW });
    expect(isTicked(done, NOW)).toBe(true);
    expect({ ...done, ...tick(done, false, NOW) }).toEqual(t);
  });

  it("ticks a habit for one day and leaves it open for the next", () => {
    const t = task({ repeat: "daily", log: [at(15, 9), at(16, 22)] }), done = { ...t, ...tick(t, true, NOW) };
    expect(done).toMatchObject({ done: false, log: [at(15, 9), at(16, 22), NOW] });
    expect(isTicked(done, NOW)).toBe(true);
    expect(isTicked(done, at(18, 2))).toBe(true); // the same evening
    expect(isTicked(done, at(18, 9))).toBe(false);
    expect({ ...done, ...tick(done, false, NOW) }).toEqual(t);
    expect(tick(done, true, NOW + 1000).log).toHaveLength(3); // never twice a day
  });

  it("keeps the latest 120 ticks of a habit", () => {
    const log = Array.from({ length: 120 }, (_, i) => daysLater(NOW, i - 120) + 1);
    const next = tick(task({ repeat: "daily", log }), true, NOW).log!;
    expect(next).toHaveLength(120);
    expect(next.at(-1)).toBe(NOW);
  });
});

describe("reminders", () => {
  it("come at their time, on the reading day", () => {
    expect(timeToday("18:30", NOW)).toBe(at(17, 18, 30));
    expect(timeToday("01:00", NOW)).toBe(at(18, 1)); // its night
    expect(timeToday("18:30", at(18, 1))).toBe(at(17, 18, 30));
    const t = task({ due: at(17), remind: "18:30" });
    expect(isReminded(t, at(17, 18, 29))).toBe(false);
    expect(isReminded(t, at(17, 18, 30))).toBe(true);
    expect(isReminded(t, at(18, 1))).toBe(true);
    expect(isReminded(t, at(18, 9))).toBe(false); // the next day it waits for its time again
  });

  it("need a time, and a day that has come", () => {
    expect(isReminded(task({ due: at(17) }), NOW)).toBe(false);
    expect(isReminded(task({ due: at(18), remind: "18:30" }), NOW)).toBe(false);
    expect(isReminded(task({ remind: "18:30" }), NOW)).toBe(true); // no date: any day
    expect(isReminded(task({ repeat: "weekly", due: at(16), remind: "18:30" }), NOW)).toBe(false); // Tuesdays
    expect(isReminded(task({ repeat: "daily", remind: "18:30" }), NOW)).toBe(true);
  });
});
