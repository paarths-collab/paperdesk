// Where someone is looking or pointing, going by the page alone (not by what the voice or a guide says).
import type { KitApi } from "../kit";
import { lookingAt } from "../passage";
import { unitsOf, type Units } from "../units";

/** Asks where someone is looking, as an offset into the text. At the top of an item that is its first words, not what happens to be at the reading place. */
export function makeEyes(api: KitApi): () => number {
  return () => (window.scrollY < 2 ? unitsOf(api).blocks[0]?.start : undefined) ?? lookingAt({ api, attention: null });
}

/** Keeps a place inside its paragraph: just after the last word still means that word. -1 when it is in no paragraph (a picture, a table). */
export function inBlock(units: Units, offset: number): number {
  const holds = (at: number) => { const b = units.blockAt(at); return !!b && b.start <= at && at < b.end; };
  return holds(offset) ? offset : holds(offset - 1) ? offset - 1 : -1;
}
/** The word at a point of the window, as an offset into the text (-1: none). */
export function pointedAt(api: KitApi, x: number, y: number): number {
  const at = api.offsetAt(x, y);
  return at < 0 ? -1 : inBlock(unitsOf(api), at);
}
