// Today's minutes against the daily goal: a line of words with a thin bar under it, and one quiet line when the goal
// is reached. A goal of 0 means none, and then nobody hears about it.
import { useEffect, useRef } from "react";
import { minutesToday, msToday } from "../../lib/habit";
import { dayKey, dayStart } from "../../lib/recall";
import { listSessions } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import { useReader } from "../reader";
import type { Sitting } from "./makeSitting";
import { many } from "./words";

const SAID = "reader:goal-day";
let saidHere = "";
const said = (day: string) => { try { return saidHere === day || localStorage.getItem(SAID) === day; } catch { return saidHere === day; } };
const markSaid = (day: string) => { saidHere = day; try { localStorage.setItem(SAID, day); } catch { /* private mode: remembered while the app is open */ } };

/** Today's sittings; null while they are being looked up. Not being able to is no reason to stop anyone reading. */
const useToday = () => useLive(() => listSessions(dayStart(Date.now())).catch(() => []), [], null);

/** The words for the bar. Reading nothing yet is no failing, so it doesn't say "0 of 15". */
export function todaySaid(minutes: number, goal: number): string {
  if (!goal) return minutes ? `${many(minutes, "minute")} today` : "";
  if (!minutes) return `Your goal for today is ${many(goal, "minute")}.`;
  if (minutes < goal) return `${minutes} of your ${many(goal, "minute")} today`;
  return `That’s your ${many(goal, "minute")} for today.${minutes > goal ? ` ${minutes} in all.` : ""}`;
}
export function Today() {
  const goal = useReader().settings.goal.minutes, sessions = useToday();
  if (!sessions) return null;
  const minutes = minutesToday(sessions, Date.now()), words = todaySaid(minutes, goal);
  if (!words) return null;
  return (
    <div className="sn-today">
      <span>{words}</span>
      {goal > 0 && <span className="sn-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (minutes / goal) * 100)}%` }} /></span>}
    </div>
  );
}

/** Says "That’s your 15 minutes for today." once a day, when it happens. It waits for the end of a short session. */
export function GoalReached({ sitting }: { sitting: Sitting }) {
  const { settings, offer } = useReader(), goal = settings.goal.minutes, sessions = useToday(), now = Date.now(), day = dayKey(now);
  const ms = sessions ? msToday(sessions, now) : null, run = sitting.stay.run, busy = !!run && run.phase !== "over", summing = !!sitting.ending;
  /** How much of this day was already read when the item was opened. */
  const before = useRef<{ day: string; ms: number } | null>(null);
  useEffect(() => {
    if (ms === null) return;
    if (before.current?.day !== day) before.current = { day, ms: before.current ? 0 : ms };
    if (!goal || ms < goal * 60_000 || busy || said(day)) return;
    markSaid(day);
    // Reached before, or the end card has just said it.
    if (summing || before.current.ms >= goal * 60_000) return;
    offer({ id: "goal", icon: "check", text: `That’s your ${many(goal, "minute")} for today.`, actions: [], seconds: 10, priority: -1 });
  }, [ms, goal, day, busy, summing, offer]);
  return null;
}
