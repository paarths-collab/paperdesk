// Todoist's CSV (at most 300 tasks a file; more go into more files), and the link that opens its "add" form.
import { csv, titleOf, type Bundle, type Out } from "./base";
import type { Task } from "../types";

export const TODOIST_MOST = 300;
const HEADER = ["TYPE", "CONTENT", "DESCRIPTION", "PRIORITY", "INDENT", "AUTHOR", "RESPONSIBLE", "DATE", "DATE_LANG", "TIMEZONE", "DURATION", "DURATION_UNIT", "DEADLINE", "DEADLINE_LANG"];
const DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const day = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** When it is, in Todoist's words ("" = no date). */
export function todoistDate(t: Task): string {
  const at = t.remind ? ` at ${t.remind}` : "";
  if (t.repeat === "daily") return `every day${at}`;
  if (t.repeat === "weekdays") return `every weekday${at}`;
  if (t.repeat === "weekly") return `every ${DAY[new Date(t.due || t.created).getDay()]}${at}`;
  return t.due ? day(t.due) + at : "";
}

const row = (cells: Partial<Record<string, string | number>>) => HEADER.map((h) => cells[h] ?? "");

export function todoistFiles(b: Bundle, zone: string): Out[] {
  // An empty priority would be the highest one there, so every task says the lowest.
  const rows = b.groups.flatMap((g) => g.actions.filter((t) => !t.done).map((t) => row({
    TYPE: "task", CONTENT: t.text.replace(/\s+/g, " ").trim(), DESCRIPTION: g.source ? `From “${titleOf(g.source)}”` : "",
    PRIORITY: 4, INDENT: 1, DATE: todoistDate(t), DATE_LANG: todoistDate(t) ? "en" : "", TIMEZONE: t.remind ? zone : "",
  })));
  const files: Out[] = [];
  for (let i = 0; i < rows.length; i += TODOIST_MOST) {
    const part = rows.length > TODOIST_MOST ? ` ${i / TODOIST_MOST + 1}` : "";
    // Todoist reads the words as they are: a mark against formulas would end up in the task.
    files.push({ name: `todoist${part}.csv`, data: csv([HEADER, ...rows.slice(i, i + TODOIST_MOST)], false), type: "text/csv;charset=utf-8" });
  }
  return files;
}

/** Todoist's own "add a task" form, filled in. The person confirms there. */
export function todoistLink(t: Task): string {
  const date = todoistDate(t);
  return `https://todoist.com/add?${new URLSearchParams({ content: t.text.replace(/\s+/g, " ").trim(), ...(date ? { date } : {}) })}`;
}
