// Whether there is a connection, as far as the browser knows: "no" is certain, "yes" only means it may work.
// Everything in the library works without one. Only AI, adding a link, sync and pictures that aren't here yet need it.
import { useSyncExternalStore } from "react";

export const isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

function subscribe(f: () => void): () => void {
  window.addEventListener("online", f);
  window.addEventListener("offline", f);
  return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); };
}
export const useOnline = () => useSyncExternalStore(subscribe, isOnline, () => true);
