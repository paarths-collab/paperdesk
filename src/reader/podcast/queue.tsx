// "Play all": when the one that is on has been listened to, the next is opened and started.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { canBeHeard, nextInQueue, readQueue, writeQueue, type Queue } from "../../lib/audio";
import { getDoc } from "../../lib/repo";
import { hrefFor, navigate } from "../../ui/router";
import { InDock } from "../dock";
import { useKitEvent, useReader } from "../reader";
import { soundingOf } from "../sounding";

/** How long an item has to start before the next one is offered. */
const STARTS_MS = 8000;
const skippedSaid = (n: number) => (n === 1 ? "Skipped one with no text to read" : `Skipped ${n} with no text to read`);

/** `start`: starts listening to this item. Returns what to call when it has been heard to the end. */
export function useQueue(start: (how: Queue["how"]) => void): { ended(): void; bar: ReactNode } {
  const r = useReader(), { api, doc } = r, [queue, set] = useState<Queue | null>(null);
  const latest = useRef(r);
  latest.current = r;
  const put = (q: Queue | null) => { writeQueue(q); set(q); };
  useEffect(() => {
    if (!api) return;
    const q = readQueue();
    if (!q || q.ids[q.at] !== doc.id) { set(null); return; }
    const { go, skipped, ...here } = q;
    put(here);
    if (skipped) r.toast(skippedSaid(skipped));
    if (!go) return;
    start(q.how);
    // It may not: a voice the browser holds back, a text that turns out to have nothing to say.
    let ticks = 0;
    const watch = window.setInterval(() => {
      const now = latest.current;
      if (soundingOf(now).playing() || readQueue()?.ids[here.at] !== doc.id) { clearInterval(watch); now.withdraw("queue-stuck"); }
      else if (++ticks === STARTS_MS / 500 && here.at + 1 < here.ids.length) now.offer({ id: "queue-stuck", icon: "headphones", text: "This one hasn’t started.", actions: [{ label: "Next one", run: () => { now.api?.narrator.stop(); void onward(here); } }] });
    }, 500);
    return () => { clearInterval(watch); latest.current.withdraw("queue-stuck"); };
  }, [api, doc.id]);
  const going = useRef(false);
  /** On to the next that has something to hear. */
  async function onward(from: Queue) {
    if (going.current) return;
    going.current = true;
    let next = nextInQueue(from), skipped = 0;
    while (next && !canBeHeard(await getDoc(next.ids[next.at]).catch(() => undefined))) { skipped++; next = nextInQueue(next); }
    going.current = false;
    // The list was stopped meanwhile.
    if (readQueue()?.ids[from.at] !== from.ids[from.at]) return;
    put(next && { ...next, ...(skipped ? { skipped } : {}) });
    if (next) navigate(hrefFor.read(next.ids[next.at]));
    else latest.current.toast(`${skipped ? `${skippedSaid(skipped)}. ` : ""}That’s the end of your list`);
  }
  const ended = () => { if (queue) void onward(queue); };
  useKitEvent("narration", (s) => { if (!s.active && s.ended === "text" && r.window !== "sentence") ended(); });
  const bar = queue && (
    <InDock place="session">
      <div className="rx-bar" role="group" aria-label="Your list">
        <span className="rx-say">Your list: {queue.at + 1} of {queue.ids.length}</span>
        {queue.at + 1 < queue.ids.length && <button type="button" onClick={() => { api?.narrator.stop(); void onward(queue); }}>Next</button>}
        <button type="button" onClick={() => put(null)}>Stop list</button>
      </div>
    </InDock>
  );
  return { ended, bar };
}
