import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { actFor, learned, learnState, mayOffer, NEW_STATE, noThanks, saveLearnState, suggestion } from "./learnState";
import { DEFAULT_MODES } from "./reading";
import { saveSession } from "./study";

const DAY = 86_400_000, NOW = new Date(2026, 5, 15, 12).getTime(), settings = { modes: DEFAULT_MODES };

beforeEach(async () => {
  await Promise.all([db().kept.clear(), db().sessions.clear(), db().outbox.clear()]);
  for (let i = 0; i < 30; i++) await saveSession({ id: `s${i}`, kind: "read", docId: "d", start: NOW - (i + 1) * DAY, end: NOW - (i + 1) * DAY + 600_000, ms: 600_000, modes: i % 2 ? ["spotlight"] : [], understood: i % 2 ? 5 : 2 });
});

describe("offering what was learned", () => {
  it("offers once a week, on Home or at the end of a sitting, never both", async () => {
    const first = await suggestion("home", settings, NOW);
    expect(first).toMatchObject({ finding: { id: "aid:spotlight" }, act: { label: "Keep it on", change: { modes: { spotlight: true }, preset: "" } } });
    expect(await suggestion("home", settings, NOW + 3_600_000)).not.toBeNull(); // still there later that day
    expect(await suggestion("end", settings, NOW + 3_600_000)).toBeNull();
    expect(await suggestion("home", settings, NOW + 2 * DAY)).toBeNull();
    expect(await suggestion("end", settings, NOW + 7 * DAY)).not.toBeNull();
    expect(await suggestion("end", settings, NOW + 7 * DAY + 60_000)).toBeNull();
    expect(mayOffer({ ...NEW_STATE, offered: { at: NOW, id: "x", where: "end" } }, "home", NOW)).toBe(false);
  });
  it("doesn't come back for two months after “No thanks”", async () => {
    await noThanks("aid:spotlight", NOW);
    expect(await suggestion("home", settings, NOW)).toBeNull();
    expect((await learnState()).offered).toBeNull();
    expect((await learnState()).no).toEqual({ "aid:spotlight": NOW });
  });
  it("says nothing about what is on already, when learning is off, or about what was forgotten", async () => {
    expect(await suggestion("home", { modes: { ...DEFAULT_MODES, spotlight: true } }, NOW)).toBeNull();
    await saveLearnState({ ...NEW_STATE, on: false });
    expect(await suggestion("home", settings, NOW)).toBeNull();
    expect(await learned({ ...NEW_STATE, since: NOW }, NOW)).toEqual([]);
    expect(await learned(NEW_STATE, NOW)).toHaveLength(1);
  });
  it("is kept in one synced row", async () => {
    await saveLearnState({ ...NEW_STATE, on: false });
    expect((await db().kept.toArray()).map((k) => k.id)).toEqual(["library:learn:state"]);
    expect(await db().outbox.get("kept:library:learn:state")).toBeTruthy();
  });
  it("has a button for every kind of thing", () => {
    expect(actFor({ id: "aid:listen" }, settings)).toEqual({ label: "Listen now", open: { do: "listen" } });
    expect(actFor({ id: "aid:one-sentence" }, settings)?.open).toEqual({ do: "sentence" });
    expect(actFor({ id: "mood:tired" }, settings)?.open).toEqual({ preset: "tired" });
    expect(actFor({ id: "time:short" }, settings)?.open).toEqual({ do: "session" });
    expect(actFor({ id: "aid:phrase" }, settings)?.change?.modes?.guide).toBe("phrase");
    expect(actFor({ id: "aid:phrase" }, { modes: { ...DEFAULT_MODES, guide: "phrase" } })).toBeNull();
  });
});
