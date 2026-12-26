// Moves the focus to something that is about to appear: a form that opens, or "Undo" where a pressed button was.
import { useEffect, useRef, type RefObject } from "react";

/** `goTo(selector)`: the focus goes there as soon as `box` has it (a saved preset takes a moment to be in the list). */
export function useGoTo(box: RefObject<HTMLElement | null>): (selector: string) => void {
  const next = useRef("");
  useEffect(() => {
    const el = next.current ? box.current?.querySelector<HTMLElement>(next.current) : null;
    if (!el) return;
    next.current = "";
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  });
  return (selector) => { next.current = selector; };
}
/** The row of a preset, for goTo. */
export const rowOf = (id: string) => `[data-id=${JSON.stringify(id)}]`;
