// What the rest of the reader needs to know of the recording: whether it is the voice just now (the paid voice then
// keeps out of the way), and how to tell it which sentence one hears. Small, so that anything may import it.
import { useSyncExternalStore } from "react";

export interface Active {
  /** Null: the recording can't be told (the book's own narration is exact, or nothing is playing). */
  pick: (() => void) | null;
}
let now: Active | null = null;
const followers = new Set<() => void>();
export function setActive(next: Active | null): void { now = next; followers.forEach((f) => f()); }
const follow = (f: () => void) => { followers.add(f); return () => { followers.delete(f); }; };
export const useActive = (): Active | null => useSyncExternalStore(follow, () => now);
