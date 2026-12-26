// Answers worth keeping. What the AI worked out about an item (a chapter's summary, a quiz, a drawing) is kept with the
// item and synced, so opening it again costs nothing, works offline, and shows the same thing on every device.
import { AiError, askAi, askData, type AiRequest, type AiTask } from "./ai";
import { CHECKING, KEPT_AWAY } from "./aiContext";
import { aiHold } from "./aiHold";
import { db } from "./db";
import { DATA_TASKS, type DataOf, type DataTask } from "./aiTasks";
import { readShape } from "./shape";
import { getKept, keep } from "./study";

/** A short name for a piece of text, so an answer about it isn't used for another one. */
export function textKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length.toString(36)}${(h >>> 0).toString(36)}`;
}

export interface Known<T> { data: T; by: string; /** It was kept from an earlier time. */ kept: boolean; /** It stopped at its length limit, so it wasn’t kept. */ cut?: true }
/** Where an answer is kept: for which item, what kind, and which part of it (start with the part's offset, end with textKey of what was sent). */
export interface Spot { docId: string; kind: string; key: string }

/** The kept answer, or undefined. */
export async function known<T>({ docId, kind, key }: Spot, read: (v: unknown) => T | undefined): Promise<Known<T> | undefined> {
  const row = await getKept(docId, kind, key), data = row && read(row.data);
  return data === undefined ? undefined : { data, by: row!.by, kept: true };
}
/** May this item's words go to the AI? The screens ask as well; checked here again, so that it always holds. */
const held = async (docId: string) => { try { const row = docId && await db().docs.get(docId); return row ? await aiHold(row) : ""; } catch { return ""; } };
async function once<T>(spot: Spot, read: (v: unknown) => T | undefined, make: () => Promise<{ data: T; by: string; cut?: true }>, fresh?: boolean): Promise<Known<T>> {
  const old = fresh ? undefined : await known(spot, read);
  if (old) return old;
  const hold = await held(spot.docId);
  if (hold) throw new AiError("away", hold === "away" ? KEPT_AWAY : CHECKING);
  const made = await make();
  // Half an answer isn't kept, or it would be shown for good. One that can't be kept (no room left) is still an answer.
  if (!made.cut) await keep(spot.docId, spot.kind, spot.key, made.data, made.by).catch(() => {});
  return { ...made, kept: false };
}

export const readData = <K extends DataTask>(task: K) => (v: unknown) => readShape(DATA_TASKS[task], v) as DataOf<K> | undefined;
/** Data from the AI (a quiz, a drawing…), asked for once. `fresh` asks again and replaces what was kept. */
export const askOnce = <K extends DataTask>(task: K, spot: Omit<Spot, "kind"> & { kind?: string }, req: Omit<AiRequest, "task">, fresh?: boolean): Promise<Known<DataOf<K>>> =>
  once({ kind: task, ...spot }, readData(task), () => askData(task, req), fresh);

export const readText = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
/** A written answer (an explanation, a recap), asked for once. `onText` follows a new one as it is written. */
export const writeOnce = (task: AiTask, spot: Omit<Spot, "kind"> & { kind?: string }, req: Omit<AiRequest, "task">, onText?: (soFar: string) => void, fresh?: boolean): Promise<Known<string>> =>
  once({ kind: task, ...spot }, readText, async () => { const r = await askAi({ ...req, task }, onText); return { data: r.text, by: r.modelName, ...(r.incomplete ? { cut: true as const } : {}) }; }, fresh);
