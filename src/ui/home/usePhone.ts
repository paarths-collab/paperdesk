// Is this a phone's width? (The same line feed.css draws.) There the bar at the bottom has no room for Practice, and the
// AI button floats over the lower right corner, so Home places some things differently.
import { useSyncExternalStore } from "react";

function mediaHook(rule: string) {
  const query = () => window.matchMedia?.(rule);
  const watch = (on: () => void) => { const q = query(); q?.addEventListener("change", on); return () => q?.removeEventListener("change", on); };
  return function useMedia() { return useSyncExternalStore(watch, () => !!query()?.matches); };
}
export const usePhone = mediaHook("(max-width: 639.98px)");
export const useWideHome = mediaHook("(min-width: 1060px)");
