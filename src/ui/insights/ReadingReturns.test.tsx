// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { saveGoalOutcome } from "../../lib/goalOutcome";
import { daysLater } from "../../lib/recall";
import { normalizeSession, normalizeTask } from "../../lib/studyRows";
import { cleanup, click, flush, makeDoc, render } from "../test-utils";
import { ReadingReturns } from "./ReadingReturns";

afterEach(cleanup);

it("compares periods, ties an assessed goal to the current item and lets readers open the relevant report", async () => {
  setCurrentUser(crypto.randomUUID());
  const doc = makeDoc({ goal: "Focus" }), docId = doc.id;
  await db().docs.put(doc);
  await saveGoalOutcome(docId, "Focus", "yes");
  const now = Date.now(), start = daysLater(now, -10);
  const data = {
    docs: [doc], now, cards: [],
    sessions: [normalizeSession({ docId, start, ms: 600_000 }), normalizeSession({ docId, start: now, ms: 300_000 })],
    tasks: [normalizeTask({ docId, id: "a", doneAt: now, done: true })],
  };
  const el = await render(<ReadingReturns data={data} />);
  await vi.waitFor(async () => { await flush(); expect(el.textContent).toContain("15 min per action tried"); });
  expect(el.textContent).toContain("Goal met");
  expect(el.querySelector(".roi-items a")?.getAttribute("href")).toBe("#/read/d1?do=report");
  await click(el.querySelector(".roi-period button"));
  expect(el.textContent).toContain("5 min per action tried");
  expect(el.textContent).toContain("1 more action tried than in the previous 7 days");
  expect(el.querySelector("tbody")?.textContent).toContain("10 min");
  await click(el.querySelector(".roi-period button:last-child"));
  expect(el.textContent).not.toContain("previous 7 days");
});
