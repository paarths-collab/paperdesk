// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { recordResult, setExperimentDay, startExperiment } from "./experiments";
import { saveGoalOutcome } from "./goalOutcome";
import { coachDetails, studyPatterns } from "./hermesLearning";
import { forgetHermesMemory, readHermesMemory, resetLearning, saveHermesMemory } from "./hermesMemory";
import { daysLater } from "./recall";
import { normalizeDoc } from "./repo";
import { normalizeCard, normalizeSession, normalizeTask } from "./studyRows";
import { dayMark } from "./tasks";

const now = Date.now(), docId = "source";
const doc = normalizeDoc({ id: docId, title: "Secret title", goal: "Secret goal" });
const recent = (id: string, source = docId, grade = "again", at = now - 10_000) =>
  normalizeCard({ id, docId: source, last: at, updatedAt: at, front: "Secret question", history: [{ at, grade }] });
const learn = async (item = "") => studyPatterns(await readHermesMemory(), item, now);

beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.bulkPut([doc, { ...doc, id: "private", noAi: true }, { ...doc, id: "deleted", deleted: true }]);
  await saveHermesMemory({ enabled: true });
});
afterEach(async () => { await db().delete(); setCurrentUser(null); });

describe("learning from real activity", () => {
  it("requires independent permissions for local adaptation and sharing, and excludes private, missing, old and future data", async () => {
    await db().cards.bulkPut([recent("a"), recent("b"), recent("c", docId, "good"), recent("d", "private"), recent("e", "deleted"),
      recent("f", "missing"), recent("g", docId, "again", daysLater(now, -100)), recent("h", docId, "again", now + 10000)]);
    expect(await learn()).toBeNull();
    await saveHermesMemory({ learn: true });
    const local = await learn(docId);
    expect(local).toMatchObject({ priority: "recall", weakItem: docId });
    expect(local?.summary).toContain("Missed 2/3 recent reviews on this item");
    expect(local?.summary).not.toMatch(/Secret|source/);
    expect(coachDetails(await readHermesMemory(), local)).toEqual({ preferred: "auto", memory: "" });
    await saveHermesMemory({ shareLearning: true });
    expect(coachDetails(await readHermesMemory(), local)).toEqual({ preferred: "card", memory: local?.summary });
    await db().docs.update(docId, { noAi: true });
    expect(await learn()).toBeNull();
    expect(await learn(docId)).toBeNull();
    expect(await db().outbox.count()).toBe(0);
  });

  it("changes guidance as recall improves, respects manual overrides and can start fresh", async () => {
    await saveHermesMemory({ learn: true, shareLearning: true });
    await db().cards.bulkPut(Array.from({ length: 5 }, (_, i) => recent(String(i))));
    expect((await learn())?.priority).toBe("recall");
    await db().cards.bulkPut(Array.from({ length: 5 }, (_, i) => recent(String(i), docId, "easy")));
    const progress = await learn();
    expect(progress?.priority).toBe("stretch");
    expect(coachDetails(await readHermesMemory(), progress).preferred).toBe("action");
    await saveHermesMemory({ preference: "card", difficulty: "simpler" });
    const details = coachDetails(await readHermesMemory(), await learn());
    expect(details.preferred).toBe("card");
    expect(details.memory).toContain("worked example");
    expect(details.memory).not.toContain("counterexample");
    await resetLearning();
    expect(await learn()).toBeNull();
    expect(await db().cards.count()).toBe(5);
    await forgetHermesMemory();
    expect(await db().meta.count()).toBe(0);
  });

  it("learns a typical session from active minutes, ignores a long outlier and responds to understanding", async () => {
    await saveHermesMemory({ learn: true });
    await db().sessions.bulkPut([5, 7, 65, 1].map((minutes, i) => {
      const start = daysLater(now, -5 + i), ms = minutes * 60_000;
      return normalizeSession({ id: String(i), docId, start, end: start + ms, ms, understood: 2, deleted: i === 3 });
    }));
    expect(await learn()).toMatchObject({ minutes: 7, priority: "recall" });
  });

  it("responds to actual attempts, unresolved goals and measured experiments without quoting the task or measure", async () => {
    await saveHermesMemory({ learn: true });
    await db().tasks.bulkPut(["a", "b"].map(id => normalizeTask({ id, docId, created: daysLater(now,-10), updatedAt: now, text: "Secret action", due: dayMark(now) })));
    expect(await learn()).toMatchObject({ priority: "apply", openItem: docId });
    await db().tasks.update("b", { done: true, doneAt: now - 3000 });
    expect((await learn())?.priority).toBe("steady");
    await saveGoalOutcome(docId, doc.goal!, "not-yet");
    expect((await studyPatterns(await readHermesMemory(), docId))?.priority).toBe("apply");
    const start = daysLater(now, -8);
    const trial = await startExperiment({ days: 7, taskId: "a", docId, measure: "Secret measure", direction: "lower", before: 10 }, start);
    await setExperimentDay(trial, start, true, now);
    await recordResult(trial, 11, "adjust", now);
    const result = await learn();
    expect(result?.priority).toBe("apply");
    expect(result?.summary).toContain("0/1 experiments");
    expect(result?.summary).not.toMatch(/Secret|source/);
  });
});
