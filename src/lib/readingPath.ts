// An explicitly saved course is just an ordered list of IDs in this library.
// Goals, queries, profile text, excerpts, scores and progress are never copied.
import { db } from "./db";
import { finishedReading, usable } from "./readingPlan";
import type { Doc } from "./types";
import { useLive } from "./useLive";

const STORAGE = "reading:path";
export const PATH_LIMIT = 6;
const idsOf = (raw: unknown): string[] => Array.isArray(raw)
  ? [...new Set(raw.filter((id): id is string => typeof id === "string" && !!id))].slice(0, PATH_LIMIT) : [];

export async function readPathIds(): Promise<string[]> {
  return idsOf((await db().meta.get(STORAGE))?.value);
}

export async function saveReadingPath(ids: readonly string[]): Promise<void> {
  const d = db(), value = idsOf(ids);
  if (!value.length) { await d.meta.delete(STORAGE); return; }
  await d.transaction("rw", d.meta, d.docs, async () => {
    const docs = await d.docs.bulkGet(value);
    if (docs.some((doc) => !doc || !usable(doc))) throw new Error("An item is no longer available. Refresh your path.");
    await d.meta.put({ key: STORAGE, value });
  });
}

export function useSavedPath() {
  return useLive(() => readPathIds().catch(() => []), [], [] as string[]);
}

/** Re-check against live items every time, including when one has become private. */
export function pathItems(ids: readonly string[], docs: readonly Doc[]): Doc[] {
  if (!ids.length) return [];
  const lookup = new Map(docs.map((d) => [d.id, d]));
  return ids.flatMap((id) => {
    const d = lookup.get(id);
    return d && usable(d) ? [d] : [];
  });
}

export function usePathFocus(docs: readonly Doc[]): string {
  const ids = useSavedPath();
  return pathItems(ids, docs).find((doc) => !finishedReading(doc))?.id ?? "";
}
