// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KitApi } from "./kit";
import { lookingAt } from "./passage";

/** A page of which only this stretch of the window (from, to) holds text: line 0 at its top, a line every 20 px, ten letters to a line. */
const page = (from: number, to: number, progress: number) => ({
  api: {
    progress, root: { getBoundingClientRect: () => ({ top: from, bottom: to, height: to - from, left: 0, width: 300 }) }, text: () => "x".repeat(((to - from) / 20) * 10),
    textAt: (_x: number, y: number) => (y >= from && y < to ? Math.floor((y - from) / 20) * 10 : -1), position: () => ({ offset: Math.max(0, Math.floor((90 - from) / 20) * 10) }),
  } as unknown as KitApi,
  attention: null,
});

describe("what someone is looking at", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is about a third down the window, and lower towards the end", () => {
    vi.stubGlobal("innerHeight", 1000);
    expect(lookingAt(page(-2000, 5000, 0.2))).toBe(1190); // 380 px down
    expect(lookingAt(page(-9000, 1000, 1))).toBe(4850); // 700 px down
  });
  it("is the end of a text that ends high up in the window", () => {
    vi.stubGlobal("innerHeight", 1000);
    const p = page(-4000, 240, 1);
    expect(lookingAt(p)).toBe(p.api.text().length - 1);
  });
});
