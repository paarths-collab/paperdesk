// "Take more time over hard passages": how much longer a sentence gets than the speed chosen would give it. Only ever
// longer, by a third at most, and it comes back gently over the sentence that follows. The speed shown stays theirs.
import { hardness } from "../../lib/level";
import type { KitApi } from "../kit";
import { unitsOf } from "../units";

const MOST = 1 / 3;
/** This much harder than usual is where time starts to be added, and this much more earns all of it. */
const FROM = 1, SPAN = 4;
const usual = new WeakMap<KitApi, { text: string; score: number | null }>();

export function extraFor(score: number | null, normal: number | null): number {
  if (score === null || normal === null) return 0;
  return Math.max(0, Math.min(MOST, ((score - normal - FROM) / SPAN) * MOST));
}

/** A number from 1 to 1⅓ to multiply the time by (or divide the speed by) at this place. */
export function slowFactor(api: KitApi, offset: number): number {
  const units = unitsOf(api), text = api.text();
  let norm = usual.get(api);
  if (!norm || norm.text !== text) usual.set(api, (norm = { text, score: hardness(text, units.lang) }));
  const at = units.at(offset, "sentence");
  if (!at) return 1;
  // Twice over, so that one long sentence is enough to judge; a short one says nothing and isn't hard.
  const extra = (p: readonly [number, number] | null) => (p ? extraFor(hardness(`${units.text([p[0], p[1]])}\n${units.text([p[0], p[1]])}`, units.lang), norm.score) : 0);
  return 1 + Math.max(extra(at), extra(units.step(at[0], -1, "sentence")) / 2);
}
