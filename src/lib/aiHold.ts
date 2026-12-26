// Why an item's words stay on this device just now. The person keeps it away from AI, or (with sync on) its row
// comes from the former version, which didn't keep that choice, and the other devices haven't been heard yet.
import { syncChoice } from "./autoSync";
import { db, type ReaderDB } from "./db";
import { readAll } from "./syncEngine";
import type { Doc } from "./types";
import { useLive } from "./useLive";

export type Hold = "" | "away" | "checking";
type Item = Pick<Doc, "id" | "noAi">;

/** Libraries known to have been read in full, so that a sheet opened later needn't wait to find out. */
const heard = new WeakSet<ReaderDB>();
/** With sync on: the whole library hasn't been read from the server yet. */
export async function stillChecking(): Promise<boolean> {
  if (!syncChoice()) return false;
  const d = db();
  if (!await readAll(d)) return true;
  heard.add(d);
  return false;
}

/** For an item as a screen has it. With sync on the stored row is asked too: it may have heard of a lock since. */
export async function aiHold({ id, noAi }: Item): Promise<Hold> {
  if (noAi) return "away";
  if (!syncChoice()) return "";
  try {
    // In this order: once everything is read, the row read after it is up to date.
    const checking = await stillChecking(), row = id ? await db().docs.get(id) : undefined;
    if (row?.noAi) return "away";
    return checking && noAi === undefined && row?.noAi === undefined ? "checking" : "";
  } catch {
    return noAi === undefined ? "checking" : ""; // nothing could be asked
  }
}

export function useAiHold({ id, noAi }: Item): Hold {
  const first: Hold = noAi ? "away" : noAi === undefined && syncChoice() && !heard.has(db()) ? "checking" : "";
  const hold = useLive(() => aiHold({ id, noAi }), [id, noAi], first);
  return noAi ? "away" : hold;
}

/** For lists of items: with sync on, whether the ones that say nothing of the lock must wait. */
export const useChecking = (): boolean => useLive(() => stillChecking().catch(() => true), [], !!syncChoice() && !heard.has(db()));
