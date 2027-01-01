import { describe, expect, it } from "vitest";
import { BOX, extent, layout, MOST } from "./layout";

const overlap = (places: { x: number; y: number }[]) => {
  const all = [{ x: 0, y: 0 }, ...places];
  return all.some((a, i) => all.slice(i + 1).some((b) => Math.abs(a.x - b.x) < BOX.w && Math.abs(a.y - b.y) < BOX.h));
};

describe("the places of the picture", () => {
  it("lays no box on another, for forty different pictures", () => {
    for (let i = 0; i < 40; i++) {
      const n = 1 + ((i * 7) % MOST), places = layout(n, `idea ${i}`);
      expect(places).toHaveLength(n);
      expect(overlap(places), `picture ${i}`).toBe(false);
    }
    expect(overlap(layout(MOST, "full"))).toBe(false);
  });
  it("is the same next time, and different for another idea", () => {
    expect(layout(20, "memory")).toEqual(layout(20, "memory"));
    expect(layout(20, "memory")).not.toEqual(layout(20, "sleep"));
  });
  it("copes with nothing around the middle", () => {
    expect(layout(0, "alone")).toEqual([]);
    expect(extent([]).w).toBeGreaterThan(BOX.w);
  });
});
