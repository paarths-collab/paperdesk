import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { dueExperiments, itemExperiments, recordResult, removeExperiment, setExperimentDay, startExperiment } from "./experiments";
import { forgetItem } from "./forever";
import { dayKey, daysLater } from "./recall";
import { normalizeDoc } from "./repo";
import { normalizeTask } from "./studyRows";

const now = new Date(2026, 2, 7, 12).getTime();
const plan = { docId: "a", taskId: "t", days: 7, measure: "Minutes focused", before: 0, direction: "higher" } as const;
const habit = normalizeTask({ docId: "a", id: "t", text: "Put the phone away", repeat: "weekly", due: now, log: [now] });
beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.bulkPut(["a", "a:b"].map((id) => normalizeDoc({ id })));
  await db().tasks.bulkPut([habit, { ...habit, id: "u", docId: "a:b" }]);
});

it("logs only elapsed days, handles concurrent changes, and keeps the original habit and sync queue intact", async () => {
  const e = await startExperiment(plan, now), later = daysLater(now, 1);
  await expect(setExperimentDay(e, later, true, now)).rejects.toThrow("today");
  await expect(setExperimentDay(e, e.due, true, e.due)).rejects.toThrow("today");
  await Promise.all([now, later, now].map((at) => setExperimentDay(e, at, true, later)));
  expect((await itemExperiments("a"))[0].log).toEqual([dayKey(now), dayKey(later)]);
  await setExperimentDay(e, now, false, later);
  await expect(recordResult(e, 3, "keep", e.due - 1)).rejects.toThrow("still running");
  expect(await dueExperiments(e.due - 1)).toEqual([]);
  expect(await dueExperiments(e.due)).toMatchObject([{ log: [dayKey(later)] }]);
  await recordResult(e, 0, "adjust", e.due);
  expect(await dueExperiments(e.due)).toEqual([]);
  expect(await itemExperiments("a")).toMatchObject([{ after: 0, decision: "adjust" }]);
  await expect(recordResult(e, 5, "stop", e.due)).rejects.toThrow("no longer open");
  await expect(setExperimentDay(e, later, false, e.due)).rejects.toThrow("no longer open");
  await removeExperiment(e);
  expect(await itemExperiments("a")).toEqual([]);
  expect(await db().tasks.get("t")).toEqual(habit);
  expect(await db().outbox.count()).toBe(0);
});

it("starts one experiment at a time per action and excludes unavailable sources from the planner", async () => {
  await expect(startExperiment({ ...plan, taskId: "u" }, now)).rejects.toThrow("from this item");
  await expect(startExperiment({ ...plan, before: Infinity }, now)).rejects.toThrow("starting value");
  const e = await startExperiment({ ...plan, days: 30 }, now);
  expect(e.due).toBe(daysLater(now, 30));
  await expect(startExperiment(plan, now)).rejects.toThrow("already");
  await db().tasks.update("t", { deleted: true });
  expect(await dueExperiments(e.due)).toEqual([]);
  await db().tasks.update("t", { deleted: false });
  await db().docs.update("a", { deleted: true });
  expect(await dueExperiments(e.due)).toEqual([]);
  await db().docs.update("a", { deleted: false });
  expect(await dueExperiments(e.due)).toEqual([e]);
});

it("erases a forgotten item's private measurements without touching another item or library", async () => {
  await startExperiment(plan, now);
  const other = await startExperiment({ ...plan, docId: "a:b", taskId: "u" }, now);
  await forgetItem(db(), "a");
  expect(await itemExperiments("a")).toEqual([]);
  expect(await itemExperiments("a:b")).toEqual([other]);
  setCurrentUser(crypto.randomUUID());
  expect(await itemExperiments("a:b")).toEqual([]);
});
