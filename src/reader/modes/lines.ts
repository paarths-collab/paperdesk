// The lines of text on the screen, for the ruler: it lies on whole lines, never across the middle of one.
import type { KitApi } from "../kit";
import type { Box } from "./band";

const middle = (b: Box) => (b.top + b.bottom) / 2;

/** The line of text whose middle is at about this height of the window. Null in the gap between paragraphs and over pictures. */
export type LineAt = (y: number) => Box | null;
/** `ahead`: the page is still gliding on by so much, and the answers are for when it has arrived. */
export const lineFinder = (api: KitApi, x: number, line: number, ahead = 0): LineAt => (y) => {
  const at = api.offsetAt(x, y + ahead);
  // At the end of a paragraph the letter before the place is the one on this line.
  for (const o of [at, at - 1]) {
    const b = o < 0 ? null : api.rangeAt(o, o + 1)?.getBoundingClientRect();
    if (b && b.height && Math.abs(middle(b) - ahead - y) <= line * 0.6) return { top: b.top - ahead, bottom: b.bottom - ahead };
  }
  return null;
};

/** The upper of the two lines around a height of the window; in a gap between paragraphs the nearest one within two lines. */
export function lineNear(lineAt: LineAt, y: number, line: number): Box | null {
  for (const far of [-0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2]) { const b = lineAt(y + far * line); if (b) return b; }
  return null;
}

/** The band around something, with a little air. A single line gets the next one too, so the eyes can find their way back to the left, also when a new paragraph starts there. */
export function bandAround(box: Box, lineAt: LineAt, line: number): Box {
  let { bottom } = box;
  if (bottom - box.top < line * 1.5) for (const far of [1, 1.5, 2]) {
    const next = lineAt(middle(box) + line * far);
    if (next && next.top > box.top + line / 2) { bottom = next.bottom; break; }
  }
  return { top: box.top - line * 0.16, bottom: bottom + line * 0.16 };
}
/** The band while it is moved by hand: two lines high, all of it in the window. */
export function bandAt(y: number, line: number, height: number): Box {
  const top = Math.max(0, Math.min(height - line * 2, y - line));
  return { top, bottom: top + line * 2 };
}
