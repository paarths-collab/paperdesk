import { describe, expect, it } from "vitest";
import { align, FRAME, loudness, pausesIn, weightOf, type Line } from "./align";

/** A loudness curve: speech and pauses as they are listed, [seconds, spoken?]. */
function curve(stretches: [number, boolean][]): Float32Array {
  const out: number[] = [];
  let seed = 3;
  for (const [seconds, spoken] of stretches) for (let i = 0; i < Math.round(seconds / FRAME); i++) { seed = (seed * 16807) % 2147483647; out.push((spoken ? -18 : -62) + (seed % 6)); }
  return new Float32Array(out);
}
const PACE = 0.065;
/** A recording of these sentence lengths (in letters), and the true start of each. */
function recording(lengths: number[], o: { intro?: boolean; skip?: number[] } = {}) {
  const parts: [number, boolean][] = [[0.4, false]], lines: Line[] = [], truth: (number | null)[] = [];
  let at = 0.4;
  const add = (seconds: number, spoken: boolean) => { parts.push([seconds, spoken]); at += Math.round(seconds / FRAME) * FRAME; };
  if (o.intro) { add(6, true); add(1.4, false); }
  lengths.forEach((n, i) => {
    const last = i % 4 === 3;
    lines.push({ start: i * 100, end: i * 100 + 99, weight: n, last });
    if (o.skip?.includes(i)) { truth.push(null); return; }
    truth.push(at);
    // A comma in the longer ones: a short pause that isn't the end.
    if (n > 60) { add((n * PACE) / 2, true); add(0.2, false); add((n * PACE) / 2, true); } else add(n * PACE, true);
    add(last ? 0.9 : 0.45, false);
  });
  return { db: curve(parts), lines, truth };
}
const LENGTHS = [58, 35, 68, 24, 25, 88, 29, 44, 12, 79, 23, 110, 35, 61, 50, 90, 18, 33, 72, 41, 55, 27, 66, 48];
const near = (out: { from: number }[], truth: (number | null)[]) => truth.filter((t, i) => t !== null && Math.abs(out[i].from - t) <= 1).length;

describe("how loud and how long", () => {
  it("weighs stops, figures and other scripts", () => {
    expect(weightOf("One, two.")).toBe(8);
    expect(weightOf("1984")).toBe(16);
    expect(weightOf("आज।")).toBe(2);
    expect(weightOf("")).toBe(1);
  });
  it("finds the pauses", () => {
    expect(loudness(new Float32Array(16000).fill(0.5), 8000)).toHaveLength(100);
    const found = pausesIn(curve([[1, true], [0.5, false], [1, true], [0.04, false], [1, true]]));
    expect(found).toHaveLength(1);
    expect(found[0].a).toBeCloseTo(1, 1);
    expect(found[0].b).toBeCloseTo(1.5, 1);
  });
});

describe("placing sentences", () => {
  it("finds each one, past a spoken introduction and a sentence that was left out", async () => {
    const { db, lines, truth } = recording(LENGTHS, { intro: true, skip: [9] });
    const out = await align(lines, db);
    expect(near(out, truth)).toBeGreaterThanOrEqual(21);
    // Where it says it is sure, it is right.
    const sure = out.map((o, i) => ({ o, t: truth[i] })).filter((x) => x.o.sure);
    expect(sure.length).toBeGreaterThan(10);
    for (const { o, t } of sure) expect(Math.abs(o.from - t!)).toBeLessThan(1);
    for (let i = 1; i < out.length; i++) expect(out[i].from).toBeGreaterThanOrEqual(out[i - 1].from);
  });
  it("holds to what the person heard", async () => {
    const { db, lines, truth } = recording(LENGTHS, { intro: true });
    const out = await align(lines, db, { fixed: [{ line: 12, at: truth[12]! + 1 }] });
    expect(out[12].sure).toBe(true);
    expect(Math.abs(out[12].from - truth[12]!)).toBeLessThan(1);
  });
  it("is not sure of anything in sound that doesn't fit, and copes with next to nothing", async () => {
    const hum = await align(recording(LENGTHS).lines, curve([[90, true]]));
    expect(hum.filter((o) => o.sure)).toHaveLength(0);
    expect(await align([], curve([[3, true]]))).toEqual([]);
    expect(await align([{ start: 0, end: 5, weight: 5 }], new Float32Array())).toEqual([]);
    expect(await align([{ start: 0, end: 5, weight: 5 }], curve([[1, true]]))).toHaveLength(1);
  });
  it("manages two hours", async () => {
    const lengths = Array.from({ length: 1500 }, (_, i) => LENGTHS[(i * 7) % LENGTHS.length]);
    const { db, lines, truth } = recording(lengths, { intro: true });
    const out = await align(lines, db);
    expect(near(out, truth)).toBeGreaterThan(1400);
  }, 30_000);
});
