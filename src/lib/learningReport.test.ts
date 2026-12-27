import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { learningEvidence, learningReport } from "./learningReport";
import { keep } from "./study";
import { normalizeCard, normalizeSession, normalizeTask } from "./studyRows";

it("counts reading and listening, standalone checks and review attempts separately for this item", async () => {
  setCurrentUser(crypto.randomUUID());
  const docId = "book";
  await db().sessions.bulkPut([
    { id: "a", kind: "read", ms: 60_000, asked: 2, right: 1, understood: 3 },
    { id: "b", kind: "listen", ms: 20_000 },
    { id: "c", kind: "recall", start: 90_000_000, from: 2, to: 74, asked: 3, right: 3 },
    { id: "cards", kind: "recall", asked: 4, right: 2, ms: 15_000 },
    { id: "gone", kind: "read", ms: 1000, deleted: true },
    { id: "other", docId: "other", kind: "read", ms: 2000 },
  ].map((s) => normalizeSession({ docId, ...s })));
  await db().cards.bulkPut([
    normalizeCard({ id: "gap", docId, reviews: 4, right: 2, history: [{ at: 1, grade: "again" }] }),
    normalizeCard({ id: "gone", docId, reviews: 10, deleted: true }),
  ]);
  await db().tasks.bulkPut([
    normalizeTask({ id: "tried", docId, repeat: "daily", log: [9] }),
    normalizeTask({ id: "ended", docId, repeat: "daily", done: true }),
    normalizeTask({ id: "done", docId, done: true }),
  ]);
  await keep(docId, "recall-note", "0-10:1", { section: "Chapter 1", text: "Attention takes effort." });
  const report = learningReport(await learningEvidence(docId));
  expect(report.explanations).toEqual([{ section: "Chapter 1", text: "Attention takes effort." }]);
  expect(report).toMatchObject({ ms: 80_000, listen: 20_000, asked: 5, right: 4, latest: 3, remembered: 2, reviews: 4, due: 1, missed: [{ id: "gap" }] });
  expect(report.applied.map((t) => t.id).sort()).toEqual(["done", "tried"]);
  expect(report.next).toContain("missed cards");
  expect(learningReport(await learningEvidence("empty"))).toMatchObject({ ms: 0, asked: 0, reviews: 0, applied: [], results: [] });
});
