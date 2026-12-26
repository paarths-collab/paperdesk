// Everything the Insights screens are worked out from, read once per visit.
import { useEffect, useState } from "react";
import { db } from "../../lib/db";
import type { Doc, Session, Settings } from "../../lib/types";
import { allCards, allHighlights, allTasks, DEFAULT_SETTINGS, docPlaces, getSettings, listCards, listDocs, listNotes, listSessions } from "../deps";
import type { Everything } from "./logic";

export interface Data extends Everything { docs: Doc[]; settings: Settings; now: number }

async function load(): Promise<Data> {
  const [sessions, cards, past, tasks, marked, notes, docs, places, settings] = await Promise.all([
    listSessions(), listCards(), allCards(), allTasks(), allHighlights(), listNotes(), listDocs(), docPlaces(), getSettings().catch(() => DEFAULT_SETTINGS),
  ]);
  // What is in Trash takes its highlights out of the counts and lists. What was done and answered stays done.
  const gone = new Set(places.filter((d) => d.deleted).map((d) => d.id)), highlights = marked.filter((h) => !gone.has(h.docId));
  // No screen here shows an item's words, and what is kept between visits mustn't hold a whole library's.
  const bare = docs.map((d): Doc => ({ ...d, html: "", text: "", leadImage: "" }));
  return { sessions: sessions as Session[], cards, past, tasks, highlights, notes, docs: bare, settings, now: Date.now() };
}
/** What was read the last time, to be shown at once while it is read again: a large library takes a second. */
let last: { of: unknown; data: Data } | null = null;

/** Null while looking, an Error when it couldn't be read. */
export function useData(again = 0): Data | Error | null {
  const [data, setData] = useState<Data | Error | null>(() => (last && last.of === db() ? last.data : null));
  useEffect(() => {
    let live = true;
    const of = db();
    load().then((d) => { last = { of, data: d }; if (live) setData(d); }, () => { if (live) setData(new Error("unreadable")); });
    return () => { live = false; };
  }, [again]);
  return data;
}
