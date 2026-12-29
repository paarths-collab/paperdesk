// "Removed. Undo": one quiet line at the foot of the page after a change, gone by itself after a while.
import { useCallback, useEffect, useRef, useState } from "react";
import { GONE } from "../../lib/gone";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { toast } from "../toast";

export interface Said {
  text: string;
  /** May say how many stay away, because they were deleted for good meanwhile. */
  undo?: () => Promise<number | void> | void;
  /** One more thing that makes sense now. */
  more?: { label: string; run(): void };
}
const STAYS = 10_000;

export function useSaid() {
  const [said, set] = useState<(Said & { n: number }) | null>(null), count = useRef(0);
  const say = useCallback((s: Said) => set({ ...s, n: ++count.current }), []);
  const clear = useCallback(() => set(null), []);
  return { said, say, clear };
}

export function Undo({ said, clear }: { said: Said & { n: number }; clear(): void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(clear, STAYS);
    return () => clearTimeout(t);
  }, [said.n, held, clear]);
  const back = async () => {
    clear();
    try { const gone = await said.undo!(); toast(!gone ? "Undone" : gone === 1 ? `${GONE}, so it didn’t come back` : `${gone} highlights were deleted for good, so they didn’t come back`); } catch (e) { toast(`That couldn’t be undone. ${messageFor(e)}`, true); }
  };
  return (
    <div className="hl-undo" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span role="status">{said.text}</span>
      {said.more && <button type="button" className="btn sm" onClick={() => { clear(); said.more!.run(); }}>{said.more.label}</button>}
      {said.undo && <button type="button" className="btn sm" onClick={() => void back()}>Undo</button>}
      <button type="button" className="btn ghost sm hl-x" aria-label="Dismiss" onClick={clear}><Icon name="x" /></button>
    </div>
  );
}
