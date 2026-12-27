import { expect, it } from "vitest";
import type { Experiment } from "./experiments";
import { dayKey, daysLater } from "./recall";
import { followUp, hasEvidence, readingRoi, timeLabel, timePerAction, type Evidence } from "./readingRoi";
import { normalizeCard, normalizeSession, normalizeTask } from "./studyRows";

const now = new Date(2026, 2, 10, 12).getTime(), min = 60_000;
const day = (d: number) => daysLater(now, d);
const a = { id: "a", title: "Focus", goal: "Write", deleted: false };
const b = { ...a, id: "b", title: "Learn" };
const empty: Evidence = { docs: [a, b], sessions: [], cards: [], tasks: [], assessments: [], experiments: [] };
const trial: Experiment = {
  id: "first", docId: "a", taskId: "phone", days: 7, start: day(-7), due: day(0), before: 5, after: 0, measure: "Interruptions",
  direction: "lower", recorded: now, log: [dayKey(day(-2))],
};

it("uses adjacent local reading days, excludes future and mixed sessions, and separates checks from later retrievals", () => {
  const report = readingRoi({ ...empty,
    sessions: [
      { start: day(-6), ms: 22 * min, asked: 3, right: 2 },
      { start: day(-6) - 1, ms: 10 * min },
      { start: day(-13) - 1, ms: 900 * min },
      { start: now, ms: min, kind: "recall", from: 2, asked: 1, right: 1 },
      { start: now, ms: min, kind: "recall", asked: 3, right: 2 },
      { start: now, ms: 2 * min, kind: "recall", docId: "" },
      { start: now + 1, ms: min }, { start: day(-2), deleted: true, ms: min },
    ].map((s) => normalizeSession({ docId: "a", ...s })),
    cards: [normalizeCard({ docId: "a", created: day(-6), history: [
      { at: day(-6) + 5, grade: "good" }, { at: day(-4), grade: "again" },
      { at: day(-4) + 100, grade: "good" }, { at: day(-1), grade: "hard" },
    ] })],
  }, now, 7);
  expect(report.totals).toMatchObject({ reading: 22 * min, practice: 2 * min, checked: 4, correct: 3, reviewed: 2, recalled: 1 });
  expect(report.previous?.reading).toBe(10 * min);
  expect(timePerAction(report.totals)).toBeNull();
});

it("deduplicates logs by task, filters unavailable items and requires logged behaviour for a measured improvement", () => {
  const result = readingRoi({
    ...empty, docs: [...empty.docs, { ...a, id: "gone", deleted: true }],
    sessions: ["a", "gone"].map((docId) => normalizeSession({ docId, ms: 25 * min, start: day(-2) })),
    tasks: [
      { id: "phone", repeat: "daily", log: [day(-2), day(-1)] }, { id: "end", repeat: "weekly", done: true },
      { id: "second", doneAt: now, done: true }, { id: "unlinked", docId: "b", doneAt: now, done: true },
      { id: "deleted", doneAt: now, done: true, deleted: true },
    ].map((t) => normalizeTask({ docId: "a", ...t })),
    assessments: [{ docId: "a", goalHash: "key", status: "yes", at: now }],
    experiments: [
      trial, { ...trial, after: 5 }, { ...trial, direction: "higher" }, { ...trial, log: [] },
      { ...trial, taskId: "deleted" }, { ...trial, docId: "b" },
    ],
  }, now, 30);
  expect(result.totals).toMatchObject({ applied: 3, timedActions: 2, met: 1, measured: 3, improved: 1, unchanged: 1, unlogged: 1 });
  expect(timePerAction(result.totals)).toBe(12.5 * min);
  expect(result.items.map((item) => item.id)).toEqual(["a", "b"]);
  expect(timeLabel(timePerAction(result.totals)!)).toBe("13 min");
});

it("can surface an overdue measurement in a quiet period without inventing a success", () => {
  const report = readingRoi({ ...empty, tasks: [normalizeTask({ id: trial.taskId, docId: "a" })],
    experiments: [{ ...trial, after: undefined, recorded: undefined, log: [] }],
  }, now, 7);
  expect(hasEvidence(report.totals)).toBe(false);
  expect(followUp(report)).toMatchObject({ action: "Measure again" });
  expect(readingRoi(empty, now, "all").previous).toBeUndefined();
  expect(timeLabel(10_000)).toBe("<1 min");
  expect(timeLabel(61 * min)).toBe("1 h 1 min");
});
