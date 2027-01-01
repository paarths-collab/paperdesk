// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { db } from "../../lib/db";
import { dueExperiments, itemExperiments, startExperiment } from "../../lib/experiments";
import { daysLater } from "../../lib/recall";
import { addTask, removeTask } from "../../lib/study";
import { patient } from "../after/test-patient";
import { DOC, showPart, typeInto, type Shown } from "../test-reader";
import { Report } from "./Report";

let s: Shown | undefined;
const docId = DOC.id;
beforeEach(async () => {
  await Promise.all(db().tables.map((t) => t.clear()));
  await db().docs.put(DOC);
  await addTask({ id: "focus", docId, text: "Turn off alerts" });
});
afterEach(async () => { await s?.close(); s = undefined; });
const show = async () => {
  s = patient(await showPart(<Report />));
  await s.act(() => {});
  return s;
};

it("explains what to do when there is no reading activity", async () => {
  await removeTask("focus");
  const page = await show();
  expect(page.page.textContent).toContain("Read a section");
  expect(page.page.textContent).toContain("Save an action from the Plan tab");
  expect(page.button("New experiment")).toBeNull();
});

it("previews a 30-day experiment and logs a day without changing the action", async () => {
  const page = await show();
  expect(document.querySelectorAll(".lr-stats dt")).toHaveLength(4);
  expect(document.querySelector(".lr-form")).toBeNull();
  await page.press("New experiment");
  await page.press("30 days");
  await page.press("Lower is better");
  await page.act(() => {
    typeInto(document.querySelector(".lr-form input[placeholder]"), "Interruptions per day");
    typeInto(document.querySelector(".lr-form input[type=number]"), "5");
  });
  expect(await itemExperiments(docId)).toEqual([]);
  await page.press("Start experiment");
  await page.press("Tried today");
  expect(await itemExperiments(docId)).toMatchObject([{ days: 30, direction: "lower", before: 5, log: [expect.any(String)] }]);
  expect(await db().tasks.get("focus")).toMatchObject({ done: false, repeat: "" });
  await page.press("Tried today");
  expect(await itemExperiments(docId)).toMatchObject([{ log: [] }]);
  await page.press("Remove experiment");
  expect(await itemExperiments(docId)).toHaveLength(1);
  await page.press("Erase experiment");
  expect(await itemExperiments(docId)).toEqual([]);
});

it("prompts for a measurement when due and shows an observed change after explicit save", async () => {
  await startExperiment({ docId, taskId: "focus", days: 7, measure: "Interruptions", before: 5, direction: "lower" }, daysLater(Date.now(), -7));
  const page = await show();
  expect(page.page.textContent).toContain("Time to measure again");
  await page.act(() => typeInto(document.querySelector(".lr-trial input[type=number]"), "0"));
  await page.press("Keep");
  expect(await dueExperiments()).toHaveLength(1);
  await page.press("Save result");
  expect(await dueExperiments()).toEqual([]);
  expect(page.page.textContent).toContain("5 → 0 (-5)");
  expect(page.page.textContent).toContain("Moved toward your goal");
});

it("records and clears the reader’s assessment without syncing it or modifying their goal", async () => {
  const { readGoalOutcome } = await import("../../lib/goalOutcome");
  const goal = "Finish one draft";
  await db().docs.update(docId, { goal });
  const writes = await db().outbox.count();
  const page = s = patient(await showPart(<Report />, { doc: { goal } }));
  await page.act(() => {});
  await page.press("Partly");
  expect(await readGoalOutcome(docId, goal)).toMatchObject({ status: "partly" });
  expect(page.page.textContent).toContain("Saved on this device");
  expect(document.querySelector(".lr-return a")?.getAttribute("href")).toBe("#/insights");
  await page.press("Clear answer");
  expect(await readGoalOutcome(docId, goal)).toBeUndefined();
  expect((await db().docs.get(docId))?.goal).toBe(goal);
  expect(await db().outbox.count()).toBe(writes);
});
