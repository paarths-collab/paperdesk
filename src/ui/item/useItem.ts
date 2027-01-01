// Everything about one item that its page shows beside the item itself. Loaded once for the page, followed live.
import { useMemo } from "react";
import { digestsOf, DIGEST, type Digest } from "../../lib/digest";
import type { Card, Kept, Session, Task } from "../../lib/types";
import { getSettings, listCards, listKept, listSessions, listTasks, useLive } from "../deps";

const NONE = { kept: [] as Kept[], cards: [] as Card[], tasks: [] as Task[], sessions: [] as Session[] };

export function useItem(docId: string) {
  const kept = useLive(() => listKept(docId, DIGEST).catch(() => NONE.kept), [docId], NONE.kept);
  const cards = useLive(() => listCards(docId).catch(() => NONE.cards), [docId], NONE.cards);
  const tasks = useLive(() => listTasks(docId).catch(() => NONE.tasks), [docId], NONE.tasks);
  const all = useLive(() => listSessions().catch(() => NONE.sessions), [], NONE.sessions);
  const meanings = useLive(() => getSettings().then((s) => s.meanings, () => undefined), [], undefined);
  const digests: Digest[] = useMemo(() => digestsOf(kept), [kept]);
  const sessions = useMemo(() => all.filter((s) => s.docId === docId), [all, docId]);
  return { digests, cards, tasks, sessions, all, meanings };
}
export type Item = ReturnType<typeof useItem>;
