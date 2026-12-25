// A slider moves many times a second. Its handle follows at once. The page has to be laid out again for every step,
// which takes a moment in a long book, so it follows as often as it can without making the handle stutter, and always
// ends on the last value.
import { useEffect, useRef, useState } from "react";

/** The shortest time between two steps, how long the handle rests before the last one, and when to give up waiting for
 *  a value that couldn't be saved. In milliseconds. */
const EVERY = 120, REST = 160, GIVE_UP = 2000;

/** The value to show, and what to call when it moves. `send` gets the values that count; soon after, they are `value`. */
export function useUnhurried<T>(value: T, send: (v: T) => void): [T, (v: T) => void] {
  const [held, hold] = useState<{ v: T } | null>(null);
  const now = useRef<{ send: (v: T) => void; next?: { v: T }; rest?: ReturnType<typeof setTimeout>; end?: ReturnType<typeof setTimeout>; free: number }>({ send, free: 0 });
  now.current.send = send;
  const pass = () => {
    const n = now.current, next = n.next;
    clearTimeout(n.rest);
    if (!next) return;
    n.next = undefined;
    // Until this step is on the screen, moves only count once the handle rests. After that the page gets a breather.
    const from = performance.now();
    n.free = Infinity;
    n.send(next.v);
    requestAnimationFrame(() => setTimeout(() => { const at = performance.now(); n.free = at + Math.max(EVERY, 2 * (at - from)); }));
    clearTimeout(n.end);
    n.end = setTimeout(() => hold(null), GIVE_UP);
  };
  const move = (v: T) => {
    const n = now.current;
    hold({ v });
    n.next = { v };
    if (performance.now() >= n.free) return pass();
    clearTimeout(n.rest);
    n.rest = setTimeout(pass, REST);
  };
  // The real value takes over once it says the same.
  useEffect(() => { if (held && held.v === value) { clearTimeout(now.current.end); hold(null); } }, [held, value]);
  // Leaving in the middle of a move doesn't lose where it ended.
  useEffect(() => () => {
    const n = now.current, next = n.next;
    clearTimeout(n.rest);
    clearTimeout(n.end);
    n.next = undefined;
    if (next) n.send(next.v);
  }, []);
  return [held ? held.v : value, move];
}
