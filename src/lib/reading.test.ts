import { describe, expect, it } from "vitest";
import { DEFAULT_MODES, inMinutes, mergeModes } from "./reading";

it("says how long something takes in hours when there are some, and of a long book only about how long", () => {
  expect([0, 4, 60, 95, 119].map(inMinutes)).toEqual(["0 min", "4 min", "1 h", "1 h 35 min", "1 h 59 min"]);
  expect([121, 341, 475, 598, 719].map(inMinutes)).toEqual(["2 h", "5 h 40 min", "7 h 55 min", "10 h", "12 h"]);
});

describe("speed reading’s own speed", () => {
  it("is left out until there is one, is kept in bounds, and stays when something else changes", () => {
    expect(mergeModes(DEFAULT_MODES, { wpm: 300 })).not.toHaveProperty("speedWpm");
    const own = mergeModes(DEFAULT_MODES, { speedWpm: 5000 });
    expect([own.speedWpm, own.wpm]).toEqual([900, DEFAULT_MODES.wpm]);
    expect(mergeModes(own, { guide: "sentence", speedWpm: "fast" }).speedWpm).toBe(900);
  });
});
