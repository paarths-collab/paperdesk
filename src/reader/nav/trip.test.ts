import { describe, expect, it } from "vitest";
import { HOME, SETTLED, showsBack, trip, type Trip, type TripEvent } from "./trip";

const after = (...events: TripEvent[]): Trip => events.reduce(trip, HOME);
const left = (from: number): TripEvent => ({ type: "left", from });
const moved = (windows: number): TripEvent => ({ type: "moved", windows });
const reading = (seconds: number): TripEvent[] => Array.from({ length: seconds }, () => ({ type: "read" }));

describe("the way back", () => {
  it("shows once someone is really away, not for a small step", () => {
    expect(showsBack(after(left(100)))).toBe(false);
    expect(showsBack(after(left(100), moved(0.4)))).toBe(false);
    expect(showsBack(after(left(100), moved(0.4), moved(5)))).toBe(true);
  });
  it("goes when it is used or put away", () => {
    expect(showsBack(after(left(100), moved(5), { type: "back" }))).toBe(false);
    expect(after(left(100), moved(5), { type: "dismissed" })).toBe(HOME);
  });
  it("goes when they scroll back by themselves", () => {
    expect(after(left(100), moved(5), moved(0.2)).places).toEqual([]);
    expect(showsBack(after(left(100), moved(5), moved(0.5)))).toBe(true);
  });
  it("goes by itself after half a minute of reading in the new place", () => {
    const there = [left(100), moved(5)];
    expect(showsBack(after(...there, ...reading(SETTLED - 1)))).toBe(true);
    expect(after(...there, ...reading(SETTLED))).toBe(HOME);
    // Only time spent there counts.
    expect(after(left(100), ...reading(100)).places).toEqual([100]);
  });
  it("leads back step by step after a jump from a jump", () => {
    const footnote = [left(100), moved(5), ...reading(10), left(9000), moved(3)];
    expect(after(...footnote).places).toEqual([100, 9000]);
    const back = after(...footnote, { type: "back" }, moved(5));
    expect(back.places).toEqual([100]);
    expect(showsBack(back)).toBe(true);
  });
  it("starts the half minute again at the next jump", () => {
    const t = after(left(100), moved(5), ...reading(SETTLED - 1), left(9000), moved(3), ...reading(SETTLED - 1));
    expect(showsBack(t)).toBe(true);
  });
  it("ignores everything while there is nowhere to go back to", () => {
    expect(after(moved(4), { type: "back" }, ...reading(3))).toBe(HOME);
  });
});
