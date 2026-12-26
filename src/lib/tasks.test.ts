import { afterEach, describe, expect, it, vi } from "vitest";
import { daysLater } from "./recall";
import { normalizeTask } from "./studyRows";
import { byDate, canTickLate, canTickYesterday, changeRepeat, dayMark, dayOf, doneLately, doneSince, firstDay, isForToday, isReminded, isTicked, isVague, lastDots, monthStart, shelvesOf, tick, tickDay, ticks, timeToday, weekStart, withCue } from "./tasks";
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

describe("habits", () => {
  const daily = (over: Partial<Task> = {}) => task({ repeat: "daily", ...over });

  it("rest when paused and ask for nothing when ended", () => {
    for (const t of [daily({ paused: true, remind: "08:00" }), daily({ done: true, remind: "08:00" })]) {
      expect(isForToday(t, NOW)).toBe(false);
      expect(isReminded(t, NOW)).toBe(false);
      expect(shelvesOf(t, NOW)).toEqual([t.done ? "done" : "habits"]);
    }
    expect(normalizeTask({ ...daily(), paused: true }).paused).toBe(true);
    expect("paused" in normalizeTask({ ...daily(), paused: false })).toBe(false);
  });

  it("show the last seven days, and count only what was done", () => {
    const t = daily({ created: at(14, 12), log: [at(14, 20), at(16, 9), at(17, 9)] });
    const dots = lastDots(t, NOW);
    expect(dots.map((d) => (d.ticked ? "x" : d.off ? "-" : "o")).join("")).toBe("---xoxx"); // before the 14th it didn't exist
    expect(doneLately(t, NOW)).toBe("3 of the last 7 days");
    const work = task({ repeat: "weekdays", log: [] });
    // Tuesday 16 to Monday 22: the weekend is off.
    expect(lastDots(work, at(22, 12)).map((d) => d.off)).toEqual([false, false, false, false, true, true, false]);
  });

  it("count weeks for something weekly", () => {
    const t = task({ repeat: "weekly", created: at(1, 12), log: [at(1, 12), at(15, 12)] });
    expect(lastDots(t, NOW)).toHaveLength(4);
    expect(doneLately(t, NOW)).toBe("2 of the last 4 weeks");
  });

  it("can be ticked for yesterday until noon", () => {
    const t = daily();
    expect(canTickYesterday(t, at(18, 9))).toBe(true);
    expect(canTickYesterday(t, at(18, 11, 59))).toBe(true);
    expect(canTickYesterday(t, at(18, 12))).toBe(false);
    expect(canTickYesterday(t, at(18, 2))).toBe(false); // it is still yesterday: the ordinary box does it
    expect(canTickYesterday(daily({ created: at(18, 8) }), at(18, 9))).toBe(false); // made today
    expect(canTickYesterday(daily({ paused: true }), at(18, 9))).toBe(false);
    expect(canTickYesterday(task({ repeat: "weekdays" }), at(21, 9))).toBe(false); // yesterday was Saturday
    const done = { ...t, ...tickDay(t, daysLater(at(18, 9), -1), true) };
    expect(canTickYesterday(done, at(18, 9))).toBe(false);
    expect(isTicked(done, at(17, 22))).toBe(true);
    expect(isTicked(done, at(18, 9))).toBe(false);
    expect(tickDay(done, daysLater(at(18, 9), -1), false).log).toEqual([]);
  });

  it("start on a weekday when they are for weekdays", () => {
    expect(new Date(firstDay(daysLater(at(20, 12), 0), "weekdays")).getDay()).toBe(1);
  });
});

describe("looking back and in order", () => {
  it("counts what was done this week and month", () => {
    const tasks = [
      task({ done: true, doneAt: at(15, 9) }), task({ done: true, doneAt: at(14, 9) }), task({ repeat: "daily", log: [at(2, 9), at(16, 9), at(17, 9)] }),
      task({ done: false }), task({ repeat: "daily", done: true, doneAt: 0 }),
    ];
    expect(weekStart(NOW)).toBe(at(15, 4)); // Monday
    expect(weekStart(at(21, 12))).toBe(at(15, 4)); // Sunday belongs to the week before it
    expect(monthStart(NOW)).toBe(at(1, 4));
    expect(doneSince(tasks, weekStart(NOW))).toBe(3);
    expect(doneSince(tasks, monthStart(NOW))).toBe(5);
  });

  it("puts each in its place", () => {
    expect(shelvesOf(task({ due: at(17) }), NOW)).toEqual(["today"]);
    expect(shelvesOf(task({ due: at(10) }), NOW)).toEqual(["today"]);
    expect(shelvesOf(task({ due: at(20) }), NOW)).toEqual(["later"]);
    expect(shelvesOf(task(), NOW)).toEqual(["someday"]);
    expect(shelvesOf(task({ remind: "08:00" }), NOW)).toEqual(["today"]);
    expect(shelvesOf(task({ done: true, doneAt: NOW }), NOW)).toEqual(["today"]);
    expect(shelvesOf(task({ done: true, doneAt: at(16, 9) }), NOW)).toEqual(["done"]);
    expect(shelvesOf(task({ repeat: "daily" }), NOW)).toEqual(["today", "habits"]);
    expect(shelvesOf(task({ repeat: "weekly", due: at(16) }), NOW)).toEqual(["habits"]);
  });

  it("orders by date, then age", () => {
    const list = [task({ id: "new", due: at(17), created: 3 }), task({ id: "none", created: 1 }), task({ id: "old", due: at(17), created: 2 }), task({ id: "early", due: at(10), created: 9 })];
    expect(list.sort(byDate).map((t) => t.id)).toEqual(["early", "old", "new", "none"]);
  });
});

describe("clock changes and time zones", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("keeps days whole when the clocks go forward and back", () => {
    vi.stubEnv("TZ", "Europe/Berlin");
    for (const [y, m, d] of [[2026, 2, 28], [2026, 9, 24]]) { // the Saturdays before the changes
      const sat = new Date(y, m, d, 12).getTime(), monday = daysLater(sat, 2);
      expect(new Date(monday).getHours()).toBe(4);
      expect(new Date(monday).getDay()).toBe(1);
      const t = task({ repeat: "daily", created: sat, log: [] });
      const ticked = { ...t, ...tickDay(t, daysLater(sat, 1), true) };
      expect(isTicked(ticked, daysLater(sat, 1))).toBe(true);
      expect(isTicked(ticked, sat)).toBe(false);
      expect(lastDots(ticked, monday).filter((x) => x.ticked)).toHaveLength(1);
      expect(new Set(lastDots(ticked, monday).map((x) => x.day)).size).toBe(7);
      expect(new Date(timeToday("08:00", monday)).getHours()).toBe(8);
    }
  });

  it("goes by this device's day, wherever it is", () => {
    const evening = Date.UTC(2026, 5, 17, 20, 0);
    vi.stubEnv("TZ", "Pacific/Auckland"); // already Thursday morning there
    expect(isForToday(task({ repeat: "weekly", due: Date.UTC(2026, 5, 18, 0, 0) }), evening)).toBe(true);
    vi.stubEnv("TZ", "America/Los_Angeles"); // Wednesday afternoon
    expect(new Date(timeToday("18:00", evening)).getDate()).toBe(17);
  });
});

describe("what was chosen stays", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keeps a chosen day the same day in every time zone, and reads old rows as before", () => {
    vi.stubEnv("TZ", "Europe/Berlin");
    const monday = dayMark(new Date(2026, 11, 28, 4).getTime()), old = new Date(2026, 11, 28, 4).getTime();
    for (const zone of ["Europe/Berlin", "America/Los_Angeles", "Pacific/Honolulu", "Asia/Kolkata", "Pacific/Auckland", "Pacific/Kiritimati"]) {
      vi.stubEnv("TZ", zone);
      expect(new Date(dayOf(monday)).getDate(), zone).toBe(28);
      expect(new Date(dayOf(monday)).getDay(), zone).toBe(1);
      expect(isForToday(task({ repeat: "weekly", due: monday }), new Date(2026, 11, 28, 12).getTime()), zone).toBe(true);
    }
    vi.stubEnv("TZ", "Europe/Berlin");
    expect(dayOf(old)).toBe(old);
    expect(dayMark(0)).toBe(0);
    // An old row written at 4 in the morning eight hours west of Greenwich says noon UTC too: it is the same date.
    vi.stubEnv("TZ", "America/Los_Angeles");
    const row = new Date(2026, 11, 28, 4).getTime();
    expect(row).toBe(Date.UTC(2026, 11, 28, 12));
    expect(dayOf(row)).toBe(row);
  });

  it("rings at 2:30 in the night the clocks went forward", () => {
    vi.stubEnv("TZ", "Europe/Berlin");
    const rings = new Date(timeToday("02:30", new Date(2026, 2, 29, 12).getTime()));
    expect([rings.getDate(), rings.getHours(), rings.getMinutes()]).toEqual([30, 2, 30]);
  });

  it("lets a weekly habit be ticked on any day of its week, once", () => {
    // Made on Monday 1 June.
    const t = task({ repeat: "weekly", created: at(1, 12) });
    expect(canTickLate(t, at(17, 9))).toBe(true); // Wednesday
    expect(canTickLate(t, at(15, 9))).toBe(false); // its own day has the ordinary box
    const done = { ...t, ...tick(t, true, at(17, 9)) };
    expect(canTickLate(done, at(19, 9))).toBe(false);
    expect(canTickLate(done, at(23, 9))).toBe(true); // the next week
    expect(canTickYesterday(done, at(16, 9))).toBe(false); // that week has its tick
    expect(canTickLate(task({ repeat: "weekly", due: at(19) }), at(18, 9))).toBe(false); // not begun
    // The dots are its weeks: last week's late tick doesn't fill this one.
    expect(lastDots(done, at(23, 9)).map((d) => d.ticked)).toEqual([false, false, true, false]);
  });

  it("counts two ticks of one day, or of one week of a weekly habit, once", () => {
    const daily = task({ repeat: "daily", log: [at(16, 9), at(16, 10), at(17, 9)] });
    expect(ticks(daily)).toHaveLength(2);
    expect(doneSince([daily, task({ repeat: "weekly", log: [at(15, 9), at(17, 9)] })], at(15, 4))).toBe(3);
  });

  it("counts a weekday habit out of its own days", () => {
    const t = task({ repeat: "weekdays", log: [at(15, 9), at(16, 9), at(17, 9), at(18, 9), at(19, 9), at(20, 9)] });
    expect(doneLately(t, at(19, 21))).toBe("5 of the last 5 weekdays");
  });

  it("keeps what was done when how often changes", () => {
    const once = task({ done: true, doneAt: at(16, 9) });
    expect(changeRepeat(once, "daily", NOW)).toEqual({ done: false, doneAt: 0, log: [at(16, 9)] });
    const ended = task({ repeat: "daily", done: true, doneAt: 0, log: [at(10, 9), at(12, 9)] });
    expect(changeRepeat(ended, "", NOW)).toEqual({ doneAt: at(12, 9) });
    expect(changeRepeat({ ...ended, log: [] }, "", NOW)).toEqual({ doneAt: NOW });
    expect(changeRepeat(ended, "weekly", NOW)).toEqual({});
  });

  it("leaves a name its capital after “when”", () => {
    expect(withCue("Mum should be called", "tonight")).toBe("Tonight, Mum should be called");
    expect(withCue("Paris trip: book it", "On Friday")).toBe("On Friday, Paris trip: book it");
    expect(withCue("Anna anrufen", "heute")).toBe("Heute, Anna anrufen");
    expect(withCue("Mark should hear of it", "today")).toBe("Today, Mark should hear of it");
    expect(withCue("Walk round the block", "After lunch")).toBe("After lunch, walk round the block");
    expect(withCue("Ring Sam", "after lunch")).toBe("After lunch, ring Sam");
  });
});

describe("an action in one's own words", () => {
  it("hints when it is too big to start", () => {
    for (const vague of ["Be more productive", "Get better at sleeping", "Focus on your health", "बेहतर बनें"]) expect(isVague(vague)).toBe(true);
    for (const fine of ["Put the phone in another room", "Be in bed before 11", "Walk for ten minutes", ""]) expect(isVague(fine)).toBe(false);
  });
  it("keeps an if-then plan in the words", () => {
    expect(withCue("Walk round the block", "after breakfast,")).toBe("After breakfast, walk round the block");
    expect(withCue("I will ring Sam", "On Friday")).toBe("On Friday, I will ring Sam");
    expect(withCue("  Walk  ", "")).toBe("Walk");
    expect(withCue("After breakfast, walk", "After breakfast")).toBe("After breakfast, walk");
    expect(withCue("टहलें", "नाश्ते के बाद")).toBe("नाश्ते के बाद, टहलें");
  });
});
