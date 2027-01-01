// Reading touches: is it a double tap, a tap with two fingers, or a swipe? Plain rules without a page, so every
// case can be tested. When in doubt it is none of them: scrolling, pinching and selecting always win.
import type { GestureId } from "../../lib/commands";

/** A finger, at a point of the window. */
export interface Finger { id: number; x: number; y: number }
export interface TouchStep {
  type: "start" | "move" | "end" | "cancel";
  /** Milliseconds. */
  t: number;
  /** Every finger on the screen now. */
  fingers: Finger[];
  /** The ones this step is about. */
  changed: Finger[];
}
export interface Gesture { id: GestureId; x: number; y: number }

/** A finger that rests moves a little by itself. */
const STILL = 10;
/** Longer than this is a press, which selects words. */
const TAP_MS = 300;
/** Between the end of one tap and the start of the next. */
const AGAIN_MS = 350, AGAIN_PX = 32;
/** Two fingers never land at quite the same moment. */
const TOGETHER_MS = 220, TWO_MS = 450, TWO_STILL = 14;
const SWIPE_PX = 60, SWIPE_MS = 600;
/** At the edges of the screen a swipe belongs to the phone: it goes back a page. */
const EDGE = 24;

const apart = (a: Finger, b: Finger) => Math.hypot(a.x - b.x, a.y - b.y);
/** Clearly sideways: far enough, hardly up or down, and quick. */
export const isSwipe = (dx: number, dy: number, ms: number) => Math.abs(dx) >= SWIPE_PX && Math.abs(dy) <= Math.min(40, Math.abs(dx) / 2) && ms < SWIPE_MS;

export function makeGestures(o: { width(): number }) {
  // The fingers of the touch being watched, where they landed and when; null once it can't become a gesture.
  let down: { t: number; from: Finger[]; now: Finger[]; still: boolean } | null = null;
  let tap: { t: number; at: Finger } | null = null;
  const forget = () => { down = null; tap = null; };

  /** One step of a touch. Returns the gesture it completes, if any. */
  function step(s: TouchStep): Gesture | null {
    if (s.type === "cancel") { forget(); return null; }
    if (s.type === "start") {
      if (s.fingers.length === 1) down = { t: s.t, from: [...s.changed], now: [...s.changed], still: true };
      else if (down && s.fingers.length === 2 && down.still && s.t - down.t <= TOGETHER_MS) { down.from.push(...s.changed); down.now.push(...s.changed); tap = null; }
      else forget();
      return null;
    }
    if (!down) return null;
    for (const f of s.changed) {
      const i = down.from.findIndex((x) => x.id === f.id);
      if (i < 0) continue;
      down.now[i] = f;
      if (apart(down.from[i], f) > (down.from.length > 1 ? TWO_STILL : STILL)) down.still = false;
    }
    if (s.type === "move") {
      if (down.from.length > 1 && !down.still) forget(); // a pinch, or a scroll with two fingers
      return null;
    }
    if (s.fingers.length) return null; // the other finger is still on the screen
    const { from, now, still, t } = down, a = from[0], b = now[0], ms = s.t - t;
    down = null;
    if (from.length > 1) return still && ms <= TWO_MS ? { id: "two-finger-tap", x: (a.x + from[1].x) / 2, y: (a.y + from[1].y) / 2 } : null;
    if (still) {
      if (ms > TAP_MS) { tap = null; return null; }
      if (tap && t - tap.t <= AGAIN_MS && apart(tap.at, a) <= AGAIN_PX) { tap = null; return { id: "double-tap", x: a.x, y: a.y }; }
      tap = { t: s.t, at: a };
      return null;
    }
    tap = null;
    if (!isSwipe(b.x - a.x, b.y - a.y, ms) || a.x < EDGE || a.x > o.width() - EDGE) return null;
    return { id: b.x < a.x ? "swipe-left" : "swipe-right", x: a.x, y: a.y };
  }
  return { step, forget };
}
