// The last ten questions with their answers, kept with the library so that none is asked (or paid for) twice.
import { textKey } from "../../lib/once";
import { keep, listKept, removeKept } from "../deps";
import type { Asked } from "./run";

const KIND = "library-ask", MOST = 10;
export interface Past { id: string; key: string; at: number; asked: Asked }

export async function pastQuestions(): Promise<Past[]> {
  const rows = await listKept("", KIND);
  return rows.map((r) => ({ id: r.id, key: r.key, ...(r.data as { at: number; asked: Asked }) }))
    .filter((p) => !!p.asked?.finding).sort((a, b) => b.at - a.at);
}

export async function remember(asked: Asked, at = Date.now()): Promise<void> {
  if (!asked.finding.passages.length) return;
  const key = textKey(asked.compare ? asked.compare.ids.join() : asked.q.trim().toLowerCase());
  // A list of passages doesn't take the place of an answer that was written before.
  if (!asked.answer && (await pastQuestions()).some((p) => p.key === key && p.asked.answer)) return;
  await keep("", KIND, key, { at, asked }, asked.by);
  for (const old of (await pastQuestions()).slice(MOST)) await removeKept(old.id);
}

export const forget = (past: Past) => removeKept(past.id);
export const putBack = (past: Past) => keep("", KIND, past.key, { at: past.at, asked: past.asked }, past.asked.by);
