// The search in a thread of its own, so that looking through whole books never holds up typing.
import { answer, type Ask } from "./engine";

const running = new Map<number, AbortController>();
self.onmessage = ({ data: { id, ask } }: MessageEvent<{ id: number; ask?: Ask }>) => {
  if (!ask) { running.get(id)?.abort(); return; } // nobody wants to know any more
  const stop = new AbortController();
  running.set(id, stop);
  answer(ask, (value) => { if (!stop.signal.aborted) postMessage({ id, value }); }, stop.signal)
    .then(() => postMessage({ id, done: true }), (e) => postMessage({ id, done: true, error: String(e?.message || e) }))
    .finally(() => running.delete(id));
};
