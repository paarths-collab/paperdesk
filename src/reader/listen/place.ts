// Where listening begins. Reading and listening share one place, so nobody has to look for theirs: Listen goes on
// from where the eyes are, and after a pause from the sentence it stopped at, if that is still in sight.
import type { Place } from "../../lib/search";
import type { KitApi } from "../kit";
import { lookingAt, selected } from "../passage";
import type { Reader } from "../reader";

/** Is some of it on the screen? (A page that isn't laid out can't have been scrolled away.) */
export function inSight(api: KitApi, [start, end]: Place): boolean {
  if (!api.root.getBoundingClientRect().height) return true;
  const top = api.yOf(start), last = api.yOf(Math.max(start, end - 1));
  return top !== null && last !== null && last > window.scrollY + 40 && top < window.scrollY + window.innerHeight - 90;
}

/** The place in the text to start at, or null to go on from the sentence it was paused at. */
export function startAt(r: Pick<Reader, "api" | "attention">): number | null {
  const api = r.api!, paused = api.narrator.state().sentence, words = selected(api);
  if (words) return words.start;
  // A guide knows the line. (While the voice was on, the guide went along with it.)
  const line = r.attention?.exact() ?? null;
  if (line !== null) return paused && line >= paused[0] && line < paused[1] ? null : line;
  if (paused && inSight(api, paused)) return null;
  const opened = api.openedAt();
  if (opened !== null) return opened;
  // Near the top people mean the beginning, not the line a third of the way down.
  const top = api.root.getBoundingClientRect().top;
  return top >= 0 && top < window.innerHeight ? 0 : lookingAt(r);
}
