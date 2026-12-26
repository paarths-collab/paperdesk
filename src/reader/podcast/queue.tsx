// "Play all": when the one that is on has been listened to, the next is opened and started.
import { useEffect, useState, type ReactNode } from "react";
import { nextInQueue, readQueue, writeQueue, type Queue } from "../../lib/audio";
import { hrefFor, navigate } from "../../ui/router";
import { InDock } from "../dock";
import { useKitEvent, useReader } from "../reader";

/** `start`: starts listening to this item. Returns what to call when it has been heard to the end. */
export function useQueue(start: (how: Queue["how"]) => void): { ended(): void; bar: ReactNode } {
  const r = useReader(), { api, doc } = r, [queue, set] = useState<Queue | null>(null);
  const put = (q: Queue | null) => { writeQueue(q); set(q); };
  useEffect(() => {
    if (!api) return;
    const q = readQueue();
    if (!q || q.ids[q.at] !== doc.id) { set(null); return; }
    const { go, ...here } = q;
    put(here);
    if (go) start(q.how);
  }, [api, doc.id]);
  const onward = () => {
    const next = queue && nextInQueue(queue);
    put(next);
    if (next) navigate(hrefFor.read(next.ids[next.at]));
    else r.toast("That’s the end of your list");
  };
  const ended = () => { if (queue) onward(); };
  useKitEvent("narration", (s) => { if (!s.active && s.ended === "text" && r.window !== "sentence") ended(); });
  const bar = queue && (
    <InDock place="session">
      <div className="rx-bar" role="group" aria-label="Your list">
        <span className="rx-say">Your list: {queue.at + 1} of {queue.ids.length}</span>
        {queue.at + 1 < queue.ids.length && <button type="button" onClick={() => { api?.narrator.stop(); onward(); }}>Next</button>}
        <button type="button" onClick={() => put(null)}>Stop list</button>
      </div>
    </InDock>
  );
  return { ended, bar };
}
