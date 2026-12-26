// Where in its item an action came from, when there is no highlight to say so (one the reader offered from the text).
// Kept with the item as its own small row, so it syncs like the rest.
import { getKept, keep } from "../../lib/study";
import type { Task } from "../../lib/types";

export interface At { offset: number; snippet: string }
export const PLACE = "action-at";

export const keepPlace = (docId: string, taskId: string, at: At) => keep(docId, PLACE, taskId, { offset: at.offset, snippet: at.snippet.replace(/\s+/g, " ").trim().slice(0, 120) });

export function readPlace(v: unknown): At | undefined {
  const x = v as Partial<At> | null;
  return x && typeof x.offset === "number" && typeof x.snippet === "string" ? { offset: x.offset, snippet: x.snippet } : undefined;
}

/** The places of those actions that have one, by action id. */
export async function placesOf(tasks: readonly Task[]): Promise<Map<string, At>> {
  const rows = await Promise.all(tasks.filter((t) => t.docId && !t.highlightId).map(async (t) => [t.id, readPlace((await getKept(t.docId, PLACE, t.id))?.data)] as const));
  return new Map(rows.filter((r): r is readonly [string, At] => !!r[1]));
}
