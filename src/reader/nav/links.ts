// Links to another place in the same text: footnotes, their way back, "see chapter 3".
import type { KitApi } from "../kit";
import { unitsOf } from "../units";
import { calm, land } from "./place";

/** Goes to the element a link points to and shows the sentence there, with a way back to the line the link was on. */
export function followLink(api: KitApi | null, id: string): void {
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  const units = api && api.root.contains(target) ? unitsOf(api) : null, at = units ? units.at(api!.offsetOf(target, 0), "sentence") : null;
  if (!api || !at) { target.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" }); return; }
  api.leave();
  api.revealRange(at[0], at[1]);
  land(units!.blockAt(at[0])?.el);
}
