// The quiet bar for a reminder whose time has come, on the app's screens. (In the reader it is an offer at the
// bottom of the page instead, and Home and Actions show what is due themselves.) It stays until it is answered.
import { useEffect, useState } from "react";
import { updateTask } from "../../lib/study";
import { tick } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { Icon } from "../icons";
import { useDueReminder } from "./reminders";
import "./reminding.css";

export function Reminding({ quiet }: { quiet: boolean }) {
  const due = useDueReminder(), [done, setDone] = useState<Task | null>(null);
  // "Ticked off" leaves by itself after a while.
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 8000);
    return () => clearTimeout(timer);
  }, [done]);
  const undo = () => { if (done) void updateTask(done.id, tick(done, false, Date.now())).then(() => setDone(null), () => {}); };
  return (
    // Always there, so a screen reader notices what comes into it.
    <div className="reminding" role="status">
      {done ? (
        <div className="reminding-bar">
          <p>Ticked off</p>
          <button type="button" className="btn" onClick={undo}>Undo</button>
          <button type="button" className="btn ghost icon" aria-label="Close" onClick={() => setDone(null)}><Icon name="x" /></button>
        </div>
      ) : due && !quiet && (
        <div className="reminding-bar">
          <Icon name="bell" />
          <p><small>Your reminder</small>{due.task.text}</p>
          <button type="button" className="btn" onClick={() => { setDone(due.task); due.done(); }}><Icon name="check" />Done</button>
          <button type="button" className="btn" onClick={due.later}>In an hour</button>
          <button type="button" className="btn ghost icon" aria-label="Not today" title="Not today" onClick={due.dismiss}><Icon name="x" /></button>
        </div>
      )}
    </div>
  );
}
