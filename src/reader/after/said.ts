// The quiet messages ("Kept for this section's summary") show what a colour does. After a few times that is known,
// and they would only be in the way.
import { prefs } from "../../ui/prefs";

const KEY = "reader:after-said";
const TIMES = 3;

/** True the first few times something is said on this device. */
export function stillNew(what: string): boolean {
  let said: Record<string, unknown> = {};
  try { said = JSON.parse(prefs.get(KEY) || "{}") || {}; } catch { /* start again */ }
  const n = Number(said[what]) || 0;
  if (n >= TIMES) return false;
  prefs.set(KEY, JSON.stringify({ ...said, [what]: n + 1 }));
  return true;
}
