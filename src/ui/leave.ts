// Words somebody has typed are easily lost, so whatever holds them asks before they go: a sheet before it closes, a form
// before the address changes or the tab does.
import { useEffect, useRef } from "react";

/** May what was typed here be lost? Asked only when there is something. */
export const mayLose = (typed: boolean) => !typed || confirm("Leave without saving what you wrote?");

/** While something is typed, another address and closing the tab ask first. `stays` says which addresses still show it. */
export function useAsksToLeave(typed: () => boolean, stays: (hash: string) => boolean, thrownAway?: () => void): void {
  const now = useRef({ typed, stays, thrownAway });
  now.current = { typed, stays, thrownAway };
  useEffect(() => {
    // Where the words are, and how long the history was there: a longer one means a link was followed, not Back.
    let here = location.href, length = history.length;
    const moved = () => {
      if (now.current.stays(location.hash)) { here = location.href; length = history.length; return; }
      if (mayLose(now.current.typed())) { now.current.thrownAway?.(); return; }
      // The address is put back at once. The screens read it when they hear of the move, so for them there was none.
      // After a link the new entry is turned back into this one; after Back the way forward is made again.
      if (history.length > length) history.replaceState(history.state, "", here);
      else history.pushState(history.state, "", here);
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (now.current.typed()) { e.preventDefault(); e.returnValue = ""; } };
    // popstate comes before every hashchange listener (the router's was there first), hashchange is for those without it.
    window.addEventListener("popstate", moved);
    window.addEventListener("hashchange", moved);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", moved);
      window.removeEventListener("hashchange", moved);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
}
