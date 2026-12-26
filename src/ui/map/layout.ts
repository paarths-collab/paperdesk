// Where the things around an idea go in the picture. Boxes of one size in staggered rows, filled from the middle out,
// each moved a little by a number made from the idea's name: they can't lie on one another, the picture is at rest at
// once, and it is the same the next time.

export const BOX = { w: 168, h: 68 }, CELL = { w: 192, h: 90 };
/** How far a box may be moved from its cell's middle: less than half of the gap to the next one. */
const SHIFT = { x: (CELL.w - BOX.w) / 2 - 2, y: (CELL.h - BOX.h) / 2 - 2 };
/** The most things drawn at once, the middle one aside. */
export const MOST = 40;

export interface Point { x: number; y: number }

function seeded(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  return () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) ^ (h >>> 7); return ((h >>> 0) % 10_000) / 10_000; };
}

/** A place for each of `n` things around the middle (which is at 0, 0). Things next to each other in the list stay
 *  next to each other round the middle, so a kind keeps together. */
export function layout(n: number, seed: string): Point[] {
  const random = seeded(seed), cells: (Point & { far: number })[] = [];
  const reach = Math.ceil(Math.sqrt(n)) + 2;
  for (let row = -reach; row <= reach; row++) for (let col = -reach; col <= reach; col++) {
    const x = (col + (row % 2 ? 0.5 : 0)) * CELL.w, y = row * CELL.h;
    // A little wider than tall, as screens are.
    if (row || col) cells.push({ x, y, far: (x / 1.35) ** 2 + (y * 1.35) ** 2 });
  }
  const turn = random() * Math.PI * 2, round = (p: Point) => (Math.atan2(p.y, p.x) - turn + Math.PI * 4) % (Math.PI * 2);
  return cells.sort((a, b) => a.far - b.far || round(a) - round(b)).slice(0, n)
    .sort((a, b) => round(a) - round(b))
    .map(({ x, y }) => ({ x: Math.round(x + (random() * 2 - 1) * SHIFT.x), y: Math.round(y + (random() * 2 - 1) * SHIFT.y) }));
}

/** How far the boxes reach from the middle, each way. */
export function extent(places: Point[]): { w: number; h: number } {
  const x = Math.max(0, ...places.map((p) => Math.abs(p.x))), y = Math.max(0, ...places.map((p) => Math.abs(p.y)));
  return { w: x * 2 + BOX.w + 24, h: y * 2 + BOX.h + 24 };
}
