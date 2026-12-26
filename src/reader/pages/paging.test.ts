import { describe, expect, it } from "vitest";
import { footOf, joinLines, lineAt, nextTop, previousTop, type Line } from "./paging";

/** Twenty lines of 30, the eleventh a heading. */
const lines: Line[] = Array.from({ length: 20 }, (_, i) => ({ top: i * 30, bottom: i * 30 + 26, heading: i === 9 }));

describe("turning pages", () => {
  it("cuts between lines and never leaves a heading at the foot", () => {
    expect(nextTop(lines, 0, 100)).toBe(90);
    expect(nextTop(lines, 0, 300)).toBe(270);
    expect(footOf(lines, 0, 300)).toBe(270);
  });
  it("goes back by what fits", () => {
    expect(previousTop(lines, 90, 100)).toBe(0);
    expect(previousTop(lines, 270, 120)).toBe(150);
    expect(previousTop(lines, 0, 100)).toBe(0);
  });
  it("goes through something taller than the page", () => {
    expect(nextTop([{ top: 0, bottom: 900 }, { top: 910, bottom: 930 }], 0, 300)).toBe(300);
  });
  it("has no page after the last", () => {
    expect(nextTop(lines, 540, 100)).toBeNull();
  });
  it("makes one line of pieces side by side, and finds the line at a height", () => {
    expect(joinLines([{ top: 0, bottom: 20 }, { top: 2, bottom: 22 }, { top: 30, bottom: 50 }])).toHaveLength(2);
    expect(lineAt(lines, 40)).toBe(30);
  });
});
