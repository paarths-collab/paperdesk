// An action from a book: what to do, and if wanted when, how often and at what time. Without any of that it simply
// stands in the list of actions.
import { useId, useState } from "react";
import { dayKey, dayStart, daysLater } from "../../lib/recall";
import { write } from "../../lib/repo";
import { addTask, removeTask, updateTask } from "../../lib/study";
import { changeRepeat, dayMark, dayOf, firstDay } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { useReader } from "../reader";
import { useTyped } from "../typed";
import { Icon } from "../shared";
import { Sheet } from "../sheet";
import { keepPlace } from "../../ui/actions/places";
import { mayLose, useAsksToLeave } from "../../ui/leave";
import { parseHash } from "../../ui/router";
import { actionFor } from "./make";
import { theirs } from "./made";
import type { Subject } from "./subject";

type When = "someday" | "today" | "tomorrow" | "date";
const WHEN: readonly (readonly [When, string])[] = [["someday", "Some day"], ["today", "Today"], ["tomorrow", "Tomorrow"], ["date", "Pick a date"]];
const REPEAT: readonly (readonly [Task["repeat"], string])[] = [["", "Once"], ["daily", "Every day"], ["weekdays", "On weekdays"], ["weekly", "Every week"]];

const whenOf = (due: number, now: number): When => (!due ? "someday" : dayKey(dayOf(due)) === dayKey(now) ? "today" : dayKey(dayOf(due)) === dayKey(daysLater(now, 1)) ? "tomorrow" : "date");
/** "2026-04-09" as the start of that reading day. */
const dayFrom = (key: string) => { const [y, m, d] = key.split("-").map(Number); return y && m && d ? dayStart(new Date(y, m - 1, d, 12).getTime()) : 0; };
export { firstDay };

/** A few choices that may take more than one line. */
function Picks<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: readonly (readonly [T, string])[]; onPick(v: T): void }) {
  return (
    <div className="af-picks" role="group" aria-label={name}>
      {options.map(([v, label]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>)}
    </div>
  );
}

export function TaskSheet({ about }: { about: Subject }) {
  const r = useReader(), { p, h, task } = about, field = useId(), [now] = useState(Date.now);
  // What it opened with: only what was changed from that is asked about, and kept.
  const [was] = useState(() => ({ text: task?.text ?? actionFor(p), when: whenOf(task?.due ?? 0, now) as When, date: dayKey(task?.due ? dayOf(task.due) : daysLater(now, 7)), repeat: (task?.repeat ?? "") as Task["repeat"], remind: task?.remind ?? "" }));
  const [made, setMade, forget] = useTyped(`${r.doc.id}:task:${task?.id || h?.id || p.start}`, was);
  const { text, when, date, repeat, remind } = made;
  const change = (part: Partial<typeof was>) => setMade((m) => ({ ...m, ...part }));
  const setText = (text: string) => change({ text }), setWhen = (when: When) => change({ when }), setDate = (date: string) => change({ date });
  const setRepeat = (repeat: Task["repeat"]) => change({ repeat }), setRemind = (remind: string) => change({ remind });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const typed = () => text !== was.text || when !== was.when || (when === "date" && date !== was.date) || repeat !== was.repeat || remind !== was.remind;
  useAsksToLeave(typed, (hash) => { const to = parseHash(hash); return to.name === "read" && to.id === r.doc.id; }, forget);

  const planned = when !== "someday";
  const due = when === "today" ? dayStart(now) : when === "tomorrow" ? daysLater(now, 1) : when === "date" ? dayFrom(date) : 0;
  const ready = !busy && text.trim() !== "" && (when !== "date" || due > 0);
  const save = async () => {
    // A day that was left alone stays as it is stored.
    const same = task && when === was.when && (when !== "date" || date === was.date) && repeat === was.repeat;
    const row = { text: text.trim().replace(/\s+/g, " "), due: same ? task.due : dayMark(firstDay(due, repeat)), repeat, remind: planned ? remind : "" };
    setBusy(true); setError("");
    try {
      if (task) await updateTask(task.id, { ...row, ...changeRepeat(task, repeat, Date.now()), ...theirs(task) });
      else if (h) await addTask({ ...row, docId: r.doc.id, highlightId: h.id });
      else {
        // A selection has no highlight to jump back to. Keep its original words,
        // even if the action was rewritten. A failed save must leave no duplicate on retry.
        await write((d) => d.transaction("rw", [d.tasks, d.kept, d.docs, d.outbox], async () => {
          const made = await addTask({ ...row, docId: r.doc.id, highlightId: "" });
          await keepPlace(r.doc.id, made.id, { offset: p.start, snippet: p.text });
        }));
      }
      forget();
      r.setSheet(null);
      r.toast(task ? "Action saved" : "Added to your actions");
    } catch (e) { setError(`That couldn’t be saved. ${(e as Error).message}`); setBusy(false); }
  };
  const remove = async () => {
    try {
      await removeTask(task!.id);
      forget();
      r.setSheet(null);
      r.toast("Action removed", false, { label: "Undo", run: () => { void updateTask(task!.id, {}).then(() => r.toast("The action is back"), () => {}); } });
    } catch (e) { setError(`That couldn’t be removed. ${(e as Error).message}`); }
  };

  return (
    <Sheet
      id="task" mayClose={() => { const yes = mayLose(typed()); if (yes) forget(); return yes; }} title="Action" lead={task ? undefined : "Something to do from what you read."}
      footer={<>
        {task && <button type="button" className="rx-btn is-quiet" onClick={remove}>Remove</button>}
        <button type="button" className="rx-btn is-main" disabled={!ready} onClick={save}>Save</button>
      </>}
    >
      <div className="af-fields" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) void save(); }}>
        <label htmlFor={`${field}t`}>What will you do?</label>
        <textarea id={`${field}t`} className="rx-field" rows={2} value={text} data-first={!text || undefined} onChange={(e) => setText(e.target.value)} />
        <h3>When</h3>
        <Picks name="When" value={when} options={WHEN} onPick={(v) => { setWhen(v); if (v === "someday") setRepeat(""); }} />
        {when === "date" && <input type="date" className="rx-field" aria-label="Date" value={date} min={dayKey(now)} onChange={(e) => setDate(e.target.value)} />}
        <h3>How often</h3>
        {/* A habit starts on a day. */}
        <Picks name="How often" value={repeat} options={REPEAT} onPick={(v) => { setRepeat(v); if (v && !planned) setWhen("today"); }} />
        {planned && (
          <>
            <h3 id={`${field}r`}>Remind me at</h3>
            <div className="af-time">
              <input type="time" className="rx-field" aria-labelledby={`${field}r`} aria-describedby={`${field}n`} value={remind} onChange={(e) => setRemind(e.target.value)} />
              {remind && <button type="button" className="rx-btn is-quiet" onClick={() => setRemind("")}><Icon name="x" />No reminder</button>}
            </div>
            <p className="rx-note" id={`${field}n`}>Paperdesk shows it from then on, when it’s open. It can’t ring or wake your device.</p>
          </>
        )}
      </div>
      {error && <p className="rx-error" role="alert">{error}</p>}
    </Sheet>
  );
}
