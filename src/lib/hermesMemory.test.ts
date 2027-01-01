import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import {
  clearHermesFeedback, forgetHermesMemory, hermesContext, hermesPreference, longTermFormat, HERMES_FOLLOWUPS, PROFILE_LIMIT,
  readHermesMemory, recordHermesFeedback, saveHermesMemory,
} from "./hermesMemory";

beforeEach(async () => { await db().meta.clear(); });
afterEach(() => setCurrentUser(null));
const on = () => saveHermesMemory({ enabled: true, profile: "Compare new concepts to things I know." });
const preferred = async () => hermesPreference(await readHermesMemory());

describe("Hermes memory", () => {
  it("waits for consent, keeps the profile in one local library and queues nothing for sync", async () => {
    await recordHermesFeedback("action", "helpful");
    expect(await db().meta.count()).toBe(0);
    expect(await readHermesMemory()).toMatchObject({ enabled: false, prompts: false, feedback: [], profile: "" });
    await on();
    await recordHermesFeedback("action", "helpful");
    expect(await preferred()).toBe("action");
    expect(await db().outbox.count()).toBe(0);
    expect(await db().kept.count()).toBe(0);
    setCurrentUser("another-reader");
    expect(await readHermesMemory()).toMatchObject({ enabled: false, profile: "", feedback: [] });
    setCurrentUser(null);
    expect(await preferred()).toBe("action");
  });

  it("varies repeated suggestions, respects recent skips and lets the person override them", async () => {
    await on();
    expect(await preferred()).toBe("auto");
    await recordHermesFeedback("card", "helpful");
    expect(await preferred()).toBe("card");
    await recordHermesFeedback("card", "helpful");
    expect(await preferred()).toBe("action");
    await recordHermesFeedback("action", "skip");
    expect(await preferred()).toBe("card");
    await recordHermesFeedback("card", "unhelpful");
    expect(await preferred()).toBe("auto");
    await saveHermesMemory({ preference: "action" });
    expect(await preferred()).toBe("action");
  });

  it("summarises only recent feedback and changes the requested length", async () => {
    await on();
    await recordHermesFeedback("card", "unhelpful");
    await Promise.all(Array.from({ length: 10 }, () => recordHermesFeedback("card", "helpful")));
    await recordHermesFeedback("card", "too-long");
    await recordHermesFeedback("action", "too-long");
    const m = await readHermesMemory(), sent = hermesContext(m);
    expect(m.feedback).toHaveLength(12);
    expect(sent).toContain("Compare new concepts");
    expect(sent).toContain("10 flashcards helpful");
    expect(sent).not.toContain("unhelpful");
    expect(sent).toContain("short sentence");
    expect(sent).toContain("five minutes");
    await clearHermesFeedback();
    expect(hermesContext(await readHermesMemory())).toBe(m.profile);
  });

  it("drops untrusted extra fields and bounds the shared text", async () => {
    await db().meta.put({ key: "hermes:memory", value: {
      enabled: "yes", prompts: true, profile: "a".repeat(1500), preference: "bad",
      feedback: [null, { kind: "action", rating: "helpful", passage: "Private text" }, { kind: "card", rating: "Private text" }],
    } });
    const m = await readHermesMemory();
    expect(m).toMatchObject({ enabled: false, prompts: false, preference: "auto" });
    expect(m.feedback).toEqual([{ kind: "action", rating: "helpful" }]);
    expect(m.profile).toHaveLength(PROFILE_LIMIT);
    expect(hermesContext(m)).toBe("");
    expect(hermesContext({ ...m, enabled: true }).length).toBeLessThanOrEqual(1200);
  });

  it("writes inside a follow-up transaction and never enables itself after it is forgotten", async () => {
    await on();
    const d = db();
    await d.transaction("rw", d.meta, d.docs, d.tasks, async () => {
      await recordHermesFeedback("action", "unhelpful");
      await d.meta.put({ key: HERMES_FOLLOWUPS, value: ["x"] });
    });
    expect(await preferred()).toBe("card");
    await saveHermesMemory({ enabled: false });
    expect(await d.meta.get(HERMES_FOLLOWUPS)).toBeUndefined();
    expect(hermesContext(await readHermesMemory())).toBe("");
    expect(await preferred()).toBe("auto");
    expect((await readHermesMemory()).feedback).toHaveLength(1);
    await saveHermesMemory({ enabled: true, prompts: true });
    await d.meta.put({ key: HERMES_FOLLOWUPS, value: ["y"] });
    await d.meta.put({ key: "other-setting", value: true });
    await forgetHermesMemory();
    await recordHermesFeedback("card", "helpful");
    expect(await d.meta.toArray()).toEqual([{ key: "other-setting", value: true }]);
    expect(await readHermesMemory()).toMatchObject({ enabled: false, prompts: false, profile: "", feedback: [] });
  });
});

it("keeps optional helpfulness totals beyond the recent window, respects skips and clears totals on opt-out", async () => {
  await saveHermesMemory({ enabled: true, learn: true });
  for (let i = 0; i < 8; i++) await recordHermesFeedback("card", "unhelpful");
  expect(longTermFormat(await readHermesMemory())).toBe("auto");
  for (let i = 0; i < 13; i++) await recordHermesFeedback("action", "helpful");
  const m = await readHermesMemory();
  expect(m.feedback).toHaveLength(12);
  expect(m.totals?.card.unhelpful).toBe(8);
  expect(longTermFormat(m)).toBe("action");
  expect(hermesPreference(m)).toBe("card");
  await saveHermesMemory({ shareLearning: true });
  expect(await preferred()).toBe("action");
  await recordHermesFeedback("action", "skip");
  expect(await preferred()).toBe("card");
  await saveHermesMemory({ learn: false });
  expect((await readHermesMemory()).totals).toBeUndefined();
});
