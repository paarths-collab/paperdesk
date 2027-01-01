// "Hide on the page": a clean text to read, with the highlights still there in the list. Remembered on this device.
import { useLayoutEffect, useSyncExternalStore } from "react";
import { prefs } from "../../ui/prefs";

const KEY = "reader:marks";
const listeners = new Set<() => void>();
let picked: boolean | null = null; // for browsers that keep nothing
export const marksHidden = () => (prefs.get(KEY) ?? (picked ? "off" : "on")) === "off";
export function hideMarks(hide: boolean): void {
  picked = hide;
  if (hide) prefs.set(KEY, "off"); else prefs.remove(KEY);
  listeners.forEach((fn) => fn());
}
const follow = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useMarksHidden = () => useSyncExternalStore(follow, marksHidden);

/** Does it, for as long as the reader is open (after.css). */
export function useMarksOnPage(): void {
  const hidden = useMarksHidden();
  useLayoutEffect(() => {
    if (!hidden) return;
    const { dataset } = document.documentElement;
    dataset.marks = "off";
    return () => { delete dataset.marks; };
  }, [hidden]);
}
