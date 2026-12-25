// Two devices changed the same small row (a place, a flashcard, a habit) before they could sync. Asking
// about it, or filing it under Recovery, would be more bother than it is worth: the later change counts,
// and what both sides collected (answers, ticks) is kept. Items, notes and highlights never come here.
import { BASE_COLLECTIONS, type Collection } from "./syncProtocol";
import { HISTORY_MAX, LOG_MAX } from "./studyRows";
import type { Card, Position, Task } from "./types";

/** Tables whose rows are joined quietly instead of being kept twice. */
export const quiet = (table: Collection): boolean => table === "positions" || !(BASE_COLLECTIONS as readonly Collection[]).includes(table);

/** `mine` and `theirs` as one row: the one changed later (theirs when they tie), with both sides' history. */
export function joinRows<T extends { updatedAt: number }>(table: Collection, mine: T, theirs: T): T {
  const later = mine.updatedAt > theirs.updatedAt ? mine : theirs;
  if (table === "positions") {
    const a = mine as unknown as Position, b = theirs as unknown as Position, openedAt = Math.max(a.openedAt ?? 0, b.openedAt ?? 0);
    return openedAt && openedAt !== (later as unknown as Position).openedAt ? withKeyOrder(later, { openedAt }) : later;
  }
  if (table === "cards") {
    const seen = new Map([...(mine as unknown as Card).history, ...(theirs as unknown as Card).history].map((h) => [h.at, h]));
    return { ...later, history: [...seen.values()].sort((a, b) => a.at - b.at).slice(-HISTORY_MAX) };
  }
  if (table === "tasks") {
    const log = new Set([...(mine as unknown as Task).log, ...(theirs as unknown as Task).log]);
    return { ...later, log: [...log].sort((a, b) => a - b).slice(-LOG_MAX) };
  }
  return later;
}
/** Places are compared as JSON to see whether anything of ours is left to send, so a field keeps its spot. */
function withKeyOrder<T>(row: T, extra: { openedAt: number }): T {
  const { docId, offset, snippet, progress, by, updatedAt } = row as unknown as Position;
  return { docId, offset, snippet, ...(progress === undefined ? {} : { progress }), ...extra, ...(by === undefined ? {} : { by }), updatedAt } as T;
}
