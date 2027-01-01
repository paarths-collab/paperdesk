// Actions from books on Home: tick one off, take it back, and the ones whose reminder has come.
import { useState } from "react";
import { dayStart } from "../../lib/recall";
import { isForToday, isTicked, tick } from "../../lib/tasks";
import type { Doc, Task } from "../../lib/types";
import { otherLang } from "../common";
import { updateTask } from "../deps";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { sortActions, urgency, whenText } from "./logic";

export interface Actions {
  /** Every open action, and those finished today, in the order they matter. */
  all: Task[];
  /** Those worth showing today: open ones, but no habit on its day off. */
  today: Task[];
  now: number;
  set(t: Task, on: boolean): void;
}

/** The actions with their ticks. What is ticked on this visit stays in its place, crossed out, so a slip can be undone. */
export function useActions(tasks: Task[], now: number): Actions {
  const [mine, setMine] = useState<ReadonlyMap<string, Task>>(new Map());
  const keep = (t: Task) => setMine((m) => new Map(m).set(t.id, t));
  const set = (t: Task, on: boolean) => {
    const patch = tick(t, on, Date.now());
    keep({ ...t, ...patch });
    updateTask(t.id, patch).catch((e: unknown) => { keep(t); toast(`Couldn’t save that. ${messageFor(e)}`, true); });
  };
  // Shown at once as it was ticked here; when that is saved, the stored one is newer.
  const latest = tasks.map((t) => { const m = mine.get(t.id); return m && m.updatedAt >= t.updatedAt ? m : t; });
  const all = sortActions(latest.filter((t) => !t.done || t.doneAt >= dayStart(now)), now);
  return { all, today: all.filter((t) => mine.has(t.id) || (!isTicked(t, now) && urgency(t, now) < 4)), now, set };
}

/** One action: its box, its words and when it is for. In the full list also which item it came from, with the way there. */
function ActionRow({ t, actions: { now, set }, full, from }: { t: Task; actions: Actions; full?: boolean; from?: Doc }) {
  // Between today's own, "Today" needn't be said.
  const ticked = isTicked(t, now), when = full || t.remind || !isForToday(t, now) ? whenText(t, now) : "";
  return (
    <li className={ticked ? "is-done" : undefined}>
      <label>
        <input type="checkbox" checked={ticked} onChange={(e) => set(t, e.target.checked)} />
        <span className="today-words"><span>{t.text}</span>{from && <small><span className="sr">, from </span><span lang={otherLang(from.lang)}>{from.title}</span></small>}</span>
      </label>
      {ticked
        ? <button type="button" className="btn ghost" onClick={(e) => { set(t, false); e.currentTarget.closest("li")?.querySelector("input")?.focus(); }}>Undo</button>
        : when && <span className="today-when">{urgency(t, now) === 0 && <><Icon name="bell" /><span className="sr">Reminder for </span></>}{when}</span>}
      {from && <a className="btn ghost icon" href={t.highlightId ? hrefFor.highlight(from.id, t.highlightId) : hrefFor.read(from.id)}
        aria-label={`Open “${from.title}”, where it came from`} title="Open where it came from"><Icon name="book" /></a>}
    </li>
  );
}

/** Actions whose reminder has come. The box around them is always there, so a screen reader notices a new one. */
export function Reminders({ list, actions }: { list: Task[]; actions: Actions }) {
  return (
    <div className="today-reminders" aria-live="polite">
      {list.length > 0 && <ul className="today-actions" aria-label="Reminders">{list.map((t) => <ActionRow key={t.id} t={t} actions={actions} />)}</ul>}
    </div>
  );
}

/** The next few actions, and all of them one tap away. */
export function ActionList({ few, others, docs, actions, wide }: { few: Task[]; others: Task[]; docs: Doc[]; actions: Actions; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!others.length) return null;
  return (
    <section className="today-part action-list">
      <header>
        <h2><a className="today-all" href={hrefFor.actions()}>{actions.today.length ? "Actions" : "Nothing left to do today"}<Icon name="chevron" /></a></h2>
        {wide && !open && others.length === few.length ? <a className="desk-all" href={hrefFor.actions()}>View all<Icon name="chevron" /></a> : (open || others.length > few.length) && (
          <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show fewer" : "All actions"}</button>
        )}
      </header>
      <ul className="today-actions">
        {(open ? others : few).map((t) => <ActionRow key={t.id} t={t} actions={actions} full={open || wide} from={open || wide ? docs.find((d) => d.id === t.docId) : undefined} />)}
      </ul>
    </section>
  );
}
