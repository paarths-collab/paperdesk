// Android's Back button and Back swipe close what lies over the page, one step at a time, just as Esc does. Only with
// nothing open do they leave the reader. Where a browser can't tell a page about Back (iPhones have no such button),
// nothing changes.
import { useEffect, useReducer } from "react";

interface Watcher { onclose: (() => void) | null; destroy(): void }
type WithWatcher = Window & { CloseWatcher?: new () => Watcher };

/** The browser also asks a page to close things right after Esc was pressed, and then the page has done so already. */
const SAME_PRESS_MS = 150;
let escAt = -Infinity;
if (typeof window !== "undefined") window.addEventListener("keydown", (e) => { if (e.isTrusted && e.key === "Escape") escAt = performance.now(); }, true);

/** `open`: something is open that Esc closes. It decides what goes first, so both do the same. */
export function useBackButton(open: boolean): void {
  const [step, next] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const CloseWatcher = (window as WithWatcher).CloseWatcher;
    if (!open || !CloseWatcher) return;
    const watcher = new CloseWatcher();
    watcher.onclose = () => {
      // In a text field Esc only leaves the field. Back has put the keyboard away by then, so it is about what the field is in.
      const at = document.activeElement, field = at?.closest("input, textarea, select, [contenteditable=true]");
      const where = field ? field.closest("[role=dialog], aside") : at;
      if (performance.now() - escAt > SAME_PRESS_MS) (where ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      next(); // still something open: the next press is for that
    };
    return () => { watcher.onclose = null; watcher.destroy(); };
  }, [open, step]);
}
