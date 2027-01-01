// A passage as a picture: set in one of the app's typefaces on one of its page colours, with where it is from,
// drawn on a canvas on this device. The arranging is plain work on numbers; `measure` says how wide words are.
export type Shape = "square" | "tall";
export const SIZES: Record<Shape, [number, number]> = { square: [1080, 1080], tall: [1080, 1350] };
export const MARGIN = 96;
/** Letters of the passage, largest first. Below SMALL it takes "Smaller letters"; below TINY nothing can be read. */
const BIG = 64, SMALL = 38, TINY = 22, LEADING = 1.45;
/** Room kept at the foot for the title and the author. */
const FOOT = 170;

export type Measure = (text: string, size: number) => number;

/** Lines no wider than `width`. A word wider than a line is broken between its letters. */
export function wrap(text: string, width: number, size: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined, size) <= width) { line = joined; continue; }
      if (line) out.push(line);
      line = "";
      if (measure(word, size) <= width) { line = word; continue; }
      for (const g of graphemes(word)) {
        if (line && measure(line + g, size) > width) { out.push(line); line = ""; }
        line += g;
      }
    }
    if (line) out.push(line);
  }
  return out;
}
/** Letters with their marks, so that Hindi is never broken inside a syllable's signs. */
function graphemes(s: string): string[] {
  if (typeof Intl.Segmenter === "function") return [...new Intl.Segmenter().segment(s)].map((x) => x.segment);
  return s.match(/\P{M}\p{M}*/gu) ?? [];
}

export interface Layout { size: number; lines: string[]; cut: boolean }
/** How the passage fits. With "smaller" the letters shrink until all of it is there; with "cut" they stay easy to
 *  read and what doesn't fit is left out with "…". */
export function arrange(text: string, shape: Shape, long: "smaller" | "cut", measure: Measure): Layout {
  const [w, h] = SIZES[shape], width = w - 2 * MARGIN, height = h - 2 * MARGIN - FOOT;
  const least = long === "smaller" ? TINY : SMALL;
  let lines: string[] = [];
  for (let size = BIG; size >= least; size -= 2) {
    lines = wrap(text, width, size, measure);
    if (lines.length * size * LEADING <= height) return { size, lines, cut: false };
  }
  const fit = lines.slice(0, Math.max(1, Math.floor(height / (least * LEADING))));
  let last = fit[fit.length - 1];
  while (last.includes(" ") && measure(`${last}…`, least) > width) last = last.slice(0, last.lastIndexOf(" "));
  while (last.length > 1 && measure(`${last}…`, least) > width) last = graphemes(last).slice(0, -1).join("");
  fit[fit.length - 1] = `${last.replace(/[\s,;:.!?।-]+$/u, "")}…`;
  return { size: least, lines: fit, cut: true };
}
/** Is it long enough that there is something to choose? */
export const isLong = (text: string, shape: Shape, measure: Measure) => arrange(text, shape, "cut", measure).cut;

const RTL = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdfd\ufe70-\ufefc]/u;
export interface Picture {
  text: string;
  title: string;
  author: string;
  shape: Shape;
  long: "smaller" | "cut";
  /** A font-family list, as CSS has it. */
  font: string;
  bg: string;
  ink: string;
  mark: string;
}

export function measureWith(ctx: CanvasRenderingContext2D, font: string): Measure {
  return (text, size) => { ctx.font = `400 ${size}px ${font}`; return ctx.measureText(text).width; };
}

export function draw(canvas: HTMLCanvasElement, p: Picture): Layout | null {
  const [w, h] = SIZES[p.shape];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rtl = RTL.test(p.text), x = rtl ? w - MARGIN : MARGIN;
  const at = arrange(p.text, p.shape, p.long, measureWith(ctx, p.font)), line = at.size * LEADING;
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.textAlign = "start";
  ctx.textBaseline = "middle";
  // The passage stands a little above the middle of the room over the foot.
  const room = h - 2 * MARGIN - FOOT, top = MARGIN + Math.max(0, (room - at.lines.length * line) * 0.4);
  ctx.fillStyle = p.ink;
  ctx.font = `400 ${at.size}px ${p.font}`;
  at.lines.forEach((l, i) => ctx.fillText(l, x, top + line * (i + 0.5)));
  // A short stroke in the highlight's colour, then where it is from.
  const foot = h - MARGIN - FOOT + 56;
  ctx.fillStyle = p.mark;
  ctx.fillRect(rtl ? x - 96 : x, foot, 96, 10);
  const oneLine = (text: string, size: number, weight: number, y: number) => {
    ctx.font = `${weight} ${size}px ${p.font}`;
    let s = text;
    while (s.length > 1 && ctx.measureText(s).width > w - 2 * MARGIN) s = `${graphemes(s).slice(0, -2).join("").trimEnd()}…`;
    ctx.fillText(s, x, y);
  };
  ctx.fillStyle = p.ink;
  if (p.title) oneLine(p.title, 34, 700, foot + 56);
  ctx.globalAlpha = 0.75;
  if (p.author) oneLine(p.author, 30, 400, foot + 102);
  ctx.globalAlpha = 1;
  return at;
}
