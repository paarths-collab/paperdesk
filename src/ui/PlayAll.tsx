// "Play all": the saved articles in view, one after another. The order can be changed before it starts.
import { useState } from "react";
import { canBeHeard, writeQueue, type Queue } from "../lib/audio";
import type { Doc } from "../lib/types";
import { Dialog } from "./Folders";
import { Icon } from "./icons";
import { hrefFor, navigate } from "./router";
import "./playall.css";

/** More than this is more than anyone hears in a sitting. */
const MOST = 30;

export function PlayAll({ docs }: { docs: Doc[] }) {
  const [list, setList] = useState<Doc[] | null>(null);
  const [how, setHow] = useState<Queue["how"]>("read");
  const unread = docs.filter((d) => !d.done && canBeHeard(d));
  if (unread.length < 2 && !list) return null;
  const move = (i: number, by: 1 | -1) => setList((l) => {
    const next = [...l!];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });
  function start() {
    if (!list?.length) return;
    writeQueue({ ids: list.map((d) => d.id), at: 0, how, go: true });
    setList(null);
    navigate(hrefFor.read(list[0].id));
  }
  return (
    <>
      <button type="button" className="btn" onClick={() => setList(unread.slice(0, MOST))}><Icon name="headphones" /><span>Play all</span></button>
      {list && (
        <Dialog title="Listen one after another" onClose={() => setList(null)} onSubmit={start}
          foot={<><button type="button" className="btn" onClick={() => setList(null)}>Cancel</button><button type="submit" className="btn primary" disabled={!list.length}>Start</button></>}>
          <ol className="playall">
            {list.map((d, i) => (
              <li key={d.id}>
                <span>{d.title || "Untitled"}</span>
                <button type="button" className="btn" disabled={i === 0} aria-label={`Earlier: ${d.title}`} onClick={() => move(i, -1)}><Icon name="move-up" /></button>
                <button type="button" className="btn" disabled={i === list.length - 1} aria-label={`Later: ${d.title}`} onClick={() => move(i, 1)}><Icon name="move-down" /></button>
                <button type="button" className="btn" aria-label={`Leave out: ${d.title}`} onClick={() => setList(list.filter((x) => x !== d))}><Icon name="x" /></button>
              </li>
            ))}
          </ol>
          <label className="playall-how"><input type="checkbox" checked={how === "talk"} onChange={(e) => setHow(e.target.checked ? "talk" : "read")} /> Play the conversation where one has been made</label>
        </Dialog>
      )}
    </>
  );
}
