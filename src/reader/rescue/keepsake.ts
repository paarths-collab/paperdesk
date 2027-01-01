// What someone keeps from asking for help: an explanation as a note on its passage, or the passage itself among their
// confusing ones, to clear up later. Both go through the engine, like every other highlight, so they can be undone.
import { colorFor, meaningOf } from "../../lib/meanings";
import type { Anchor, EngineHighlight, KitApi } from "../kit";
import type { Here } from "../passage";
import type { Reader } from "../reader";

type Pens = Pick<Reader, "settings"> & { api: KitApi };
const anchorOf = (api: KitApi, p: Here): Anchor | null => { const range = api.rangeAt(p.start, p.end); return range && api.anchorFrom(range); };
/** The colour for confusing passages, or the first one when no colour means that. */
const confusing = ({ api, settings }: Pens) => colorFor("confusing", settings.meanings, settings.colors) ?? api.colors()[0];
const exactly = (api: KitApi, a: Anchor) => api.highlights.find((h) => h._pos?.[0] === a.start && h._pos[1] === a.end);
/** The highlight on this passage: on exactly these words, else one around them. */
function markOn(api: KitApi, a: Anchor): EngineHighlight | undefined {
  return exactly(api, a) ?? api.highlights.find((h) => h._pos && h._pos[0] <= a.start && h._pos[1] >= a.end);
}

export function isKeptForLater(r: Pens, p: Here): boolean {
  const a = anchorOf(r.api, p), h = a && markOn(r.api, a);
  return !!h && meaningOf(h.color, r.settings.meanings) === "confusing";
}
/** Marks the passage as confusing. Returns what takes that back, or null when the words aren't there any more. */
export function keepForLater(r: Pens, p: Here): (() => void) | null {
  const { api } = r, a = anchorOf(api, p), color = confusing(r);
  if (!a) return null;
  const old = exactly(api, a);
  if (old) { const before = old.color; api.update(old.id, { color }); return () => { api.update(old.id, { color: before }); }; }
  const made = api.add(a, { color });
  return () => api.remove(made.id);
}
/** Puts a note on the passage: after the one that is there, or with a new highlight. */
export function noteOn(r: Pens, p: Here, note: string): boolean {
  const { api } = r, a = anchorOf(api, p);
  if (!a) return false;
  const old = markOn(api, a);
  if (old) api.update(old.id, { note: old.note ? `${old.note}\n\n${note}` : note });
  else api.add(a, { color: confusing(r), note });
  return true;
}
