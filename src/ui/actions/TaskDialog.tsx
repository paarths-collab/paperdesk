// Adding an action by hand, and changing one: what, how often, which day, a reminder and the way into a calendar.
import { useEffect, useId, useRef, useState } from "react";
import { googleLink, ics } from "../../lib/calendar";
import { dayKey, dayStart, daysLater } from "../../lib/recall";
import { changeRepeat, dayMark, dayOf, firstDay, isVague, startDay, VAGUE_HINT, withCue } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { addTask, updateTask } from "../deps";
import { downloadBlob } from "../download";
import { messageFor } from "../errors";
import { Dialog } from "../Folders";
import { Icon } from "../icons";
import { mayLose, useAsksToLeave } from "../leave";
import { canNotify, notifyOn, setNotify, skipPassed } from "./reminders";

type When = "someday" | "today" | "tomorrow" | "date";
const WHEN: readonly (readonly [When, string])[] = [["today", "Today"], ["tomorrow", "Tomorrow"], ["someday", "Some day"], ["date", "Pick a date"]];
const REPEAT: readonly (readonly [Task["repeat"], string])[] = [["", "Once"], ["daily", "Every day"], ["weekdays", "Weekdays"], ["weekly", "Every week"]];
const whenOf = (due: number, now: number): When => (!due ? "someday" : dayKey(dayOf(due)) === dayKey(now) ? "today" : dayKey(dayOf(due)) === dayKey(daysLater(now, 1)) ? "tomorrow" : "date");
/** "2026-04-09" as the start of that reading day (0 for none). */
const dayFrom = (key: string) => { const [y, m, d] = key.split("-").map(Number); return y && m && d ? dayStart(new Date(y, m - 1, d, 12).getTime()) : 0; };

/** A calendar file to open or keep. An installed app on an iPhone can't safely download one, so there it is shared. */
function calendarFile(t: Task, from: string) {
  const file = new File([ics(t, { from })], "paperdesk-action.ics", { type: "text/calendar" });
  if ((navigator as { standalone?: boolean }).standalone && navigator.canShare?.({ files: [file] })) void navigator.share({ files: [file] }).catch(() => {});
  else downloadBlob(file, file.name);
}

interface Props {
  /** Nothing for a new one. */
  task?: Task;
  /** The item it came from. */
  from?: string;
  now: number;
  onClose(): void;
  /** Saved: the action as it was before, or nothing for a new one. */
  onSaved(was?: Task): void;
  onRemove(t: Task): void;
  onPause(t: Task, paused: boolean): void;
  onEnd(t: Task): void;
}

export function TaskDialog({ task, from = "", now, onClose, onSaved, onRemove, onPause, onEnd }: Props) {
  const field = useId(), [id] = useState(() => task?.id ?? crypto.randomUUID()), first = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(task?.text ?? ""), [cue, setCue] = useState("");
  const [repeat, setRepeat] = useState<Task["repeat"]>(task?.repeat ?? "");
  const [when, setWhen] = useState<When>(() => (task ? whenOf(task.due, now) : "today"));
  const [date, setDate] = useState(() => dayKey(task?.due ? dayOf(task.due) : task?.repeat ? task.created : daysLater(now, 7)));
  /** A habit's first day; left alone, an old one keeps the day it has. */
  const [start, setStart] = useState(() => dayKey(task ? startDay(task) : now));
  const [remind, setRemind] = useState(task?.remind ?? ""), [notify, setNotifying] = useState(notifyOn), [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // What it opened with: closing asks only about what was changed from that.
  const [was] = useState(() => ({ text, cue, repeat, when, date, start, remind }));
  const changed = () => text !== was.text || cue !== was.cue || repeat !== was.repeat || remind !== was.remind || (repeat ? start !== was.start : when !== was.when || (when === "date" && date !== was.date));
  const close = () => { if (mayLose(changed())) onClose(); };
  useAsksToLeave(changed, () => false);
  // After the dialog has put the focus where it does.
  useEffect(() => { const t = setTimeout(() => { if (!task) first.current?.focus(); }); return () => clearTimeout(t); }, [task]);

  const due = (() => {
    // A day that was left alone stays as it is stored.
    if (repeat) return task?.repeat && start === was.start ? task.due : dayMark(firstDay(dayFrom(start), repeat));
    if (task && !task.repeat && when === was.when && (when !== "date" || date === was.date)) return task.due;
    return dayMark(when === "today" ? dayStart(now) : when === "tomorrow" ? daysLater(now, 1) : when === "date" ? dayFrom(date) : 0);
  })();
  const ready = !busy && text.trim() !== "" && (!!repeat || when !== "date" || due > 0);
  const row = () => ({ text: task ? text.trim().replace(/\s+/g, " ") : withCue(text, cue), repeat, due, remind, ...(task && changeRepeat(task, repeat, Date.now())) });
  /** The action as it stands in the form, for the calendar. */
  const asTask = (): Task => ({ id, docId: "", highlightId: "", done: false, doneAt: 0, log: [], created: now, updatedAt: now, deleted: false, ...task, ...row() });

  const save = async () => {
    if (!ready) return;
    setBusy(true); setError("");
    try {
      const patch = row();
      if (task) await updateTask(task.id, patch); else await addTask({ ...patch, id });
      skipPassed({ id, remind });
      onSaved(task);
      onClose();
    } catch (e) { setError(`That couldn’t be saved. ${messageFor(e)}`); setBusy(false); }
  };
  const switchNotify = async (on: boolean) => {
    const is = await setNotify(on).catch(() => false);
    setNotifying(is);
    setRefused(on && !is);
  };

  return (
    <Dialog title={task ? "Change this action" : "New action"} onClose={close} onSubmit={() => void save()}
      foot={<>
        {task && <button type="button" className="btn ghost danger act-remove" onClick={() => { onRemove(task); onClose(); }}><Icon name="trash" />Remove</button>}
        <button type="button" className="btn ghost" onClick={close}>Cancel</button>
        <button type="submit" className="btn primary" disabled={!ready}>{task ? "Save" : "Add"}</button>
      </>}>
      <div className="act-form" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } }}>
        <label className="act-field"><span>What will you do?</span><textarea ref={first} rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
        {isVague(text) && <p className="act-hint" role="status">{VAGUE_HINT}</p>}
        {!task && <label className="act-field"><span>When? <small>If you like</small></span><input value={cue} placeholder="After breakfast" onChange={(e) => setCue(e.target.value)} /></label>}
        <fieldset>
          <legend>How often</legend>
          <div className="act-picks">{REPEAT.map(([v, label]) => <button key={v} type="button" className="chip" aria-pressed={repeat === v} onClick={() => setRepeat(v)}>{label}</button>)}</div>
        </fieldset>
        {repeat ? (
          <label className="act-field"><span>{repeat === "weekly" ? "First day (it comes back on that weekday)" : "Starts"}</span><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        ) : (
          <fieldset>
            <legend>Day</legend>
            <div className="act-picks">{WHEN.map(([v, label]) => <button key={v} type="button" className="chip" aria-pressed={when === v} onClick={() => setWhen(v)}>{label}</button>)}</div>
            {when === "date" && <input type="date" aria-label="Date" value={date} min={dayKey(now)} onChange={(e) => setDate(e.target.value)} />}
          </fieldset>
        )}
        <div className="act-field">
          <label htmlFor={`${field}r`}>Remind me at <small>If you like</small></label>
          <div className="act-time">
            <input id={`${field}r`} type="time" value={remind} aria-describedby={`${field}n`} onChange={(e) => setRemind(e.target.value)} />
            {remind && <button type="button" className="btn ghost" onClick={() => setRemind("")}>No reminder</button>}
          </div>
          <p className="act-note" id={`${field}n`}>Paperdesk can only remind you while it’s open.{remind ? " Your calendar can at any time:" : " With a time, you can also put this in your calendar."}</p>
          {remind && text.trim() && (
            <>
              <div className="act-calendar">
                <button type="button" className="btn" onClick={() => calendarFile(asTask(), from)}><Icon name="download" />Add to my calendar</button>
                <a className="btn" href={googleLink(asTask())} target="_blank" rel="noopener noreferrer"><Icon name="external" />Google Calendar</a>
              </div>
              <p className="act-note">The first gives a file your calendar opens. With Google, press Save on the page that opens.</p>
            </>
          )}
          {remind && canNotify() && (
            <label className="act-check"><input type="checkbox" checked={notify} onChange={(e) => void switchNotify(e.target.checked)} />Also show a notification on this device</label>
          )}
          {refused && <p className="act-note" role="status">Notifications are switched off for Paperdesk in your browser’s settings.</p>}
        </div>
        {task?.repeat && !task.done && (
          <fieldset>
            <legend>This habit</legend>
            <div className="act-picks">
              <button type="button" className="btn" onClick={() => { if (!mayLose(changed())) return; onPause(task, !task.paused); onClose(); }}>{task.paused ? "Take it up again" : "Pause it"}</button>
              <button type="button" className="btn" onClick={() => { if (!mayLose(changed())) return; onEnd(task); onClose(); }}>End it</button>
            </div>
          </fieldset>
        )}
        {error && <p className="dlg-err" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
