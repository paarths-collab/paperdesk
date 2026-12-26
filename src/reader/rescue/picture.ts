// The shapes of a drawing as paths, used on screen (Diagram.tsx) and on the canvas behind "Save picture", so what is
// saved is what was seen. The picture is made on this device, with the typeface and colours of the page.
import { downloadBlob } from "../../ui/download";
import { wrap, type Look, type Plan, type Point, type Rect } from "./diagram";

const n = (v: number) => Math.round(v * 10) / 10;
/** A line with soft corners. */
export function pathOf(points: readonly Point[], round: number): string {
  return points.map(([x, y], i) => {
    const a = points[i - 1], b = points[i + 1];
    if (!a) return `M${n(x)} ${n(y)}`;
    if (!b) return `L${n(x)} ${n(y)}`;
    const r = Math.min(round, (Math.abs(x - a[0]) + Math.abs(y - a[1])) / 2, (Math.abs(b[0] - x) + Math.abs(b[1] - y)) / 2);
    return `L${n(x - Math.sign(x - a[0]) * r)} ${n(y - Math.sign(y - a[1]) * r)}Q${n(x)} ${n(y)} ${n(x + Math.sign(b[0] - x) * r)} ${n(y + Math.sign(b[1] - y) * r)}`;
  }).join("");
}
/** The two strokes of an arrowhead at the end of a line. */
export function headOf(points: readonly Point[], size: number): string {
  const [x2, y2] = points[points.length - 1], [x1, y1] = points[points.length - 2], dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1), s = size * 0.36, x = x2 - dx * 1.5, y = y2 - dy * 1.5;
  return `M${n(x - (dx + dy) * s)} ${n(y - (dx + dy) * s)}L${n(x)} ${n(y)}L${n(x - (dx - dy) * s)} ${n(y - (dy - dx) * s)}`;
}
export function rectOf({ x, y, w, h }: Rect, round: number): string {
  const r = Math.min(round, w / 2, h / 2), turn = (a: number, b: number) => `a${n(r)} ${n(r)} 0 0 1 ${n(a)} ${n(b)}`;
  return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}${turn(r, r)}v${n(h - 2 * r)}${turn(-r, r)}h${n(2 * r - w)}${turn(-r, -r)}v${n(2 * r - h)}${turn(r, -r)}z`;
}

const COLOURS = { page: "--surface", ink: "--ink", muted: "--muted", accent: "--accent", box: "--bg", line: "--line", main: "--accent-soft", edge: "--accent-line" } as const;
export type Colours = Record<keyof typeof COLOURS, string>;
/** The page's colours as they come out in this element (a canvas can't read variables). */
function coloursOf(el: HTMLElement): Colours {
  const probe = document.createElement("i");
  el.append(probe);
  const out = Object.fromEntries(Object.entries(COLOURS).map(([k, name]) => { probe.style.color = `var(${name})`; return [k, getComputedStyle(probe).color]; }));
  probe.remove();
  return out as Colours;
}

type Pen = Pick<CanvasRenderingContext2D, "fillStyle" | "strokeStyle" | "lineWidth" | "lineCap" | "lineJoin" | "font" | "textAlign" | "direction" | "fillRect" | "fill" | "stroke" | "fillText" | "translate">;
/** Begins with a letter of a script written from right to left. */
const LEFTWARDS = /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
/** Writes a line in its own direction, so its full stop is at its end. */
const writeLine = (pen: Pen, text: string, x: number, y: number) => { pen.direction = LEFTWARDS.test(text) ? "rtl" : "ltr"; pen.fillText(text, x, y); };
/** Paints a plan where the pen is. */
export function paint(pen: Pen, plan: Plan, family: string, c: Colours): void {
  const { size } = plan, soft = size * 0.7;
  const write = (text: string, x: number, y: number, px: number, bold: boolean, colour: string, middle: boolean) => {
    pen.fillStyle = colour; pen.font = `${bold ? 600 : 400} ${px}px ${family}`; pen.textAlign = middle ? "center" : "left"; writeLine(pen, text, x, y);
  };
  pen.lineCap = pen.lineJoin = "round";
  for (const l of plan.lines) {
    pen.strokeStyle = c.muted; pen.lineWidth = 1.5;
    pen.stroke(new Path2D(pathOf(l.points, soft)));
    if (l.head) pen.stroke(new Path2D(headOf(l.points, size)));
    if (l.plate) { pen.fillStyle = c.page; pen.fill(new Path2D(rectOf(l.plate, 4))); }
    for (const w of l.words) write(w.text, w.x, w.y, w.size, w.bold, c[w.tone], w.middle);
  }
  for (const b of plan.boxes) {
    if (b.look !== "bare") {
      const shape = new Path2D(rectOf(b, soft));
      pen.fillStyle = b.look === "main" ? c.main : c.box; pen.fill(shape);
      pen.strokeStyle = b.look === "main" ? c.edge : c.line; pen.lineWidth = 1.25; pen.stroke(shape);
    }
    for (const w of b.words) write(w.text, w.x, w.y, w.size, w.bold, c[w.tone], w.middle);
  }
  for (const m of plan.marks) {
    pen.fillStyle = m.text ? c.main : c.accent; pen.fill(new Path2D(rectOf({ x: m.x - m.r, y: m.y - m.r, w: m.r * 2, h: m.r * 2 }, m.r)));
    if (m.text) write(m.text, m.x, m.y + size * 0.29, size * 0.84, true, c.ink, true);
  }
}

/** How sharp a picture of this size can be: as sharp as the screen, at least twice its size, unless that is more than a phone's browser can hold (it would come out empty). */
export const sharpness = (width: number, height: number, screen: number): number => Math.min(Math.max(2, screen), Math.sqrt(16_000_000 / (width * height)), 16_000 / Math.max(width, height));

/** Saves a drawing as a picture (PNG), with its title above it and, below, where it comes from. `name` is for the file. False when this browser can't make one. */
export async function savePicture(el: HTMLElement, plan: Plan, look: Look, { title, credit, name }: { title: string; credit: string; name: string }): Promise<boolean> {
  const family = getComputedStyle(el).fontFamily, c = coloursOf(el), edge = look.size * 2;
  const head = wrap(title, plan.width, look.size * 1.2, true, look.measure), foot = wrap(credit, plan.width, look.size * 0.84, false, look.measure);
  const above = head.length ? head.length * look.size * 1.6 + look.size : 0, below = foot.length ? foot.length * look.size * 1.2 + look.size * 1.2 : 0;
  const canvas = document.createElement("canvas"), pen = canvas.getContext("2d");
  if (!pen) return false;
  const width = plan.width + 2 * edge, height = plan.height + above + below + 2 * edge, scale = sharpness(width, height, window.devicePixelRatio || 1);
  canvas.width = Math.floor(width * scale); canvas.height = Math.floor(height * scale);
  pen.scale(scale, scale);
  pen.fillStyle = c.page; pen.fillRect(0, 0, width, height);
  pen.translate(edge, edge);
  pen.textAlign = "left"; pen.fillStyle = c.ink; pen.font = `600 ${look.size * 1.2}px ${family}`;
  head.forEach((t, i) => writeLine(pen, t, 0, look.size * (1.2 + i * 1.6)));
  pen.translate(0, above);
  paint(pen, plan, family, c);
  pen.translate(0, plan.height + look.size * 1.2);
  pen.textAlign = "left"; pen.fillStyle = c.muted; pen.font = `400 ${look.size * 0.84}px ${family}`;
  foot.forEach((t, i) => writeLine(pen, t, 0, look.size * (0.84 + i * 1.2)));
  const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done, "image/png"); });
  if (!blob) return false;
  downloadBlob(blob, `${fileName(name)}.png`);
  return true;
}
/** A title as the name of a file: letters and numbers of any script, the rest as dashes. */
export const fileName = (title: string): string => title.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "drawing";
