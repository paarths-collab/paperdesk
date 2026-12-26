// The two ways out of a visit, for the "just for now" bar and for the sheet: what is on becomes the usual settings, or
// the usual settings come back.
import { getSettings } from "../../lib/repo";
import { endStarted } from "../extras";
import { useReader } from "../reader";
import { toKeep } from "./aids";

export function useVisitEnd(): { keep(): Promise<void>; back(): void } {
  const r = useReader();
  return {
    keep: async () => {
      if (!r.visit) return;
      const kept = toKeep(r.visit, r.settings), usual = await getSettings().catch(() => null);
      // The visit ends first: what is saved while one is on only changes the visit.
      r.setVisit(null);
      r.emit("moodKept", {});
      r.onSettings(kept);
      const undo = usual && { label: "Undo", run: () => r.onSettings({ modes: usual.modes, preset: usual.preset, comfort: usual.comfort, recall: usual.recall }) };
      r.toast("Kept as your usual way of reading.", false, undo ?? undefined);
    },
    back: () => {
      const started = r.visit?.started;
      r.setVisit(null);
      endStarted(r, started);
      r.toast("Back to your usual way of reading.");
    },
  };
}
