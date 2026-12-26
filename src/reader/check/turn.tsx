// What every step of the window has in common: its buttons at the bottom, and where the focus goes when it begins.
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

/** With a mouse and a keyboard the cursor can be put in the field; on a phone the keyboard would jump up and cover half the screen. */
export const hasKeyboard = () => !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
/** Where the last button was, another one may stand now: the second tap of a double tap is not meant for it. */
const DOUBLE_TAP_MS = 300;

/** The buttons of a step. The main one (Space) says data-main; others name their key in aria-keyshortcuts. */
export const Foot = ({ children, both }: { children: ReactNode; both?: boolean }) => <div className={`ck-foot${both ? " is-both" : ""}`}>{children}</div>;
/** Ctrl or ⌘ with Enter leaves a field for longer words; Enter alone begins a new line there. */
export const onDone = (fn: () => unknown) => (e: KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void fn(); } };

/** A new turn begins with its words: a screen reader reads them out, and the keys work without a click first. */
export function useTurn(turn: string, shown: boolean) {
  const box = useRef<HTMLDivElement>(null), first = useRef(true), since = useRef(0);
  useLayoutEffect(() => {
    since.current = Date.now();
    const go = () => {
      // Choosing what it is about with the arrow keys goes on, one after the other.
      if (document.activeElement instanceof HTMLSelectElement) return;
      const find = (q: string) => box.current?.querySelector<HTMLElement>(q), to = shown ? find("[data-answer]") : (hasKeyboard() && find(".pc-gap, [data-write]")) || find("[data-ask]");
      to?.focus({ preventScroll: true });
      if (shown) to?.scrollIntoView?.({ block: "nearest" });
    };
    if (!shown) box.current?.closest(".ck-page")?.scrollTo?.(0, 0);
    // The window itself has to see first where the focus was, so that it can bring it back there.
    if (!first.current) return go();
    first.current = false;
    const t = setTimeout(go, 40);
    return () => clearTimeout(t);
  }, [turn, shown]);
  return { box, tooSoon: () => Date.now() - since.current < DOUBLE_TAP_MS };
}
