import { afterEach, describe, expect, it } from "vitest";
import { findings, findingText, questionsAlone, sittings, type Finding } from "./learn";
import type { Session } from "./types";

const DAY = 86_400_000, NOW = new Date("2026-06-15T12:00:00Z").getTime();
const now = () => Promise.resolve();
const row = (i: number, more: Partial<Session> = {}): Session => ({
  id: `s${i}`, kind: "read", docId: `d${i % 3}`, start: NOW - (i + 1) * DAY / 2, end: NOW - (i + 1) * DAY / 2 + 600_000, ms: 600_000, words: 2000, from: 0, to: 0,
  modes: [], mood: "", goalMinutes: 0, asked: 0, right: 0, understood: 0, updatedAt: 1, deleted: false, ...more,
});
/** A repeatable chance. */
const chance = (seed: number) => { let s = seed; return () => (s = (s * 48271) % 2147483647) / 2147483647; };
/** A history where which aids were on says nothing about how it went. */
function noise(seed: number, n: number): Session[] {
  const r = chance(seed * 1009 + 17);
  return Array.from({ length: n }, (_, i) => {
    const modes = ["spotlight", "sentence", "ruler", "bionic"].filter(() => r() < 0.5), ms = Math.round(Math.exp(r() * 2) * 300_000), asked = r() < 0.5 ? 1 + Math.floor(r() * 3) : 0;
    return row(i, {
      modes, ms, kind: r() < 0.25 ? "listen" : "read", mood: r() < 0.3 ? "tired" : r() < 0.3 ? "focused" : "", goalMinutes: r() < 0.3 ? 5 : r() < 0.2 ? 25 : 0,
      understood: r() < 0.8 ? 1 + Math.floor(r() * 5) : 0, asked, right: Math.floor(r() * (asked + 1)),
    });
  });
}
/** 30 sittings with the spotlight and 30 without; followed more often with it. */
const effect = (seed: number, withIt = 0.85, without = 0.35) => {
  const r = chance(seed * 131 + 5);
  return Array.from({ length: 60 }, (_, i) => row(i, { modes: i % 2 ? ["spotlight"] : [], understood: r() < (i % 2 ? withIt : without) ? 4 : 2 }));
};

describe("what is found", () => {
  it("stays silent in at least 95 of 100 histories where nothing made a difference", async () => {
    let spoke = 0;
    for (let seed = 1; seed <= 200; seed++) if ((await findings(noise(seed, 20 + (seed % 5) * 20), NOW, now)).length) spoke++;
    expect(spoke).toBeLessThanOrEqual(10);
  }, 60_000);

  it("finds a real difference, says its numbers, and gives the same answer twice", async () => {
    let found = 0;
    for (let seed = 1; seed <= 40; seed++) if ((await findings(effect(seed), NOW, now))[0]?.id === "aid:spotlight") found++;
    expect(found).toBeGreaterThanOrEqual(36);
    const [first] = await findings(effect(3), NOW, now);
    expect(findingText(first)).toMatch(/^When the rest of the page was dimmed you followed more: \d+ of 30 against \d+ of 30\.$/);
    expect((await findings(effect(3), NOW, now))[0]).toEqual(first);
  }, 30_000);

  it("finds that sittings lasted longer and that more questions were right", async () => {
    const long = Array.from({ length: 30 }, (_, i) => row(i, { kind: i % 2 ? "listen" : "read", ms: (i % 2 ? 18 : 8) * 60_000 + i * 1000 }));
    expect((await findings(long, NOW, now)).map((f) => findingText(f))).toEqual(["When you listened you stayed longer: usually 18 minutes against 8."]);
    const asked = Array.from({ length: 30 }, (_, i) => row(i, { modes: i % 2 ? ["ruler"] : [], asked: 3, right: i % 2 ? 3 : i % 4 ? 1 : 0 }));
    expect((await findings(asked, NOW, now))[0]).toMatchObject({ id: "aid:ruler", outcome: "right", with: { good: 45, of: 45 } });
  });

  const all = (n: number, ms = 600_000): Session[] => Array.from({ length: n }, (_, i) => row(i, { ms, modes: i % 2 ? ["spotlight"] : [], understood: i % 2 ? 5 : 1 }));
  it("needs five sittings on each side and forty minutes", async () => {
    expect(await findings([], NOW, now)).toEqual([]);
    expect(await findings(all(1), NOW, now)).toEqual([]);
    expect(await findings(all(9), NOW, now)).toEqual([]);
    expect(await findings(all(12, 3 * 60_000), NOW, now)).toEqual([]);
    expect((await findings(all(12), NOW, now)).map((f: Finding) => f.id)).toEqual(["aid:spotlight"]);
  });

  it("looks only at the last half year, and keeps up with years of history", async () => {
    expect(await findings(all(40).map((s) => ({ ...s, start: s.start - 400 * DAY, end: s.end - 400 * DAY })), NOW, now)).toEqual([]);
    const huge = Array.from({ length: 6000 }, (_, i) => row(i, { start: NOW - i * 3_600_000 * 4, end: NOW - i * 3_600_000 * 4 + 600_000, modes: i % 2 ? ["spotlight"] : [], understood: i % 2 ? 5 : 2 }));
    const t = performance.now();
    expect((await findings(huge, NOW, now))[0].id).toBe("aid:spotlight");
    expect(performance.now() - t).toBeLessThan(5000);
  });

  it("doesn't take one-sentence view for marking the sentence", async () => {
    const view = Array.from({ length: 30 }, (_, i) => row(i, { modes: i % 2 ? ["sentence", "one-sentence"] : [], understood: i % 2 ? 5 : 1 }));
    expect((await findings(view, NOW, now)).map((f) => f.id)).toEqual(["aid:one-sentence"]);
  });
});

describe("sittings", () => {
  const tz = process.env.TZ;
  afterEach(() => { process.env.TZ = tz; });

  it("puts the rows of one visit together, with its questions, and leaves practice out", () => {
    const at = (m: number) => ({ start: NOW + m * 60_000, end: NOW + (m + 5) * 60_000, docId: "d" });
    const list = sittings([
      row(1, { ...at(0), modes: ["ruler"], understood: 4 }), row(2, { ...at(6), kind: "listen", asked: 2, right: 1 }),
      row(3, { ...at(12), kind: "recall", asked: 1, right: 1, from: 100, to: 900 }),
      // Flashcards practised ten minutes later: no place in the text, so not questions about what was read.
      row(7, { ...at(15), kind: "recall", asked: 2, right: 1 }), row(4, { ...at(200) }), row(5, { ...at(0), kind: "recall", docId: "", asked: 4 }), row(6, { ...at(2), deleted: true }),
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ read: 600_000, listen: 600_000, ms: 1_200_000, asked: 3, right: 2, understood: 4 });
  });
  it("keeps the answers of a visit that was only questions, and not those of practice", () => {
    const later = { docId: "d", start: NOW, end: NOW + 90_000 };
    const rows = [row(1, { docId: "d", start: NOW - DAY, end: NOW - DAY + 600_000 }), row(2, { ...later, kind: "recall", asked: 4, right: 4, from: 2238, to: 2634 }), row(3, { ...later, kind: "recall", asked: 3, right: 1 })];
    expect(questionsAlone(rows).map((r) => r.id)).toEqual(["s2"]);
    expect(sittings(rows)).toHaveLength(1);
  });
  it("needs no day or time zone to tell them apart", () => {
    for (const zone of ["Pacific/Kiritimati", "America/Los_Angeles", "Asia/Kolkata"]) {
      process.env.TZ = zone;
      expect(sittings([row(1), row(2, { docId: "d1", start: NOW - DAY + 60_000, end: NOW - DAY + 90_000 })]).length, zone).toBe(1);
    }
  });
});
