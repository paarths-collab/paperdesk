// "Get the newest 50" and how the slow getting is going. Shown only where there are links without their text.
import { useEffect, useState, useSyncExternalStore } from "react";
import { isLater } from "../../lib/bring/lists/mark";
import { addToQueue, holdingNow, onHolding, pauseQueue, readQueue, stopQueue, type Holding, type Queue } from "../../lib/later";
import { useLive } from "../../lib/useLive";
import type { Doc } from "../../lib/types";
import "./later.css";

const HELD: Record<Holding, string> = {
  "": "", offline: "Waiting for a connection.", mobile: "Waiting for Wi-Fi.", server: "Waiting for the Paperdesk server.", resting: "A site asked for a pause. It will carry on by itself.",
};

export function LaterBar({ docs, folder }: { docs: readonly Pick<Doc, "id" | "extractor" | "addedAt">[]; folder?: boolean }) {
  const queue = useLive<Queue | null>(() => readQueue(), [], null);
  const holding = useSyncExternalStore(onHolding, holdingNow, holdingNow);
  const [stopped, setStopped] = useState(false);
  const waiting = docs.filter(isLater);
  useEffect(() => setStopped(false), [folder]);
  const active = !!queue?.ids.length;
  if (!queue || (!active && !waiting.length && !stopped)) return null;
  const newest = () => [...waiting].sort((a, b) => b.addedAt - a.addedAt).map((d) => d.id);
  return (
    <div className="later-bar" role="region" aria-label="Getting the text of saved links">
      {active ? <>
        <p role="status">{queue.paused ? "Paused." : "Getting text, slowly, while Paperdesk is open."} {queue.got} got, {queue.ids.length} to go{queue.failed ? `, ${queue.failed} couldn’t be got` : ""}. {!queue.paused && HELD[holding]}</p>
        <button type="button" className="btn sm" onClick={() => void pauseQueue(!queue.paused)}>{queue.paused ? "Carry on" : "Pause"}</button>
        <button type="button" className="btn sm ghost" onClick={() => { setStopped(true); void stopQueue(); }}>Stop</button>
      </> : <>
        <p>{waiting.length === 1 ? "1 link is" : `${waiting.length.toLocaleString("en-GB")} links are`} not fetched yet.</p>
        {folder
          ? <button type="button" className="btn sm" disabled={!waiting.length} onClick={() => void addToQueue(newest())}>Get all in this folder</button>
          : <button type="button" className="btn sm" disabled={!waiting.length} onClick={() => void addToQueue(newest().slice(0, 50))}>{waiting.length === 1 ? "Get it" : `Get the newest ${Math.min(50, waiting.length)}`}<span className="later-more"> for reading later</span></button>}
      </>}
    </div>
  );
}
