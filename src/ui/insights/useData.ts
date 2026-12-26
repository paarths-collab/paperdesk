// Everything the Insights screens are worked out from, read once per visit.
import { useEffect, useState } from "react";
import type { Doc, Session, Settings } from "../../lib/types";
import { allHighlights, DEFAULT_SETTINGS, getSettings, listCards, listDocs, listNotes, listSessions, listTasks } from "../deps";
import type { Everything } from "./logic";

export interface Data extends Everything { docs: Doc[]; settings: Settings; now: number }

async function load(): Promise<Data> {
  const [sessions, cards, tasks, highlights, notes, docs, settings] = await Promise.all([
    listSessions(), listCards(), listTasks(), allHighlights(), listNotes(), listDocs(), getSettings().catch(() => DEFAULT_SETTINGS),
  ]);
  return { sessions: sessions as Session[], cards, tasks, highlights, notes, docs, settings, now: Date.now() };
}

/** Null while looking, an Error when it couldn't be read. */
export function useData(again = 0): Data | Error | null {
  const [data, setData] = useState<Data | Error | null>(null);
  useEffect(() => {
    let live = true;
    load().then((d) => { if (live) setData(d); }, () => { if (live) setData(new Error("unreadable")); });
    return () => { live = false; };
  }, [again]);
  return data;
}
