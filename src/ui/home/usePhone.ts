// Is this a phone's width? (The same line feed.css draws.) There the bar at the bottom has no room for Practice, and the
// AI button floats over the lower right corner, so Home places some things differently.
import { useSyncExternalStore } from "react";

const query = () => window.matchMedia?.("(max-width: 639.98px)");
const watch = (on: () => void) => { const q = query(); q?.addEventListener("change", on); return () => q?.removeEventListener("change", on); };
export const usePhone = () => useSyncExternalStore(watch, () => !!query()?.matches);
