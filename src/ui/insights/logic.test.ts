import { afterEach, describe, expect, it } from "vitest";
import type { Card, Session, Task } from "../../lib/types";
import { byDay } from "../../lib/habit";
import { questionsAlone, sittings } from "../../lib/learn";
import { calendar, came, dayOf, daysCsv, daysToWait, emptyOf, fading, following, nextDay, spanOf, stays, validDay, week, type Everything } from "./logic";

const local = (d: number, h = 12, month = 5) => new Date(2026, month, d, h).getTime();
const NOW = local(15);
const session = (at: number, more: Partial<Session> = {}): Session => ({
  id: String(at), kind: "read", docId: "d", start: at, end: at + 600_000, ms: 600_000, words: 1500, from: 0, to: 0, modes: [], mood: "", goalMinutes: 0, asked: 0, right: 0, understood: 0, updatedAt: 1, deleted: false, ...more,
});
const card = (more: Partial<Card>): Card => ({
  id: "c", kind: "basic", docId: "d", highlightId: "", front: "q", back: "a", context: "", source: "me", step: 0, due: 0, last: 0, reviews: 0, right: 0, lapses: 0, suspended: false, history: [], created: NOW, updatedAt: 1, deleted: false, ...more,
});
const empty: Everything = { sessions: [], cards: [], tasks: [], highlights: [], notes: [] };

describe("days", () => {
  const tz = process.env.TZ;
  afterEach(() => { process.env.TZ = tz; });

  it("begin at 4 in the morning, so a late evening counts for the day before", () => {
    const d = dayOf({ ...empty, sessions: [session(local(15, 3)), session(local(15, 5), { docId: "e" })] }, "2026-06-14");
    expect(d.sittings.map((s) => s.docId)).toEqual(["d"]);
    expect(emptyOf(dayOf(empty, "2026-06-14"))).toBe(true);
  });
  it("hold across clock changes and time zones", () => {
    for (const zone of ["Europe/London", "America/Santiago", "Australia/Lord_Howe", "Asia/Kolkata"]) {
      process.env.TZ = zone;
      let key = "2026-01-01";
      for (let i = 0; i < 365; i++) {
        const [from, to] = spanOf(key), next = nextDay(key, 1);
        expect(to, `${zone} ${key}`).toBe(spanOf(next)[0]);
        expect((to - from) / 3_600_000).toBeGreaterThanOrEqual(23);
        expect(nextDay(next, -1), zone).toBe(key);
        key = next;
      }
      expect(key).toBe("2027-01-01");
      const year = calendar(new Map(), 52, new Date(2026, 9, 26, 4).getTime()).flat();
      expect(new Set(year.map((c) => c.day)).size, zone).toBe(364);
    }
  });
  it("accept only real dates from the address", () => {
    expect(["2026-02-28", "2026-02-30", "26-2-1", "x"].map(validDay)).toEqual([true, false, false, false]);
  });
});

describe("the overview's numbers", () => {
  it("counts the week's reading and listening, without card practice", () => {
    const w = week([session(local(15)), session(local(14), { kind: "listen" }), session(local(13), { kind: "recall" }), session(local(1))], NOW);
    expect(w).toMatchObject({ ms: 1_200_000, read: 600_000, listen: 600_000, active: 2 });
    expect(w.days.map((d) => d.day.slice(8))).toEqual(["09", "10", "11", "12", "13", "14", "15"]);
  });
  it("counts a day under a minute nowhere", () => {
    const w = week([session(local(15)), session(local(12), { ms: 40_000 })], NOW);
    expect(w).toMatchObject({ ms: 600_000, read: 600_000, active: 1 });
    expect(w.days[3]).toMatchObject({ day: "2026-06-12", ms: 0, read: 0 });
  });
  it("counts the answers of a visit that was only questions, on the screen, the day and the file", () => {
    const asked = session(local(15), { kind: "recall", ms: 90_000, words: 0, asked: 4, right: 4, from: 10, to: 900 });
    const practice = session(local(15, 14), { kind: "recall", docId: "d", asked: 3, right: 1 });
    const rows = [asked, practice];
    expect(following(sittings(rows), NOW, questionsAlone(rows))).toMatchObject({ asked: 4, right: 4, answered: 0 });
    const day = dayOf({ ...empty, sessions: rows }, "2026-06-15");
    expect(day).toMatchObject({ asked: 4, right: 4, sittings: [], ms: 0 });
    expect(emptyOf(day)).toBe(false);
    expect(daysCsv({ ...empty, sessions: rows }).split("\r\n")[1]).toBe("2026-06-15,0,0,0,0,0,0,4,4,0,0,0,0,0,0");
  });
  it("counts a habit once a day, and a weekly one once a week, however many devices ticked it", () => {
    const habit = (more: Partial<Task>): Task => ({ id: "t", docId: "", highlightId: "", text: "x", done: false, doneAt: 0, due: 0, repeat: "daily", remind: "", log: [], created: local(1), updatedAt: 1, deleted: false, ...more });
    const tasks = [habit({ log: [local(10, 8), local(10, 9), local(11)] }), habit({ repeat: "weekly", log: [local(9), local(11)] })];
    expect(came(tasks, [], [], NOW).habits).toBe(3);
    const lines = daysCsv({ ...empty, tasks }).split("\r\n");
    expect(lines.find((l) => l.startsWith("2026-06-10"))).toMatch(/,1$/);
  });
  it("says when a fading idea comes back, if Practice has nothing for it now", () => {
    const missed = card({ step: -1, lapses: 1, due: local(16, 4), last: local(15, 9), history: [{ at: local(15, 9), grade: "again" }] });
    expect(daysToWait([missed], "d", 20, NOW)).toBe(1);
    expect(daysToWait([{ ...missed, due: local(18, 4) }], "d", 20, NOW)).toBe(3);
    expect(daysToWait([{ ...missed, due: local(14, 4) }], "d", 20, NOW)).toBe(0);
    // Due, but today's share is used up.
    expect(daysToWait([{ ...missed, due: local(14, 4) }], "d", 1, NOW)).toBe(1);
  });
  it("names the day of the fading idea, not of another card of the item", () => {
    const missed = card({ step: -1, lapses: 1, due: local(18, 4), last: local(12, 9), history: [{ at: local(12, 9), grade: "again" }] });
    const firm = card({ step: 3, due: local(16, 4) });
    expect(daysToWait([missed, firm], "d", 20, NOW)).toBe(3);
    // A firm card that is due now is not a fading idea to practise.
    expect(daysToWait([missed, { ...firm, due: local(14, 4) }], "d", 20, NOW)).toBe(3);
    // Of several, the first to come.
    expect(daysToWait([missed, { ...missed, id: "sooner", due: local(17, 4) }], "d", 20, NOW)).toBe(2);
  });
  it("keeps what was answered in the past, also for cards that can't be asked now", () => {
    const answered = card({ history: [{ at: local(10), grade: "good" }] });
    expect(stays([], NOW, [answered])).toMatchObject({ total: 0, answers: 1, remembered: 1 });
    expect(dayOf({ ...empty, past: [answered] }, "2026-06-10")).toMatchObject({ answers: 1, remembered: 1 });
  });
  it("sorts the answers into eight weeks", () => {
    const f = following(sittings([session(local(15), { understood: 5, asked: 2, right: 1 }), session(local(5), { understood: 2 }), session(local(1, 12, 0), { understood: 5 })]), NOW);
    expect(f).toMatchObject({ answered: 2, followed: 1, asked: 2, right: 1 });
    expect(f.weeks.map((w) => `${w.followed}/${w.answered}`).slice(-3)).toEqual(["0/0", "0/1", "1/1"]);
  });
  it("tells what stays and what is slipping", () => {
    const cards = [
      card({ step: 3, reviews: 4, history: [{ at: local(1, 12, 1), grade: "good" }, { at: local(10), grade: "good" }] }),
      card({ step: 0, reviews: 1, history: [{ at: local(10), grade: "good" }] }),
      card({ step: -1, reviews: 3, lapses: 1, history: [{ at: local(1), grade: "good" }, { at: local(12), grade: "again" }] }),
      card({}),
    ];
    expect(stays(cards, NOW)).toMatchObject({ total: 4, firm: 1, learning: 2, fresh: 1, learned: 1, answers: 4, remembered: 3 });
    expect(fading(cards, NOW)).toEqual([{ docId: "d", count: 1 }]);
    expect(fading(cards, local(15, 12, 8))).toEqual([]);
  });
  it("counts what came of it", () => {
    const task = (more: Partial<Task>): Task => ({ id: "t", docId: "", highlightId: "", text: "x", done: false, doneAt: 0, due: 0, repeat: "", remind: "", log: [], created: 0, updatedAt: 1, deleted: false, ...more });
    expect(came([task({ done: true, doneAt: local(10) }), task({ repeat: "daily", log: [local(2), local(3)] }), task({ done: true, doneAt: local(1, 12, 0) })], [], [], NOW)).toEqual({ done: 1, habits: 2, highlights: 0, notes: 0 });
  });
  it("puts the calendar's columns on Mondays and leaves days to come blank", () => {
    const weeks = calendar(byDay([session(local(15), { ms: 30 * 60_000 })]), 4, NOW);
    expect(weeks.map((w) => new Date(`${w[0].day}T12:00`).getDay())).toEqual([1, 1, 1, 1]);
    expect(weeks[3][0]).toMatchObject({ day: "2026-06-15", minutes: 30, level: 3, future: false });
    expect(weeks[3][1].future).toBe(true);
  });
  it("writes one line of CSV for each day with anything", () => {
    const csv = daysCsv({ ...empty, sessions: [session(local(14), { understood: 5 }), session(local(14, 20), { kind: "listen", docId: "e" })], cards: [card({ created: local(12), history: [{ at: local(14), grade: "again" }] })] });
    expect(csv.split("\r\n")).toEqual([
      "date,minutes reading,minutes listening,words,sittings,sittings followed,sittings answered,questions asked,questions right,flashcards answered,flashcards remembered,highlights,flashcards made,notes,actions done",
      "2026-06-12,0,0,0,0,0,0,0,0,0,0,0,1,0,0", "2026-06-14,10,10,3000,2,1,1,0,0,1,0,0,0,0,0", "",
    ]);
  });
});
