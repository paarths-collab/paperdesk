// Taking actions elsewhere: a list with boxes to tick (Markdown), and a file Todoist can import. The columns are
// those of Todoist's own template; every row is written with all of them, and empty priority would mean "urgent",
// so it says 4, the ordinary one.
import { dayKey } from "../../lib/recall";
import { byDate, dayOf, isTicked, startDay } from "../../lib/tasks";
import type { Task } from "../../lib/types";

/** Where each action is from: the item's name, or "" for one the person wrote. */
export type Source = (t: Task) => string;

const EVERY = { daily: "every day", weekdays: "on weekdays", weekly: "every week" } as const;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const date = (at: number) => dayKey(dayOf(at));

function line(t: Task, from: string, now: number): string {
  const how = [t.repeat && `${EVERY[t.repeat]}${t.paused ? ", paused" : ""}`, !t.repeat && t.due ? `due ${date(t.due)}` : "", t.remind && `at ${t.remind}`].filter(Boolean).join(" ");
  const about = [how, from && `from “${oneLine(from)}”`].filter(Boolean).join("; ");
  return `- [${t.done || isTicked(t, now) ? "x" : " "}] ${oneLine(t.text)}${about ? ` (${about})` : ""}`;
}

/** Open ones first, then habits, then what is done. */
export function asList(tasks: readonly Task[], from: Source, now: number): string {
  const part = (title: string, list: Task[]) => (list.length ? `## ${title}\n\n${list.map((t) => line(t, from(t), now)).join("\n")}\n` : "");
  const open = tasks.filter((t) => !t.repeat && !t.done).sort(byDate), habits = tasks.filter((t) => t.repeat && !t.done).sort((a, b) => a.created - b.created);
  const done = tasks.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
  return [part("To do", open), part("Habits", habits), part("Done", done)].filter(Boolean).join("\n");
}

const COLUMNS = ["TYPE", "CONTENT", "DESCRIPTION", "PRIORITY", "INDENT", "AUTHOR", "RESPONSIBLE", "DATE", "DATE_LANG", "TIMEZONE", "DURATION", "DURATION_UNIT", "DEADLINE", "DEADLINE_LANG"];
/** One import takes this many tasks at most. */
export const TODOIST_MOST = 300;
const WEEKDAY = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function when(t: Task): string {
  const at = t.remind ? ` at ${t.remind}` : "";
  if (t.repeat === "daily") return `every day${at}`;
  if (t.repeat === "weekdays") return `every weekday${at}`;
  if (t.repeat === "weekly") return `every ${WEEKDAY[new Date(startDay(t)).getDay()]}${at}`;
  return t.due ? `${date(t.due)}${t.remind ? ` ${t.remind}` : ""}` : "";
}
const cell = (v: string) => (/[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** A spreadsheet would take these for a formula, and Todoist has no use for them at the start of a name. */
const safe = (s: string) => oneLine(s).replace(/^[=+@\-\s]+/, "");

/** What is still to do, as Todoist's CSV. `left` says how many didn't fit. */
export function todoistCsv(tasks: readonly Task[], from: Source, zone: string): { csv: string; rows: number; left: number } {
  const open = tasks.filter((t) => !t.done && !t.paused && safe(t.text)).sort((a, b) => Number(!!a.repeat) - Number(!!b.repeat) || byDate(a, b));
  const rows = open.slice(0, TODOIST_MOST).map((t) => {
    const source = from(t), date = when(t);
    return ["task", safe(t.text), source ? `From “${oneLine(source)}”` : "", "4", "1", "", "", date, date ? "en" : "", date && t.remind ? zone : "", "", "", "", ""];
  });
  return { csv: [COLUMNS, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", rows: rows.length, left: open.length - rows.length };
}
