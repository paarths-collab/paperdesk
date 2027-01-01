// Everything to do that came out of reading: today, habits, later, some day, done. Ticking is the main thing; the
// rest is one tap away. An item in Trash takes what is still open with it, until it comes back; what was done stays.
// No streaks, and no red.
import { TakeButton } from "../export/TakeButton";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { zoneHere } from "../../lib/calendar";
import { dayStart, daysLater } from "../../lib/recall";
import { byDate, canTickLate, canTickYesterday, doneLately, doneSince, isTicked, lastDots, monthStart, shelvesOf, startDay, tick, tickDay, weekStart, type Shelf } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { ShowMore } from "../common";
import { allTasks, docPlaces, removeTask, updateTask, useLive } from "../deps";
import { downloadBlob, stamp } from "../download";
import { messageFor } from "../errors";
import { useNow } from "../home/useToday";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { asList, todoistCsv, TODOIST_MOST, type Source } from "./export";
import { placesOf, type At } from "./places";
import { TaskDialog } from "./TaskDialog";
import "./actions.css";

/** Rows of a long list drawn at first. */
const FEW = 60;
const EVERY = { daily: "Every day", weekdays: "Weekdays", weekly: "Every week" } as const;

/** "Yesterday", "Tomorrow", "Mon 4 Jan". */
function dayName(day: number, now: number): string {
  if (day === dayStart(now)) return "Today";
  if (day === daysLater(now, 1)) return "Tomorrow";
  if (day === daysLater(now, -1)) return "Yesterday";
  return new Date(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
/** What stands under an action: how often, which day, what time. "Today" needn't be said under Today. */
function about(t: Task, shelf: Shelf, now: number): string {
  const parts: string[] = [];
  if (t.repeat) {
    parts.push(t.done ? "Ended habit" : t.paused ? "Paused" : EVERY[t.repeat]);
    if (!t.done && startDay(t) > dayStart(now)) parts.push(`starts ${dayName(startDay(t), now)}`);
  } else if (t.done) parts.push(t.doneAt ? `Done ${dayName(dayStart(t.doneAt), now).replace(/^(Today|Yesterday)$/, (s) => s.toLowerCase())}` : "Done");
  else if (t.due && !(shelf === "today" && startDay(t) === dayStart(now))) parts.push(dayName(startDay(t), now));
  if (t.remind && !t.done) parts.push(t.remind);
  return parts.join(" · ");
}

/** Where an action is from: its item (a tap goes to the passage), or that the item has gone. */
function From({ t, items, place }: { t: Task; items: Items; place?: At }) {
  if (!t.docId) return null;
  const item = items.get(t.docId);
  if (!item || item.deleted) return <span className="act-from">{item ? "From an item you removed" : "From an item that isn’t on this device"}</span>;
  const href = t.highlightId ? hrefFor.highlight(t.docId, t.highlightId) : place ? hrefFor.passage(t.docId, place) : hrefFor.read(t.docId);
  return <a className="act-from" href={href}><span>From </span>{item.title}</a>;
}
type Items = ReadonlyMap<string, { title: string; deleted?: boolean }>;

interface RowProps { t: Task; shelf: Shelf; now: number; items: Items; place?: At; onTick(t: Task, on: boolean): void; onEdit(t: Task): void; onRestart(t: Task): void }

/** One action: its box, its words, where it is from, and the way to change it. */
function Row({ t, shelf, now, items, place, onTick, onEdit, onRestart }: RowProps) {
  const ended = !!t.repeat && t.done, stored = !ended && (t.repeat ? isTicked(t, now) : t.done), meta = about(t, shelf, now);
  // The box answers the finger at once; what is stored follows a moment later and then has the last word.
  const [said, setSaid] = useState<boolean | null>(null), ticked = said ?? stored;
  useEffect(() => setSaid(null), [t.updatedAt, stored]);
  return (
    <li className={`act-row${ticked ? " is-done" : ""}`} data-id={t.id}>
      <label className="act-main">
        {ended ? <span className="act-nobox"><Icon name="check" /></span> : <input type="checkbox" checked={ticked} onChange={(e) => { setSaid(e.target.checked); onTick(t, e.target.checked); }} />}
        <span className="act-text">{t.text}</span>
      </label>
      <p className="act-meta">
        {meta && <span>{meta}</span>}
        <From t={t} items={items} place={place} />
      </p>
      <div className="act-side">
        {ticked && shelf !== "done" && <button type="button" className="btn ghost" onClick={(e) => { e.currentTarget.closest("li")?.querySelector("input")?.focus(); onTick(t, false); }}>Undo</button>}
        {ended && <button type="button" className="btn ghost" onClick={() => onRestart(t)}>Start again</button>}
        <button type="button" className="btn ghost icon" aria-label={`Change “${t.text}”`} title="Change" onClick={() => onEdit(t)}><Icon name="pencil" /></button>
      </div>
    </li>
  );
}

/** A habit: its last days as dots, never a gap to feel bad about, yesterday while the morning lasts, and for a weekly
 *  one the rest of its week. */
function Habit({ t, now, items, place, onEdit, onYesterday, onLate }: Omit<RowProps, "shelf" | "onTick" | "onRestart"> & { onYesterday(t: Task): void; onLate(t: Task): void }) {
  const meta = about(t, "habits", now), lately = doneLately(t, now);
  return (
    <li className={`act-row is-habit${t.paused ? " is-paused" : ""}`} data-id={t.id}>
      <p className="act-main"><span className="act-text">{t.text}</span></p>
      <p className="act-meta">
        <span>{meta}</span>
        <From t={t} items={items} place={place} />
      </p>
      <div className="act-side">
        <button type="button" className="btn ghost icon" aria-label={`Change “${t.text}”`} title="Change" onClick={() => onEdit(t)}><Icon name="pencil" /></button>
      </div>
      {!t.paused && (
        <div className="act-week">
          <span className="act-dots" aria-hidden="true">{lastDots(t, now).map((d) => <i key={d.day} className={d.ticked ? "is-done" : d.off ? "is-off" : undefined} />)}</span>
          <span>{lately}</span>
          {canTickYesterday(t, now) ? <button type="button" className="btn" onClick={() => onYesterday(t)}>I did it yesterday</button>
            : canTickLate(t, now) && <button type="button" className="btn" onClick={() => onLate(t)}>I did it</button>}
        </div>
      )}
    </li>
  );
}

/** What was just taken away or changed, with the way back. It stays for a while. */
interface Undo { n: number; says: string; run(): Promise<unknown> }
const UNDO_MS = 12_000;

export default function Actions() {
  const now = useNow();
  const tasks = useLive<Task[] | null>(() => allTasks().catch(() => []), [], null);
  // Both follow what is saved without starting again from nothing: the screen, an open dialog and the focus stay.
  const places = useLive<Items | null>(() => docPlaces().then((all) => new Map(all.map((d) => [d.id, d]))).catch(() => new Map()), [], null);
  const passages = useLive(() => allTasks().then(placesOf).catch(() => new Map<string, At>()), [], new Map<string, At>());
  const back = useRef<HTMLButtonElement>(null), header = useRef<HTMLButtonElement>(null), added = useRef(false);
  const [editing, setEditing] = useState<Task | "new" | null>(null), [undo, setUndo] = useState<Undo | null>(null);
  /** What was ticked on this visit stays where it was, so that a slip is undone where it happened. */
  const [kept, setKept] = useState<ReadonlyMap<string, Shelf[]>>(new Map());
  const [more, setMore] = useState<Partial<Record<Shelf, number>>>({}), [doneOpen, setDoneOpen] = useState(false);

  useEffect(() => {
    if (!undo) return;
    // The button that was pressed may be gone with its row: the way back takes the focus, for those on keys.
    const lost = setTimeout(() => { if (document.activeElement === document.body) back.current?.focus(); }, 50);
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => { clearTimeout(timer); clearTimeout(lost); };
  }, [undo]);

  // The first action takes the button that was pressed with it: the focus goes to the one at the top.
  useEffect(() => {
    if (!added.current || editing || !header.current) return;
    added.current = false;
    if (document.activeElement === document.body) header.current.focus();
  }, [editing, tasks, places]);

  /** What is still open of an item in Trash waits there with it. */
  const listed = useMemo(() => (tasks ?? []).filter((t) => t.done || !places?.get(t.docId)?.deleted), [tasks, places]);
  const shelves = useMemo(() => {
    const out: Record<Shelf, Task[]> = { today: [], habits: [], later: [], someday: [], done: [] };
    for (const t of listed) for (const s of kept.get(t.id) ?? shelvesOf(t, now)) out[s].push(t);
    out.today.sort(byDate);
    out.later.sort(byDate);
    out.someday.sort(byDate);
    out.habits.sort((a, b) => Number(!!a.paused) - Number(!!b.paused) || a.created - b.created);
    out.done.sort((a, b) => b.doneAt - a.doneAt || b.updatedAt - a.updatedAt);
    return out;
  }, [listed, kept, now]);

  if (!tasks || !places) return <main className="wrap page actions" aria-busy="true"><h1>Actions</h1></main>;

  const failed = (e: unknown) => toast(`Couldn’t save that. ${messageFor(e)}`, true);
  const change = (t: Task, patch: Partial<Task>) => updateTask(t.id, patch).catch(failed);
  const onTick = (t: Task, on: boolean) => {
    const at = Date.now();
    setKept((m) => (m.has(t.id) ? m : new Map(m).set(t.id, shelvesOf(t, at))));
    void change(t, tick(t, on, at));
  };
  const offer = (says: string, run: () => Promise<unknown>) => setUndo((u) => ({ n: (u?.n ?? 0) + 1, says, run }));
  const moved = (t: Task) => setKept((m) => { if (!m.has(t.id)) return m; const n = new Map(m); n.delete(t.id); return n; });
  const onRemove = (t: Task) => { moved(t); void removeTask(t.id).then(() => offer("Removed", () => updateTask(t.id, {})), failed); };
  const onPause = (t: Task, paused: boolean) => { moved(t); void change(t, { paused }).then(() => offer(paused ? "Paused" : "Taken up again", () => updateTask(t.id, { paused: !paused }))); };
  // An ended habit is a finished one. It isn't something done today, so it has no time of its own.
  const onEnd = (t: Task) => { moved(t); void change(t, { done: true, doneAt: 0, paused: false }).then(() => offer("Habit ended. It stays under Done", () => updateTask(t.id, { done: false, paused: !!t.paused }))); };
  const onRestart = (t: Task) => { void change(t, { done: false, doneAt: 0 }); };
  // Undo takes back that one day from the habit as it is by then, not the ticks made since.
  const tickFor = (t: Task, day: number, says: string) => void change(t, tickDay(t, day, true)).then(() => offer(says, async () => {
    const is = (await allTasks()).find((x) => x.id === t.id);
    if (is) await updateTask(t.id, tickDay(is, day, false));
  }));
  const onYesterday = (t: Task) => tickFor(t, daysLater(Date.now(), -1), "Ticked for yesterday");
  const onLate = (t: Task) => tickFor(t, Date.now(), "Ticked for today");

  const from: Source = (t) => { const item = places.get(t.docId); return item && !item.deleted ? item.title : ""; };
  const copy = () => {
    const done = () => toast("Copied as a list"), no = () => toast("Your browser didn’t allow copying", true);
    navigator.clipboard?.writeText(asList(listed, from, Date.now())).then(done, no) ?? no();
  };
  const todoist = () => {
    const out = todoistCsv(listed, from, zoneHere());
    if (!out.rows) { toast("There is nothing open to take along"); return; }
    downloadBlob(new Blob([out.csv], { type: "text/csv" }), `paperdesk-actions-${stamp()}.csv`);
    if (out.left) toast(`The file holds ${TODOIST_MOST}, the most Todoist takes at once. ${out.left} more are not in it.`, true);
  };

  const rows = (shelf: Shelf, draw: (t: Task) => ReactNode) => {
    const list = shelves[shelf], shown = more[shelf] ?? FEW;
    return (
      <>
        <ul className="act-list">{list.slice(0, shown).map(draw)}</ul>
        {list.length > shown && <ShowMore left={list.length - shown} onMore={() => setMore((m) => ({ ...m, [shelf]: shown + FEW }))} />}
      </>
    );
  };
  const props = (t: Task) => ({ t, now, items: places, place: passages.get(t.id), onEdit: setEditing });
  const row = (shelf: Shelf) => (t: Task) => <Row key={t.id} shelf={shelf} onTick={onTick} onRestart={onRestart} {...props(t)} />;
  const section = (shelf: Exclude<Shelf, "done">, title: string) => shelves[shelf].length > 0 && (
    <section aria-labelledby={`act-${shelf}`}>
      <h2 id={`act-${shelf}`}>{title}</h2>
      {rows(shelf, shelf === "habits" ? (t) => <Habit key={t.id} onYesterday={onYesterday} onLate={onLate} {...props(t)} /> : row(shelf))}
    </section>
  );
  const week = doneSince(tasks, weekStart(now)), month = doneSince(tasks, monthStart(now));
  const add = (ref?: typeof header) => <button ref={ref} type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" />Add an action</button>;
  const none = !listed.length && !month;

  return (
    <main className="wrap page actions">
      <header className="act-head"><h1>Actions</h1>{!none && add(header)}</header>
      {none ? (
        <div className="empty">
          <b>Nothing to do yet</b>
          When something you read is worth trying, select the words and choose “Action”. Or write one here.
          <div>{add()}</div>
        </div>
      ) : (
        <>
          {shelves.today.length ? section("today", "Today") : <p className="act-clear">Nothing left for today.</p>}
          {section("habits", "Habits")}
          {section("later", "Later")}
          {section("someday", "Some day")}
          {(shelves.done.length > 0 || month > 0) && (
            <details className="act-fold" open={doneOpen} onToggle={(e) => setDoneOpen(e.currentTarget.open)}>
              <summary><h2>Done</h2>{month > 0 && <span>{week} this week, {month} this month</span>}</summary>
              {doneOpen && (shelves.done.length ? rows("done", row("done")) : <p className="act-clear">What you tick today stays above until tomorrow.</p>)}
            </details>
          )}
          <details className="act-fold">
            <summary><h2>Take them with you</h2></summary>
            <div className="btns">
              <button type="button" className="btn" onClick={copy}><Icon name="copy" />Copy as a list</button>
              <button type="button" className="btn" onClick={todoist}><Icon name="download" />File for Todoist (CSV)</button>
              <TakeButton scope={{}} to="calendar">Calendar and more</TakeButton>
            </div>
          </details>
        </>
      )}
      <div className="act-undo" role="status">
        {undo && <div><p>{undo.says}</p><button type="button" ref={back} className="btn" onClick={() => { const u = undo; setUndo(null); void u.run().catch(failed); }}>Undo</button></div>}
      </div>
      {editing && (
        <TaskDialog key={editing === "new" ? "new" : editing.id} task={editing === "new" ? undefined : editing} from={editing === "new" ? "" : from(editing)}
          now={now} onClose={() => setEditing(null)} onSaved={(t) => { if (t) moved(t); else added.current = true; }} onRemove={onRemove} onPause={onPause} onEnd={onEnd} />
      )}
    </main>
  );
}
