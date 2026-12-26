// "Scroll slowly for me": the page moves on by itself at a reading speed. Any touch of the page stops it.
import { useEffect, useState } from "react";
import { InDock } from "../dock";
import { useReader } from "../reader";
import { setRolling, useRolling } from "./paging";
import "./turn.css";

const KEY = "paperdesk:roll", SLOWEST = 60, FASTEST = 500, STEP = 20;
const saved = () => { try { return Math.min(FASTEST, Math.max(SLOWEST, Number(localStorage.getItem(KEY)) || 180)); } catch { return 180; } };

export function Rolling() {
  return useRolling() ? <Roll /> : null;
}

function Roll() {
  const { api, root } = useReader();
  const [wpm, setWpm] = useState(saved);
  useEffect(() => () => setRolling(false), []);
  useEffect(() => {
    if (!api || !root) return;
    const perSecond = (root.offsetHeight / Math.max(1, api.totalWords)) * (wpm / 60);
    let frame = 0, last = performance.now(), owed = 0;
    const step = (now: number) => {
      // It waits while something lies over the page, such as the settings it was started from.
      if (!document.querySelector(".rd .sheet.is-open, .rx-scrim, .rx-full, .kit-pop.is-open, .rd-menu")) owed += (Math.min(100, now - last) / 1000) * perSecond;
      last = now;
      if (owed >= 1) {
        const by = Math.floor(owed), was = window.scrollY;
        window.scrollBy(0, by);
        owed -= by;
        if (window.scrollY === was) return setRolling(false);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const stop = (e: Event) => { if (!(e.target as Element | null)?.closest?.("[role=dialog],.roll-bar")) setRolling(false); };
    const kinds = ["wheel", "touchstart", "pointerdown", "keydown"];
    kinds.forEach((k) => window.addEventListener(k, stop, { capture: true, passive: true }));
    return () => { cancelAnimationFrame(frame); kinds.forEach((k) => window.removeEventListener(k, stop, { capture: true })); };
  }, [api, root, wpm]);
  const change = (by: number) => setWpm((w) => { const next = Math.min(FASTEST, Math.max(SLOWEST, w + by)); try { localStorage.setItem(KEY, String(next)); } catch { /* for now only */ } return next; });
  return (
    <InDock place="guide">
      <div className="rx-bar roll-bar" role="group" aria-label="Scrolling slowly">
        <button type="button" aria-label="Slower" onClick={() => change(-STEP)}>−</button>
        <span>{wpm} words a minute</span>
        <button type="button" aria-label="Faster" onClick={() => change(STEP)}>+</button>
        <button type="button" onClick={() => setRolling(false)}>Stop</button>
      </div>
    </InDock>
  );
}
