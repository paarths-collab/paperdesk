import { describe, expect, it } from "vitest";
import { bandAround, bandAt, lineNear, type LineAt } from "./lines";

/** Two paragraphs of three lines, a line every 30 px, and a heading with taller letters. */
const LINES = [[100, 124], [130, 154], [160, 184], [212, 236], [242, 266], [272, 296], [352, 392]];
const lineAt: LineAt = (y) => { const l = LINES.find(([a, b]) => Math.abs((a + b) / 2 - y) <= 18); return l ? { top: l[0], bottom: l[1] } : null; };

describe("the ruler lies on whole lines", () => {
  it("finds the upper of the two lines around a height of the window", () => {
    expect(lineNear(lineAt, 128, 30)).toEqual({ top: 100, bottom: 124 });
    expect(lineNear(lineAt, 258, 30)).toEqual({ top: 242, bottom: 266 });
  });
  it("finds the nearest one in the gap between paragraphs, and none over a picture", () => {
    expect(lineNear(lineAt, 198, 30)).toEqual({ top: 160, bottom: 184 });
    expect(lineNear(lineAt, 320, 30)).toEqual({ top: 272, bottom: 296 });
    expect(lineNear(lineAt, 700, 30)).toBeNull();
  });
  it("is two lines high around one line, also when the next one starts a new paragraph", () => {
    const band = bandAround({ top: 130, bottom: 154 }, lineAt, 30);
    expect(band.top).toBeLessThan(130);
    expect(band.bottom).toBeGreaterThan(184);
    expect(band.bottom).toBeLessThan(200);
    expect(bandAround({ top: 160, bottom: 184 }, lineAt, 30).bottom).toBeCloseTo(240.8);
  });
  it("goes around all of a longer sentence, and around the last line alone", () => {
    expect(bandAround({ top: 100, bottom: 184 }, lineAt, 30).bottom).toBeCloseTo(188.8);
    expect(bandAround({ top: 352, bottom: 392 }, lineAt, 30).bottom).toBeCloseTo(396.8);
    expect(bandAround({ top: 272, bottom: 296 }, lineAt, 30).bottom).toBeCloseTo(300.8);
  });
  it("stays in the window while it is moved by hand", () => {
    expect(bandAt(300, 30, 800)).toEqual({ top: 270, bottom: 330 });
    expect(bandAt(5, 30, 800).top).toBe(0);
    expect(bandAt(799, 30, 800).bottom).toBe(800);
  });
});
