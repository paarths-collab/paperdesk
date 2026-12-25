import { describe, expect, it } from "vitest";
import { AGAIN_MS, cardStage, dayKey, dayStart, daysLater, ease, fillGap, firstReview, hasGap, hideGap, isDue, nextLabel, nextReview, retention, waitDays } from "./recall";
import { normalizeCard } from "./studyRows";
import type { Card, Grade } from "./types";

const at = (d: number, h = 12) => new Date(2026, 2, d, h).getTime();
const card = (over: Partial<Card> = {}) => normalizeCard({ id: "c", front: "Q", back: "A", ...firstReview(at(1)), ...over });
/** Answers a card each time it comes up. */
const run = (grades: Grade[], plan: "fixed" | "adaptive" = "fixed") => {
  let c = card(); const waits: number[] = [];
  for (const g of grades) { const now = c.due; c = nextReview(c, g, now, plan); waits.push(Math.round((c.due - now) / 86_400_000)); }
  return { c, waits };
};

describe("the days", () => {
  it("start at 4 in the morning", () => {
    expect(dayStart(at(10, 3))).toBe(at(9, 4));
    expect(dayStart(at(10, 4))).toBe(at(10, 4));
    expect(dayKey(at(10, 2))).toBe("2026-03-09");
    expect(daysLater(at(10, 23), 1)).toBe(at(11, 4));
  });
});

describe("the fixed plan", () => {
  it("asks after 1, 3, 7, 30 and 90 days", () => {
    expect(firstReview(at(1)).due).toBe(at(2, 4));
    expect(run(["good", "good", "good", "good", "good"]).waits).toEqual([3, 7, 30, 90, 90]);
  });
  it("starts again after a miss, repeats a hard one and skips after an easy one", () => {
    const { c } = run(["good", "good", "again"]);
    expect(c).toMatchObject({ step: -1, lapses: 1, reviews: 3, right: 2 });
    expect(c.due - c.last).toBe(AGAIN_MS);
    expect(nextReview(c, "good", c.due).step).toBe(0);
    expect(run(["hard"]).waits).toEqual([1]);
    expect(run(["easy"]).waits).toEqual([7]);
  });
  it("doesn't let early practice push a card away", () => {
    const { c } = run(["good", "good"]); // due in 7 days
    const early = nextReview(c, "good", c.last + 3_600_000);
    expect(early.step).toBe(c.step);
    expect(early.due).toBeGreaterThanOrEqual(c.due);
    expect(nextReview(c, "again", c.last + 3_600_000).step).toBe(-1); // but a miss counts
  });
  it("says on each button what will happen", () => {
    const c = card({ due: at(1) });
    expect(["again", "hard", "good", "easy"].map((g) => nextLabel(c, g as Grade, at(1)))).toEqual(["10 min", "tomorrow", "3 days", "7 days"]);
  });
});

describe("the adaptive plan", () => {
  it("is the same to begin with, then waits longer for what is easy and shorter for what slips", () => {
    expect(run(["good", "good"], "adaptive").waits).toEqual([3, 7]);
    const easy = run(["good", "good", "easy", "easy"], "adaptive").waits, hard = run(["good", "hard", "again", "good", "good"], "adaptive").waits;
    expect(easy[2]).toBeGreaterThan(90);
    expect(hard[4]).toBeLessThanOrEqual(3);
    expect(Math.max(...run(Array(12).fill("easy"), "adaptive").waits)).toBeLessThanOrEqual(366);
  });
  it("reads ease from the last answers only", () => {
    const h = (g: Grade[]) => ({ lapses: 0, history: g.map((grade, i) => ({ at: i + 1, grade })) });
    expect(ease(h(["again", "again"]))).toBe(1);
    expect(ease(h(["again", "again", "again"]))).toBe(0.5);
    expect(ease(h(["again", ...Array(8).fill("good")] as Grade[]))).toBeGreaterThan(1);
    expect(waitDays(h([]), 1, "adaptive")).toBe(3);
  });
});

describe("cards", () => {
  it("knows what is due, how firm it sits and how much is remembered", () => {
    expect(isDue(card({ due: 5 }), 5)).toBe(true);
    expect(isDue(card({ due: 5, suspended: true }), 5)).toBe(false);
    expect([card(), run(["good"]).c, run(["good", "good", "good"]).c].map(cardStage)).toEqual(["new", "learning", "remembered"]);
    expect(retention([], 1)).toBeNull();
    const { c } = run(["good", "again", "good", "good"]);
    expect(retention([c], c.last)).toBe(0.75);
  });
  it("hides and fills gaps", () => {
    expect(hasGap("plain")).toBe(false);
    expect(hideGap("Water boils at {{100}} degrees")).toBe("Water boils at _____ degrees");
    expect(fillGap("{{Water}} boils at {{100}}")).toBe("Water boils at 100");
  });
});
