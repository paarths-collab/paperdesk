// What moves by itself (words, sentences, the highlighting) waits while something lies over it, and while the offer
// to stop a short session is unanswered. Afterwards it goes on: what was on is given back, and nothing else starts.
import { useEffect, useReducer, useRef } from "react";
import { useReaderEvent } from "./reader";

export function useGivesBack<T>(o: {
  /** Something lies over it. */
  covered: boolean;
  /** What is moving now, or null. */
  moving(): T | null;
  pause(): void;
  resume(what: T): void;
}): void {
  const held = useRef<T | null>(null), resting = useRef(false), [answered, answer] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(o);
  latest.current = o;
  const hold = () => { held.current = latest.current.moving() ?? held.current; latest.current.pause(); };
  useReaderEvent("rest", (what) => {
    resting.current = what === "wait";
    if (resting.current) { hold(); return; }
    if (what === "forget") held.current = null;
    answer();
  });
  useEffect(() => {
    if (o.covered) { hold(); return; }
    const what = held.current;
    if (resting.current || what === null) return;
    held.current = null;
    latest.current.resume(what);
  }, [o.covered, answered]); // eslint-disable-line react-hooks/exhaustive-deps
  // Set going by hand meanwhile: from then on it is theirs, and nothing is owed.
  useEffect(() => { if (!latest.current.covered && latest.current.moving() !== null) held.current = null; });
}
