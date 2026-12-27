import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { putLoose } from "./feeds/loose";
import { answerHermesFollowUp, forgetHermesTask, hermesFollowUp, trackHermesTask } from "./hermesFollow";
import { forgetHermesMemory, HERMES_FOLLOWUPS, readHermesMemory, saveHermesMemory } from "./hermesMemory";
import { setSettings, DEFAULT_SETTINGS } from "./repo";
import { normalizeTask } from "./studyRows";
import type { Doc } from "./types";

const book = { id: "book", title: "A private title", noAi: false, deleted: false } as Doc;
const task = normalizeTask({ id: "a", docId: book.id, text: "Close my inbox for 10 minutes", created: 1 });
const done = { ...task, done: true, doneAt: 2 };
const entries = () => db().meta.get(HERMES_FOLLOWUPS);
const feedback = async () => (await readHermesMemory()).feedback;

beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.put(book);
  await db().tasks.put(done);
  await saveHermesMemory({ enabled: true, prompts: false });
});
afterEach(async () => { await db().delete(); setCurrentUser(null); });

describe("Hermes action follow-up", () => {
  it("tracks only the ID, waits for completion and uses the current task wording", async () => {
    expect(await hermesFollowUp([done], [book])).toBeNull();
    await Promise.all([trackHermesTask(task), trackHermesTask(task)]);
    expect((await entries())?.value).toEqual(["a"]);
    expect(await hermesFollowUp([task, { ...done, id: "other" }], [book])).toBeNull();
    const edited = { ...done, text: "Close the inbox for 5 minutes" };
    expect(await hermesFollowUp([edited], [book])).toEqual(edited);
    expect(await hermesFollowUp([{ ...done, deleted: true }], [book])).toBeNull();
    await forgetHermesTask(task.id);
    expect(await entries()).toBeUndefined();
    expect(await db().outbox.count()).toBe(0);
  });

  it("counts an actual tick for a habit, even if it is still ongoing", async () => {
    const habit = { ...task, repeat: "daily" as const };
    await trackHermesTask(habit);
    expect(await hermesFollowUp([{ ...habit, done: true }], [book])).toBeNull();
    const tried = { ...habit, log: [3] };
    expect(await hermesFollowUp([tried], [book])).toEqual(tried);
  });

  it("can track the first action in a feed item while it is joining the library", async () => {
    const doc = { ...book, id: "feed-article" }, action = { ...done, docId: doc.id };
    await putLoose({ doc, feedId: "feed", key: "one" });
    await trackHermesTask(action);
    expect(await hermesFollowUp([action], [])).toBeNull();
    expect(await hermesFollowUp([action], [doc])).toEqual(action);
  });

  it("pauses questions and ignores a stale tap when AI is turned off", async () => {
    await trackHermesTask(task);
    await setSettings({ ai: { ...DEFAULT_SETTINGS.ai, enabled: false } });
    expect(await hermesFollowUp([done], [book])).toBeNull();
    expect(await answerHermesFollowUp(done, "helpful")).toBe(false);
    await setSettings({ ai: { ...DEFAULT_SETTINGS.ai, enabled: true } });
    expect(await hermesFollowUp([done], [book])).toEqual(done);
  });

  it("records one rating across two tabs, without syncing or changing the task", async () => {
    await trackHermesTask(task);
    expect((await Promise.all([1, 2].map(() => answerHermesFollowUp(done, "helpful")))).sort()).toEqual([false, true]);
    expect(await feedback()).toEqual([{ kind: "action", rating: "helpful" }]);
    expect(await hermesFollowUp([done], [book])).toBeNull();
    expect(await db().tasks.get(task.id)).toEqual(done);
    expect(await db().outbox.count()).toBe(0);
    expect(JSON.stringify(await db().meta.toArray())).not.toContain(task.text);
  });

  it("dismisses one without rating or dropping the others", async () => {
    const other = { ...done, id: "b" };
    await Promise.all([trackHermesTask(task), trackHermesTask(other)]);
    expect(await answerHermesFollowUp(done, null)).toBe(true);
    expect(await feedback()).toEqual([]);
    expect(await hermesFollowUp([done, other], [book])).toEqual(other);
  });

  it("ignores a stale button after an undo, edit or deletion", async () => {
    await trackHermesTask(task);
    for (const row of [task, { ...done, text: "Other" }, { ...done, deleted: true }]) {
      await db().tasks.put(row);
      expect(await answerHermesFollowUp(done, "too-long")).toBe(false);
    }
    expect(await feedback()).toEqual([]);
  });

  it("respects private, missing and deleted sources when tracking, showing and answering", async () => {
    await trackHermesTask(task);
    for (const docs of [[{ ...book, noAi: true }], [{ ...book, deleted: true }], []]) {
      await db().docs.clear();
      await db().docs.bulkPut(docs);
      await trackHermesTask({ ...task, id: "hidden" });
      expect((await entries())?.value).toEqual([task.id]);
      expect(await hermesFollowUp([done], docs)).toBeNull();
      expect(await answerHermesFollowUp(done, "unhelpful")).toBe(false);
    }
    expect(await feedback()).toEqual([]);
  });

  it("forgets pending questions on disable or reset, including when the coach is turned on again", async () => {
    for (const disable of [() => saveHermesMemory({ enabled: false }), forgetHermesMemory]) {
      await trackHermesTask(task);
      await disable();
      await trackHermesTask(task);
      expect(await entries()).toBeUndefined();
      expect(await answerHermesFollowUp(done, "helpful")).toBe(false);
      await saveHermesMemory({ enabled: true });
      expect(await hermesFollowUp([done], [book])).toBeNull();
    }
  });
});
