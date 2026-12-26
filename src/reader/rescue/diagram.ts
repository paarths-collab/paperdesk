// Drawings made of boxes and arrows, worked out in numbers: how words wrap in their boxes, where every box goes and how
// the lines run. Nothing is drawn here (Diagram.tsx does that, on screen and for a picture to keep), so all of it can be
// tested without a browser. It fits any width and any size of letters: where there is no room side by side, things go
// under each other. Sizes are in "em", the size of the letters, so a drawing grows with the person's own text size.
import { againWords, arrange, type Drawing, type DrawingKind, type Row } from "./arrange";

export type { Drawing, DrawingKind } from "./arrange";
export type Point = readonly [x: number, y: number];
export interface Rect { x: number; y: number; w: number; h: number }
export interface Look {
  /** The room there is, in pixels. */
  width: number;
  /** The size of the letters, in pixels. */
  size: number;
  /** How wide words are at a size. */
  measure(text: string, size: number, bold: boolean): number;
}
/** One line of words; x and y are where its baseline begins (or its middle, with `middle`). */
export interface Words { text: string; x: number; y: number; size: number; bold: boolean; tone: "ink" | "muted"; middle: boolean }
export interface Box extends Rect { id: string; look: "plain" | "main" | "bare"; words: Words[] }
export interface Line { points: Point[]; /** Ends in an arrowhead. */ head: boolean; /** Its words lie on this, in the middle of the line. */ plate: Rect | null; words: Words[] }
/** A round mark: a step's number, an event on its line. */
export interface Mark { x: number; y: number; r: number; text: string }
export interface Plan { width: number; height: number; size: number; boxes: Box[]; lines: Line[]; marks: Mark[] }

// ── Words ──
/** Letters as people see them: an accent or a vowel sign stays with its letter. */
const lettersOf = (word: string): string[] => (typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(word)].map((s) => s.segment) : [...word]);
/** A long word is cut where it has to be, with a hyphen when it is an ordinary word (not an address, not Chinese). */
function cutWord(word: string, fits: (s: string) => boolean): string[] {
  const letters = lettersOf(word), hyphen = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]+$/u.test(word) ? "-" : "", out: string[] = [];
  let line = "";
  letters.forEach((c, i) => {
    const last = i === letters.length - 1;
    if (line && !fits(line + c + (last ? "" : hyphen))) { out.push(line + hyphen); line = c; } else line += c;
  });
  return [...out, line];
}
/** Text in lines that fit a width. */
export function wrap(text: string, width: number, size: number, bold: boolean, measure: Look["measure"]): string[] {
  const fits = (s: string) => measure(s, size, bold) <= width, out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && fits(`${line} ${word}`)) { line += ` ${word}`; continue; }
    if (line) out.push(line);
    const parts = fits(word) ? [word] : cutWord(word, fits);
    out.push(...parts.slice(0, -1));
    line = parts[parts.length - 1];
  }
  return line ? [...out, line] : out;
}

interface Part { text: string; size?: number; bold?: boolean; tone?: Words["tone"] }
/** Pieces of text under each other in a column that starts at 0,0. */
function column(look: Look, parts: Part[], width: number, middle = false): { words: Words[]; h: number } {
  const words: Words[] = [];
  let y = 0;
  for (const { text, size = 1, bold = false, tone = "ink" } of parts) {
    if (!text) continue;
    const px = look.size * size, tall = px * 1.36;
    if (y) y += look.size * 0.22;
    for (const line of wrap(text, width, px, bold, look.measure)) { words.push({ text: line, x: middle ? width / 2 : 0, y: y + tall / 2 + px * 0.34, size: px, bold, tone, middle }); y += tall; }
  }
  return { words, h: y };
}
const moved = (words: Words[], x: number, y: number): Words[] => words.map((w) => ({ ...w, x: w.x + x, y: w.y + y }));
const NOTE = 0.9, SMALL = 0.84;
/** Where there is no room on the line for its words, they stand above the name in the box it leads to. */
const leadsHere = (r: Row): Part => ({ text: r.via, size: SMALL, tone: "muted" });

// ── Boxes and lines ──
/** Room inside a box. */
const PAD = 0.75;
interface Kind { look?: Box["look"]; /** Said above the name: what leads here, a date. */ over?: Part; /** Room for a mark on the left. */ inset?: number; also?: string[]; middle?: boolean }
function box(look: Look, { item, also }: Row, x: number, y: number, w: number, o: Kind = {}): Box {
  const em = look.size, side = o.look === "bare" ? 0 : PAD * em, left = side + (o.inset ?? 0) * em;
  const { words, h } = column(look, [
    ...(o.over ? [o.over] : []), { text: item.label, bold: true }, { text: item.note, size: NOTE, tone: item.label ? "muted" : "ink" },
    ...(o.also ?? also).map((text): Part => ({ text, size: SMALL, tone: "muted" })),
  ], w - left - side, o.middle);
  return { id: item.id, look: o.look ?? "plain", x, y, w, h: h + side * 2 * 0.9, words: moved(words, x + left, y + side * 0.9) };
}
const lower = (b: Box, by: number): Box => ({ ...b, y: b.y + by, words: moved(b.words, 0, by) });
const line = (points: Point[], head = false): Line => ({ points, head, plate: null, words: [] });
const center = (b: Rect) => b.x + b.w / 2, middle = (b: Rect) => b.y + b.h / 2, below = (b: Rect) => b.y + b.h;

/** An arrow with its words on it: they stand in the middle of the longest straight stretch between two of its points. */
function arrow(look: Look, points: Point[], text: string, width: number): Line {
  const out = line(points, true);
  if (!text) return out;
  const { words, h } = column(look, [{ text, size: SMALL, tone: "muted" }], width, true);
  const i = points.length === 4 ? 1 : 0, cx = (points[i][0] + points[i + 1][0]) / 2, cy = (points[i][1] + points[i + 1][1]) / 2;
  const wide = Math.max(...words.map((x) => look.measure(x.text, x.size, x.bold))) + look.size * 0.6;
  return { ...out, plate: { x: cx - wide / 2, y: cy - h / 2, w: wide, h }, words: moved(words, cx - width / 2, cy - h / 2) };
}
/** How tall an arrow's words are at this width. */
const wordsHigh = (look: Look, text: string, width: number) => column(look, [{ text, size: SMALL }], width).h;
/** The room an arrow between two boxes needs: a tail, its words, a head. */
const roomFor = (look: Look, text: string, width: number) => (text ? wordsHigh(look, text, width) + 2 * look.size : 1.8 * look.size);

type Drawn = Omit<Plan, "width" | "size">;
const bottom = (boxes: Rect[]) => Math.max(0, ...boxes.map(below));

/** Steps down the page, with numbers. A round that has no room for a ring comes back up along the side. */
function down(look: Look, rows: Row[], round: boolean): Drawn {
  const em = look.size, side = round && rows.length > 1 ? 1.7 * em : 0, w = Math.min(look.width - side, 34 * em), x = (look.width - side - w) / 2;
  const boxes: Box[] = [], lines: Line[] = [], marks: Mark[] = [];
  rows.forEach((r, i) => {
    const before = boxes[i - 1], linked = i > 0 && r.from === i - 1, last = round && i === rows.length - 1 && i > 0;
    const y = before ? below(before) + (linked ? roomFor(look, r.via, w) : em) : 0;
    const b = box(look, r, x, y, w, { inset: 2, also: last ? [...r.also, againWords(rows)] : r.also });
    boxes.push(b);
    marks.push({ x: x + 1.55 * em, y: y + PAD * 0.9 * em + 0.68 * em, r: 0.8 * em, text: String(i + 1) });
    if (linked) lines.push(arrow(look, [[center(b), below(before)], [center(b), y]], r.via, w));
  });
  if (side) {
    const from = boxes[boxes.length - 1], to = boxes[0], out = x + w + 1.2 * em;
    lines.push(line([[from.x + from.w, middle(from)], [out, middle(from)], [out, middle(to)], [to.x + to.w, middle(to)]], true));
  }
  return { height: bottom(boxes), boxes, lines, marks };
}

/** Events under each other along a line, the date above each. */
function along(look: Look, rows: Row[]): Drawn {
  const em = look.size, x = 1.9 * em, w = Math.min(look.width - x, 34 * em), boxes: Box[] = [], marks: Mark[] = [];
  for (const r of rows) {
    const y = boxes.length ? bottom(boxes) + 1.3 * em : 0, { date, label } = dated(r.item.label);
    const when: Part = { text: date, size: NOTE, bold: true, tone: "muted" };
    const b = box(look, { ...r, item: { ...r.item, label } }, x, y, w, { look: "bare", over: date ? when : leadsHere(r), also: date && r.via ? [r.via, ...r.also] : r.also });
    boxes.push(b);
    marks.push({ x: 0.6 * em, y: y + 0.66 * em, r: 0.36 * em, text: "" });
  }
  const lines = marks.length > 1 ? [line([[marks[0].x, marks[0].y], [marks[0].x, marks[marks.length - 1].y]])] : [];
  return { height: bottom(boxes), boxes, lines, marks };
}
/** “1905: Special relativity” → its date and the rest. */
export function dated(text: string): { date: string; label: string } {
  const m = /^((?=\D*\d).{2,28}?)\s*(?::|\s[–—-])\s+(\S.*)$/u.exec(text) ?? /^(\d{3,4}s?)\s+(\S.*)$/u.exec(text);
  return m ? { date: m[1].trim(), label: m[2].trim() } : { date: "", label: text };
}

/** A ring: from the first box across to the right, down that side, back along the bottom and up the left. */
function ring(look: Look, rows: Row[]): Drawn {
  const em = look.size, n = rows.length, gap = 2 * em, w = Math.min((look.width - gap) / 2, 17 * em), x = (look.width - gap - 2 * w) / 2, half = Math.floor(n / 2);
  const right = rows.slice(1, half + 1), left = [rows[0], ...rows.slice(half + 1).reverse()], across = w + gap - 2.4 * em;
  const over = right[0].via, under = left[left.length - 1].via;
  /** How far the boxes stay from the line above and below them. */
  const clear = (text: string) => Math.max(1.5 * em, text ? wordsHigh(look, text, across) / 2 + 0.7 * em : 0), rim = (text: string) => (text ? wordsHigh(look, text, across) / 2 : 1);
  const top = rim(over) + clear(over);
  // Going down the right side an arrow says how it reaches the box below it, going up the left side the box above it.
  const cols = [{ list: left, x, words: (i: number) => left[i].via }, { list: right, x: x + w + gap, words: (i: number) => right[i + 1].via }].map((c) => {
    const boxes = c.list.map((r) => box(look, r, c.x, 0, w)), gaps = c.list.slice(1).map((_, i) => roomFor(look, c.words(i), w));
    return { ...c, boxes, gaps, tall: [...boxes.map((b) => b.h), ...gaps].reduce((a, b) => a + b, 0) };
  });
  const tall = Math.max(...cols.map((c) => c.tall)), lines: Line[] = [];
  const [l, r] = cols.map((c, side) => {
    const spare = tall - c.tall, k = c.boxes.length;
    let y = top + (k === 1 ? spare / 2 : 0);
    const boxes = c.boxes.map((b, i) => { const at = lower(b, y); y += b.h + (c.gaps[i] ?? 0) + (k > 1 ? spare / (k - 1) : 0); return at; });
    boxes.slice(1).forEach((b, i) => {
      const ends: Point[] = [[center(b), below(boxes[i])], [center(b), b.y]];
      lines.push(arrow(look, side ? ends : ends.reverse(), c.words(i), w));
    });
    return boxes;
  });
  const first = l[0], last = l[l.length - 1], next = r[0], turn = r[r.length - 1], low = top + tall + clear(under);
  lines.push(arrow(look, [[center(first), first.y], [center(first), rim(over)], [center(next), rim(over)], [center(next), next.y]], over, across));
  lines.push(arrow(look, [[center(turn), below(turn)], [center(turn), low], [center(last), low], [center(last), below(last)]], under, across));
  return { height: low + rim(under), boxes: [...l, ...r], lines, marks: [] };
}

/** Boxes under each other, each one further in than what it hangs under, joined by lines down the left. */
function hanging(look: Look, rows: Row[], all: Row[], x: number, y: number, w: number): Drawn {
  const em = look.size, step = 1.7 * em, base = Math.min(...rows.map((r) => r.depth)), boxes: Box[] = [], lines: Line[] = [];
  /** Where the line down from a box got to: the next one goes on from there, not over it again. */
  const reached = new Map<Box, number>();
  for (const r of rows) {
    const inn = (r.depth - base) * step, on = boxes[rows.indexOf(all[r.from])];
    const b = box(look, r, x + inn, boxes.length ? bottom(boxes) + 0.7 * em : y, w - inn, { look: r.main ? "main" : "plain", over: leadsHere(r) });
    if (on) {
      const down = on.x + 0.7 * em;
      lines.push(line([[down, reached.get(on) ?? below(on)], [down, middle(b)], [b.x, middle(b)]]));
      reached.set(on, middle(b) - 0.5 * em);
    }
    boxes.push(b);
  }
  return { height: bottom(boxes), boxes, lines, marks: [] };
}

/** One idea in the middle, the others left and right of it. */
function web(look: Look, rows: Row[]): Drawn {
  const em = look.size, gap = 2.8 * em, hub = 12.5 * em, w = Math.min((look.width - hub - 2 * gap) / 2, 18 * em), x = (look.width - hub - 2 * (gap + w)) / 2;
  const branches = rows.reduce<Row[][]>((out, r) => { if (r.depth === 1) out.push([r]); else if (r.depth > 1) out[out.length - 1].push(r); return out; }, []);
  const side = (list: Row[][], at: number) => list.length ? hanging(look, list.flat(), rows, at, 0, w) : null;
  // Cut where both sides come out about as tall.
  let best: [Drawn | null, Drawn | null] = [null, null], least = Infinity;
  for (let k = 1; k < branches.length; k++) {
    const two = [side(branches.slice(0, k), x), side(branches.slice(k), x + w + hub + 2 * gap)] as [Drawn, Drawn], tall = Math.max(two[0].height, two[1].height);
    if (tall < least) { least = tall; best = two; }
  }
  const core = box(look, rows[0], x + w + gap, 0, hub, { look: "main", middle: true }), height = Math.max(least, core.h), mid = lower(core, (height - core.h) / 2);
  const boxes = [mid], lines: Line[] = [], first = new Set(branches.map((b) => b[0].item.id));
  best.forEach((part, right) => {
    if (!part) return;
    const by = (height - part.height) / 2, edge = right ? mid.x + mid.w : mid.x, turn = right ? edge + gap / 2 : edge - gap / 2;
    lines.push(...part.lines.map((l) => ({ ...l, points: l.points.map(([a, b]): Point => [a, b + by]) })));
    for (const b of part.boxes.map((p) => lower(p, by))) {
      boxes.push(b);
      if (first.has(b.id)) lines.push(line([[edge, middle(mid)], [turn, middle(mid)], [turn, middle(b)], [right ? b.x : b.x + b.w, middle(b)]]));
    }
  });
  return { height, boxes, lines, marks: [] };
}

/** Things side by side: each with its traits under it in rows that line up, and what they share across the bottom. */
function columns(look: Look, rows: Row[], n: number): Drawn {
  const em = look.size, gap = em, w = Math.min((look.width - gap * (n - 1)) / n, 20 * em), whole = n * w + (n - 1) * gap, x = (look.width - whole) / 2;
  const shared = rows.filter((r) => r.sides.length !== 1), cols = Array.from({ length: n }, (_, k) => rows.filter((r) => r.sides.length === 1 && r.sides[0] === k));
  const boxes: Box[] = [], lines: Line[] = [], last: Box[] = [];
  for (let i = 0, y = 0; i < Math.max(...cols.map((c) => c.length)); i++) {
    const across = cols.map((c, k) => c[i] && box(look, c[i], x + k * (w + gap), y, w, { look: i ? "plain" : "main", over: leadsHere(c[i]) })), h = Math.max(...across.map((b) => b?.h ?? 0));
    across.forEach((b, k) => {
      if (!b) return;
      if (last[k]) lines.push(line([[center(b), below(last[k])], [center(b), y]]));
      boxes.push((last[k] = { ...b, h }));
    });
    y += h + 0.9 * em;
  }
  shared.forEach((r, i) => {
    const b = box(look, r, x, bottom(boxes) + (i ? 0.7 : 1.3) * em, whole, { over: leadsHere(r) });
    if (!i) for (const k of r.sides) lines.push(line([[center(last[k]), below(last[k])], [center(last[k]), b.y]]));
    boxes.push(b);
  });
  return { height: bottom(boxes), boxes, lines, marks: [] };
}

/** The same without room for columns: one thing after the other, each with its traits. */
function groups(look: Look, rows: Row[]): Drawn {
  const out: Drawn = { height: 0, boxes: [], lines: [], marks: [] }, starts = rows.flatMap((r, i) => (r.depth ? [] : [i]));
  starts.forEach((from, k) => {
    const part = hanging(look, rows.slice(from, starts[k + 1]), rows, 0, k ? out.height + 1.3 * look.size : 0, look.width);
    out.boxes.push(...part.boxes); out.lines.push(...part.lines); out.height = part.height;
  });
  return out;
}

function draw(kind: DrawingKind, rows: Row[], look: Look): Drawn {
  const ems = look.width / look.size, things = rows.filter((r) => r.main).length, w = Math.min(look.width, 34 * look.size);
  switch (kind) {
    case "steps": return down(look, rows, false);
    case "timeline": return along(look, rows);
    case "cycle": return ems >= 21 && rows.length > 1 ? ring(look, rows) : down(look, rows, true);
    case "compare": return ems / things >= 10.4 ? columns(look, rows, things) : groups(look, rows);
    case "map": return ems >= 42 && rows.filter((r) => r.depth === 1).length > 1 ? web(look, rows) : hanging(look, rows, rows, (look.width - w) / 2, 0, w);
  }
}
/** Where everything in a drawing goes. Null when there is nothing in it to draw. */
export function layout(drawing: Drawing, look: Look): Plan | null {
  const found = arrange(drawing);
  if (!found) return null;
  const drawn = draw(found.kind, found.rows, look);
  return { ...drawn, width: look.width, size: look.size, height: Math.ceil(drawn.height) };
}
