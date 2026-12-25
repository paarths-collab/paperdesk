import { describe, expect, it } from "vitest";
import { byDay, finishDate, habit, lastDays, minutesToday, msToday, ownPace } from "./habit";
import { daysLater } from "./recall";
import type { Session } from "./types";

const NOW = new Date(2026, 5, 20, 21, 0).getTime();
const MIN = 60_000;
/** A sitting `ago` days back at eight in the evening. */
const at = (ago: number, more: Partial<Session> = {}): Session => ({
  id: Math.random().toString(36), kind: "read", docId: "d", start: daysLater(NOW, -ago) + 16 * 3_600_000, end: 0, ms: 10 * MIN, words: 2000, from: 0, to: 0,
  modes: [], mood: "", goalMinutes: 0, asked: 0, right: 0, understood: 0, updatedAt: 0, deleted: false, ...more,
});

describe("days", () => {
  it("adds up a day, by kind, and leaves deleted sittings out", () => {
    const days = byDay([at(0), at(0, { kind: "listen", ms: 5 * MIN, words: 700 }), at(0, { deleted: true }), at(1)]);
    expect(days.size).toBe(2);
    expect(minutesToday([at(0), at(0, { kind: "listen", ms: 5 * MIN })], NOW)).toBe(15);
    expect(days.get("2026-06-20")).toEqual({ day: "2026-06-20", ms: 15 * MIN, words: 2700, read: 10 * MIN, listen: 5 * MIN, recall: 0 });
  });
  it("lists the last days, empty ones too, and counts a late night with the evening before", () => {
    const late = at(1, { start: new Date(2026, 5, 20, 1, 30).getTime() });
    expect(lastDays([late], 3, NOW).map((d) => [d.day, d.ms])).toEqual([["2026-06-18", 0], ["2026-06-19", 10 * MIN], ["2026-06-20", 0]]);
    expect(minutesToday([], NOW)).toBe(0);
  });
  it("knows today exactly, so that half a minute short of a goal isn't the goal", () => {
    const today = [at(0, { ms: 14.5 * MIN }), at(1), at(0, { deleted: true })];
    expect(msToday(today, NOW)).toBe(14.5 * MIN);
    expect(minutesToday(today, NOW)).toBe(15);
    expect(msToday([], NOW)).toBe(0);
  });
});

describe("own reading speed", () => {
  it("waits for enough reading, and leaves out what wasn't reading", () => {
    expect(ownPace([at(0, { ms: 3 * MIN, words: 600 })], NOW)).toBe(0);
    expect(ownPace([at(0), at(1)], NOW)).toBe(200);
    expect(ownPace([at(0), at(1), at(0, { ms: MIN, words: 5000 }), at(0, { kind: "listen", words: 100 })], NOW)).toBe(200);
    expect(ownPace([at(45)], NOW)).toBe(0);
  });
  it("follows a change of speed", () => {
    expect(ownPace([at(25, { words: 1500 }), at(0, { words: 3000 })], NOW)).toBeGreaterThan(260);
  });
});

describe("the habit", () => {
  it("keeps yesterday's streak until today is over", () => {
    expect(habit([at(1), at(2), at(3)], NOW).streak).toBe(3);
    expect(habit([at(0), at(1), at(2), at(3)], NOW).streak).toBe(4);
    expect(habit([at(2), at(3)], NOW).streak).toBe(0);
    expect(habit([], NOW)).toEqual({ streak: 0, week: 0, score: 0 });
  });
  it("only slips a little for a missed day", () => {
    const steady = Array.from({ length: 40 }, (_, i) => at(i)), missed = steady.filter((_, i) => i !== 1);
    const a = habit(steady, NOW).score, b = habit(missed, NOW).score;
    expect(a).toBeGreaterThan(90);
    expect(a - b).toBeLessThan(10);
    expect(habit(missed, NOW).week).toBe(6);
  });
  it("doesn't count a day that isn't over against the score", () => {
    const upToYesterday = Array.from({ length: 30 }, (_, i) => at(i + 1));
    expect(habit(upToYesterday, NOW).score).toBeGreaterThan(80);
  });
});

describe("when a book will be finished", () => {
  it("goes by the last two weeks, days off included", () => {
    const every2nd = [at(0), at(2), at(4), at(6)]; // 8,000 words in 7 days
    const end = finishDate(16_000, every2nd, NOW)!;
    expect(Math.round((end.getTime() - daysLater(NOW, 0)) / 86_400_000)).toBe(14);
  });
  it("says nothing without enough to go by", () => {
    expect(finishDate(16_000, [at(0)], NOW)).toBeNull();
    expect(finishDate(0, [at(0), at(1)], NOW)).toBeNull();
    expect(finishDate(90_000_000, [at(0), at(1)], NOW)).toBeNull();
  });
});
