// What is near the window, so that dimming and bold beginnings only ever touch a few screens of a long book.
import type { Place } from "../../lib/search";
import type { Block } from "../units";
import type { Box } from "./band";

/** The first and last block (indexes) between two heights of the window, walking out from one that is near it. */
export function blocksNear(blocks: Block[], from: number, boxOf: (b: Block) => Box, top: number, bottom: number): [number, number] | null {
  if (!blocks.length) return null;
  let a = Math.max(0, Math.min(blocks.length - 1, from)), z = a;
  while (a > 0 && boxOf(blocks[a - 1]).bottom > top) a--;
  while (z < blocks.length - 1 && boxOf(blocks[z + 1]).top < bottom) z++;
  return [a, z];
}

/** The text from one block to another, with what lies between them (captions, tables), and before the first and after the last one of all. */
export const stretch = (blocks: Block[], [a, z]: [number, number], length: number): Place => [a === 0 ? 0 : blocks[a].start, z === blocks.length - 1 ? length : blocks[z].end];

/** The parts of a place that aren't in another one. */
export const outside = ([a, b]: Place, [from, to]: Place): Place[] => ([[a, Math.min(b, from)], [Math.max(a, to), b]] as Place[]).filter(([x, y]) => y > x);

/** Do two places have any text in common? */
export const meet = ([a, b]: Place, [from, to]: Place): boolean => a < to && b > from;

/** What the spotlight dims: everything near the window but the lit place. */
export const dimmed = (near: Place, lit: Place | null): Place[] => (lit ? outside(near, lit) : []);
