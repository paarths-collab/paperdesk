// What both windows need from the browser and the rest of the reader: taps and swipes, a page behind that stays where
// it is, a screen that doesn't go dark while words move by themselves, and help from other parts.
import { useEffect, useRef, useState } from "react";
import type { CommandArg, CommandId } from "../../lib/commands";
import { useReader } from "../reader";

const selecting = () => { const s = window.getSelection(); return !!s && !s.isCollapsed; };

/** Taps (with how far across they were, 0–1) and swipes on the middle of a window. Buttons and selected words are left alone. */
export function useTouch(tap: (across: number) => void, swipe: (by: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number; selecting: boolean } | null>(null);
  return {
    onPointerDown(e: React.PointerEvent) { from.current = { x: e.clientX, y: e.clientY, selecting: selecting() }; },
    onPointerUp(e: React.PointerEvent) {
      const a = from.current;
      if (!a || e.pointerType === "mouse" || selecting()) return;
      const x = e.clientX - a.x, y = e.clientY - a.y;
      // Not from the very edge: that is the phone's own way back.
      if (Math.abs(x) < 50 || Math.abs(x) < 2 * Math.abs(y) || a.x < 24 || a.x > window.innerWidth - 24) return;
      from.current = null;
      swipe(x < 0 ? 1 : -1);
    },
    onClick(e: React.MouseEvent) {
      const a = from.current, box = e.currentTarget.getBoundingClientRect();
      from.current = null;
      if (!a || a.selecting || selecting() || Math.hypot(e.clientX - a.x, e.clientY - a.y) > 12 || (e.target as Element).closest("button")) return;
      tap(box.width ? (e.clientX - box.left) / box.width : 1);
    },
  };
}

/** The wheel doesn't scroll the page behind the window (only a long text or table inside it). Zooming still works. */
export function useStill(): void {
  useEffect(() => {
    const stay = (e: WheelEvent) => {
      const box = (e.target as Element | null)?.closest?.(".fw");
      if (!box || e.ctrlKey) return;
      for (let el = e.target as Element | null; el && el !== box; el = el.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(el).overflow) && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) return;
      }
      e.preventDefault();
    };
    window.addEventListener("wheel", stay, { passive: false });
    return () => window.removeEventListener("wheel", stay);
  }, []);
}

/** Keeps a phone's screen on. It lets go by itself when the tab is hidden, so it is asked for again on coming back. */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null, over = false;
    const ask = () => { if (!document.hidden) navigator.wakeLock.request("screen").then((l) => { if (over) void l.release(); else lock = l; }, () => {}); };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { over = true; document.removeEventListener("visibilitychange", ask); void lock?.release(); };
  }, [on]);
}

/** Something another part of the reader does (explain, ask questions…). `there` is false when no part does it: leave the button out then. One that can't do it now says so once, and its button goes. */
export function useOther(id: CommandId, sorry: string): { there: boolean; ask(arg?: CommandArg): void } {
  const { can, run, toast } = useReader(), [there, setThere] = useState(true);
  return { there: there && can(id), ask(arg) { if (run(id, arg)) return; setThere(false); toast(sorry); } };
}

/** Runs when the tab is put away: another tab, another app, the screen turned off. */
export function useHidden(fn: () => void): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const hide = () => { if (document.hidden) latest.current(); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
}
