import { describe, expect, it, vi } from "vitest";
import type { Block } from "../units";
import { blocksNear, dimmed, meet, outside, stretch } from "./near";

/** Ten thousand paragraphs of 100 letters with a caption of 10 between them, each 50 px high. */
const blocks = Array.from({ length: 10_000 }, (_, index) => ({ index, start: index * 110, end: index * 110 + 100, heading: false }) as unknown as Block);
const boxAt = (scrolled: number) => (b: Block) => ({ top: b.index * 50 - scrolled, bottom: b.index * 50 + 50 - scrolled });

describe("the paragraphs near the window", () => {
  it("are found by walking out from the one being read, without measuring the rest of a long book", () => {
    const boxOf = vi.fn(boxAt(250_000));
    expect(blocksNear(blocks, 5002, boxOf, -400, 1200)).toEqual([4992, 5023]);
    expect(boxOf.mock.calls.length).toBeLessThan(40);
  });
  it("are right at the beginning, at the end and in an empty text", () => {
    expect(blocksNear(blocks, 0, boxAt(0), -400, 1200)).toEqual([0, 23]);
    expect(blocksNear(blocks, 9999, boxAt(499_400), -400, 1200)?.[1]).toBe(9999);
    expect(blocksNear([], 0, boxAt(0), -400, 1200)).toBeNull();
  });
  it("cover what lies between them, and everything before the first and after the last paragraph of the text", () => {
    expect(stretch(blocks, [3, 5], 2_000_000)).toEqual([330, 650]);
    expect(stretch(blocks, [0, 2], 2_000_000)).toEqual([0, 320]);
    expect(stretch(blocks, [9998, 9999], 2_000_000)).toEqual([9998 * 110, 2_000_000]);
  });
});

describe("what the spotlight dims", () => {
  it("is everything near the window but the lit place", () => {
    expect(dimmed([0, 1000], [200, 260])).toEqual([[0, 200], [260, 1000]]);
    expect(dimmed([0, 1000], [0, 60])).toEqual([[60, 1000]]);
    expect(dimmed([500, 1000], [400, 600])).toEqual([[600, 1000]]);
  });
  it("is nothing when nothing is lit, and all of it when the lit place is out of sight", () => {
    expect(dimmed([0, 1000], null)).toEqual([]);
    expect(dimmed([2000, 3000], [5000, 5100])).toEqual([[2000, 3000]]);
    expect(dimmed([2000, 3000], [500, 900])).toEqual([[2000, 3000]]);
    expect([meet([2000, 3000], [2900, 5100]), meet([2000, 3000], [3000, 5100]), meet([2000, 3000], [500, 2000])]).toEqual([true, false, false]);
  });
  it("leaves the part of a highlight that is lit as it is", () => {
    expect(outside([180, 300], [200, 260])).toEqual([[180, 200], [260, 300]]);
    expect(outside([210, 240], [200, 260])).toEqual([]);
    expect(outside([300, 340], [200, 260])).toEqual([[300, 340]]);
  });
});
