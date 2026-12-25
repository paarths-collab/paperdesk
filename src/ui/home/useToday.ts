// What Home's "today" block needs, kept up to date while Home is open.
import { useEffect, useState } from "react";
import { daysLater } from "../../lib/recall";
import type { Card, Session, Settings, Task } from "../../lib/types";
import { DEFAULT_SETTINGS, getSettings, listSessions, rowsBesideLibrary, useLive } from "../deps";

export interface TodayData {
  /** The time, to the minute. */
  now: number;
  settings: Settings;
  sessions: Session[];
  tasks: Task[];
  cards: Card[];
}

const thisMinute = () => Math.floor(Date.now() / 60_000) * 60_000;
/** The time to the minute, while the page is in view: a reminder comes at its time, and a new day begins at 4. */
function useNow(): number {
  const [now, setNow] = useState(thisMinute);
  useEffect(() => {
    const look = () => { if (document.visibilityState !== "hidden") setNow(thisMinute()); };
    const timer = setInterval(look, 10_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, []);
  return now;
}

/** Null until everything is there, so that nothing on Home moves once it shows. */
export function useToday(): TodayData | null {
  const now = useNow();
  const settings = useLive<Settings | null>(() => getSettings().catch(() => DEFAULT_SETTINGS), [], null);
  // Two months say enough about a pace and a habit, and cost the same after years of reading.
  const sessions = useLive<Session[] | null>(() => listSessions(daysLater(Date.now(), -60)).catch(() => []), [], null);
  const tasks = useLive<Task[] | null>(() => rowsBesideLibrary("tasks").catch(() => []), [], null);
  const cards = useLive<Card[] | null>(() => rowsBesideLibrary("cards").catch(() => []), [], null);
  return settings && sessions && tasks && cards ? { now, settings, sessions, tasks, cards } : null;
}
