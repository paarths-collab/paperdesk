// Where someone is looking or pointing, going by the page alone. passage.ts asks the window what is at the reading
// place, but an open sheet lies over the text and answers instead, and "Ways to read", where these aids are switched
// on, is one.
import type { KitApi } from "../kit";
import { lookingAt } from "../passage";
import { unitsOf, type Units } from "../units";

/** The place in the text at a point of the window (-1: none), whatever lies over it. Through a sheet it is the start of the sentence there. */
function textAt(api: KitApi, x: number, y: number): number {
  const at = api.offsetAt(x, y);
  if (at >= 0 || typeof document.elementsFromPoint !== "function") return at;
  const el = document.elementsFromPoint(x, y).find((e) => e !== api.root && api.root.contains(e) && !e.matches(".rd-part"));
  if (!el) return -1;
  const from = api.offsetOf(el, 0), units = unitsOf(api), block = units.blockAt(from);
  if (!block?.el.contains(el)) return from;
  return units.of(block, "sentence").find(([a, b]) => (api.rangeAt(a, b)?.getBoundingClientRect().bottom ?? 0) > y)?.[0] ?? from;
}

/** Asks where someone is looking, as an offset into the text. At the top of an item that is its first words, not what happens to be at the reading place. */
export function makeEyes(api: KitApi): () => number {
  const through: KitApi = Object.create(api, { offsetAt: { value: (x: number, y: number) => textAt(api, x, y) } });
  return () => (window.scrollY < 2 ? unitsOf(api).blocks[0]?.start : undefined) ?? lookingAt({ api: through, attention: null });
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
