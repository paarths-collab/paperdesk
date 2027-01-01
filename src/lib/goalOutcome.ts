// A reader's own judgement. Only the latest answer is kept, in this library on this device.
// Compare the goal using the same change detection as sync so no extra copy of its words survives.
import { savedGoal } from "./readingGoal";
import { db } from "./db";
import { hashes } from "./joinRows";
import type { Doc } from "./types";

export interface GoalOutcome {
  docId: string;
  goalHash: string;
  status: "yes" | "partly" | "not-yet";
  at: number;
}

const prefix = "learning:goal:";
export const goalOutcomeKey = (id: string) => prefix + id;
const goalHash = (goal: string) => hashes("docs", { goal: goal.trim() }).goal;

function current(row: { key: string; value: unknown } | undefined, goal: string): GoalOutcome | undefined {
  const o = row?.value as GoalOutcome | undefined;
  if (o && typeof o.docId === "string" && row?.key === goalOutcomeKey(o.docId) && Number.isFinite(o.at) &&
    ["yes", "partly", "not-yet"].includes(o.status) && goal.trim() && o.goalHash === goalHash(goal)) return o;
}

export async function readGoalOutcome(docId: string, goal: string): Promise<GoalOutcome | undefined> {
  return current(await db().meta.get(goalOutcomeKey(docId)), goal);
}

export async function libraryGoalOutcomes(docs: Pick<Doc, "id" | "goal" | "deleted">[]): Promise<GoalOutcome[]> {
  const items = new Map(docs.filter((d) => !d.deleted).map((d) => [goalOutcomeKey(d.id), d]));
  const rows = await db().meta.where("key").startsWith(prefix).toArray();
  return rows.map((row) => {
    const doc = items.get(row.key);
    return doc && current(row, savedGoal(doc));
  }).filter((o): o is GoalOutcome => !!o);
}

export async function saveGoalOutcome(docId: string, goal: string, status: GoalOutcome["status"] | null) {
  const d = db(), key = goalOutcomeKey(docId);
  await d.transaction("rw", [d.docs, d.meta], async () => {
    const doc = await d.docs.get(docId);
    if (!doc || doc.deleted || !goal.trim() || savedGoal(doc).trim() !== goal.trim())
      throw new Error("Save this goal in Focus before recording your answer.");
    if (status === null) await d.meta.delete(key);
    else await d.meta.put({ key, value: { docId, status, at: Date.now(), goalHash: goalHash(goal) } satisfies GoalOutcome });
  });
}
