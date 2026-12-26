// Reminders while Paperdesk is open: whose time has come, and what was answered on this device. It can't ring when
// the app is closed, and says so where the time is chosen; for that there is the calendar (lib/calendar.ts).
import { useEffect, useMemo, useState } from "react";
import { dayKey } from "../../lib/recall";
import { listTasks, updateTask } from "../../lib/study";
import { isReminded, isTicked, tick, timeToday } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { prefs } from "../prefs";

const SAID = "actions:reminded", NOTIFY = "actions:notify", CHANGED = "paperdesk:reminders";
export const LATER_MS = 3_600_000;

/** What was answered about one reminder: not again that day, not before a time, and whether a notification went out. */
export interface Said { day?: string; until?: number; noted?: string }
export type SaidAll = Record<string, Said>;

export function readSaid(): SaidAll {
  try { const x = JSON.parse(prefs.get(SAID) || "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; }
}
export function remember(id: string, said: Said, now = Date.now()) {
  const all = readSaid(), today = dayKey(now);
  // Only what still says something is kept, so this never grows.
  for (const [k, v] of Object.entries(all)) if (v.day !== today && v.noted !== today && !(v.until! > now)) delete all[k];
  all[id] = { ...all[id], ...said };
  prefs.set(SAID, JSON.stringify(all));
  window.dispatchEvent(new Event(CHANGED));
}

/** The reminders to show now, the earliest time first. One saved after its time had passed waits for the next day. */
export function dueReminders(tasks: readonly Task[], said: SaidAll, now: number): Task[] {
  return tasks
    .filter((t) => isReminded(t, now) && !isTicked(t, now) && !t.done && said[t.id]?.day !== dayKey(now) && !((said[t.id]?.until ?? 0) > now) && timeToday(t.remind, now) >= t.created - 60_000)
    .sort((a, b) => timeToday(a.remind, now) - timeToday(b.remind, now));
}
/** Saved with a time that has passed today: nothing to remind of until tomorrow. */
export function skipPassed(t: Pick<Task, "id" | "remind">, now = Date.now()) {
  if (t.remind && timeToday(t.remind, now) <= now) remember(t.id, { day: dayKey(now), until: 0 }, now);
  else if (readSaid()[t.id]) remember(t.id, { day: "", until: 0 }, now);
}

// ── System notifications, only for who switched them on ──
export const canNotify = () => typeof Notification === "function";
export const notifyOn = () => canNotify() && Notification.permission === "granted" && prefs.get(NOTIFY) === "1";
/** Switches them on (asking the browser first) or off. Says whether they are on now. */
export async function setNotify(on: boolean): Promise<boolean> {
  const allowed = on && canNotify() && (Notification.permission === "granted" || (await Notification.requestPermission()) === "granted");
  prefs.set(NOTIFY, allowed ? "1" : "0");
  return allowed;
}
async function notify(t: Task) {
  const options = { body: t.text, tag: `paperdesk-action-${t.id}`, icon: "/icons/margin-note.svg" };
  // Phones only allow them through the service worker.
  const worker = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (worker) await worker.showNotification("Paperdesk reminder", options);
  else new Notification("Paperdesk reminder", options);
}

export interface Due { task: Task; done(): void; later(): void; dismiss(): void }

/** The reminder that is waiting for an answer, or null. */
export function useDueReminder(): Due | null {
  const tasks = useLive(() => listTasks().catch(() => [] as Task[]), [], [] as Task[]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const look = () => setNow(Date.now());
    // Also while the page is out of sight: that is when a notification helps.
    const timer = setInterval(look, 20_000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener(CHANGED, look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); window.removeEventListener(CHANGED, look); };
  }, []);
  const task = useMemo(() => dueReminders(tasks, readSaid(), Math.max(now, Date.now()))[0], [tasks, now]);
  useEffect(() => {
    if (!task || !notifyOn() || readSaid()[task.id]?.noted === dayKey(Date.now())) return;
    remember(task.id, { noted: dayKey(Date.now()) });
    void notify(task).catch(() => {});
  }, [task]);
  return useMemo(() => task ? {
    task,
    done: () => { const at = Date.now(); void updateTask(task.id, tick(task, true, at)).then(() => remember(task.id, { day: dayKey(at) })).catch(() => {}); },
    later: () => remember(task.id, { until: Date.now() + LATER_MS }),
    dismiss: () => remember(task.id, { day: dayKey(Date.now()) }),
  } : null, [task]);
}
