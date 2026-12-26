// PDF → reflowable text with pdf.js (ported from prototypes/library.js: two-column order, drop caps,
// bold subheadings, page furniture and the fixed page-number filter).
import { ReaderError, type ExtractResult } from "../types";
import { headingIn } from "../import/text-headings";
import { saidName, saidTitle } from "../import/title";
import { cleanLetters, hindiOrder, isUsable, joiner, lettersWrong, runsLeft, wordsOf } from "./pdf-letters";
import { codeText, shapeLines, type Mark } from "./pdf-shape";
import { classifyPage } from "../ocr/scan";
import { sanitizeArticle } from "./sanitize";
import { countWords, esc, textOfHtml } from "./text";

/** `lost` counts signs that meant nothing and were left out. */
export interface Part { x: number; y: number; w: number; h: number; s: string; f: string; mono: boolean; turned: boolean; row?: Line; lost?: number }
export interface Line {
  y: number; h: number; parts: Part[]; text: string; x: number; right: number; font: string; fontShare: number; mono: boolean;
  flow?: string; colLeft?: number; colRight?: number; edge?: boolean; furniture?: boolean; sub?: boolean;
  /** What a line is when it isn't running text (pdf-shape.ts). `stop`: the paragraph above ends, though it doesn't say so. */
  as?: "code" | "row" | "verse"; mark?: Mark; stop?: boolean;
}
/** A piece of text, or the begin or end of a marked part of the page. `actual` is what the file says such a part reads. */
export interface PdfTextItem { str?: string; transform?: number[]; width?: number; height?: number; fontName?: string; type?: string; actual?: string | null }
export interface PdfPageInput { items?: PdfTextItem[]; styles?: Record<string, { fontFamily?: string }>; parts?: Part[]; box?: number[] | null }
/** "li" is a point of a list, "pre" code. Lines that stay lines are parted by "\n". */
export interface PdfBlock { t: "h" | "h3" | "p" | "li" | "pre"; s: string; mark?: Mark }

const median = (a: number[]): number => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** pdf.js text items → pieces of text with a position, size and font. Turned (vertical) text is marked.
 *  Where the file says what a marked part reads (ActualText), that counts, not the signs that are drawn there. */
export function toParts(items: PdfTextItem[] | undefined, styles?: Record<string, { fontFamily?: string }>): Part[] {
  const parts: Part[] = [], open: boolean[] = [];
  let said: { text: string; part: Part | null } | null = null;
  for (const it of items || []) {
    if (it.type?.startsWith("begin")) {
      const says = !said && isUsable(it.actual);
      if (says) said = { text: it.actual as string, part: null };
      open.push(says);
    } else if (it.type === "endMarkedContent" && open.pop()) said = null;
    if (!it.transform) continue;
    const t = it.transform, f = it.fontName || "", w = it.width || 0;
    if (said?.part) {
      // The rest of a marked part, unless it goes on in another line. Signs without a letter of their own take room, too.
      const p: Part = said.part, right = Math.max(p.x + p.w, t[4] + w);
      if (w && Math.abs(p.y - t[5]) < p.h) { p.x = Math.min(p.x, t[4]); p.w = right - p.x; }
      continue;
    }
    if (!it.str || !it.str.trim()) continue;
    const { s, lost } = cleanLetters(said ? said.text : it.str);
    const part: Part = {
      x: t[4], y: t[5], w, h: Math.abs(t[3]) || it.height || 10, s: s === "\u00ad" ? s : s.replace(/\u00ad(?=.)/g, ""), f,
      mono: !!(styles && styles[f] && styles[f].fontFamily === "monospace"), turned: Math.abs(t[1]) > Math.abs(t[0]),
    };
    if (lost) part.lost = lost;
    if (said) said.part = part;
    if (s.trim() || lost) parts.push(part);
  }
  return parts;
}

function finishLine(l: Line): void {
  l.text = wordsOf(l.parts, l.y, l.h).replace(/\s+/g, " ").trim();
  l.x = Math.min(...l.parts.map((p) => p.x));
  l.right = Math.max(...l.parts.map((p) => p.x + p.w));
  const n = new Map<string, number>();
  for (const pt of l.parts) n.set(pt.f, (n.get(pt.f) || 0) + pt.s.replace(/\s/g, "").length);
  const [font, most] = [...n].reduce((a, b) => (b[1] > a[1] ? b : a));
  const total = [...n.values()].reduce((a, b) => a + b, 0);
  l.font = font;
  l.fontShare = total ? most / total : 0;
  l.mono = l.parts.some((pt) => pt.f === font && pt.mono);
}

/** A small figure beside a line belongs to it: "m²", "H₂O", the number of a note. */
const BESIDE = /^\S{1,12}$/;
const overlaps = (small: Line, big: Line) => small.h < big.h * 0.87 && small.y - big.y < big.h * 0.7 && big.y - small.y < big.h * 0.4;
/** Pieces → lines by height on the page. */
export function toLines(parts: Part[]): Line[] {
  let lines: Line[] = [];
  // The large pieces first: they say where the line is.
  for (const p of [...parts].sort((a, b) => b.h - a.h)) {
    let line = lines.find((l) => Math.abs(l.y - p.y) < Math.max(2, p.h * 0.45));
    if (!line) { line = { y: p.y, h: p.h, parts: [], text: "", x: 0, right: 0, font: "", fontShare: 0, mono: false }; lines.push(line); }
    line.parts.push(p);
  }
  const small = lines.filter((l) => lines.some((big) => overlaps(l, big)));
  for (const l of small) {
    const over = lines.filter((big) => overlaps(l, big));
    l.parts = l.parts.sort((a, b) => a.x - b.x).filter((p) => {
      if (!BESIDE.test(p.s.trim())) return true;
      const next = (a: Part, b: Part, h: number) => { const gap = b.x - a.x - a.w; return gap > -h * 0.3 && gap < h * 0.6; };
      const at = over.find((big) => big.parts.some((q) => next(q, p, big.h))) ?? over.find((big) => big.parts.some((q) => next(p, q, big.h)));
      at?.parts.push(p);
      return !at;
    });
  }
  lines = lines.filter((l) => l.parts.length);
  lines.sort((a, b) => b.y - a.y);
  lines.forEach(finishLine);
  return lines.filter((l) => l.text);
}

interface SideRow { y: number; h: number; w: number; n: number; word: boolean; both: boolean }

/** Two-column pages: a vertical gutter in the middle that few lines cross, with column-like text on both sides. */
export function findGutter(rows: Line[], body: number): { X: number; gap: number } | null {
  if (rows.length < 8) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const r of rows) for (const p of r.parts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.w); }
  const W = maxX - minX;
  const BIN = 2;
  const n = Math.ceil(W / BIN) + 1;
  if (!(W > body * 16) || n > 5000) return null;
  const cover = new Array<number>(n).fill(0);
  for (const r of rows) {
    const hit = new Uint8Array(n);
    for (const p of r.parts) for (let b = Math.max(0, Math.floor((p.x - minX) / BIN)), e = Math.min(n - 1, Math.floor((p.x + p.w - minX) / BIN)); b <= e; b++) hit[b] = 1;
    for (let b = 0; b < n; b++) cover[b] += hit[b];
  }
  let best = -1;
  for (let b = Math.floor(n / 4); b <= Math.floor((n * 3) / 4); b++) if (best < 0 || cover[b] < cover[best]) best = b;
  if (best < 0 || cover[best] > rows.length * 0.6) return null;
  const near = cover[best] + Math.max(1, Math.floor(rows.length * 0.05));
  let lo = best;
  let hi = best;
  while (lo > 0 && cover[lo - 1] <= near) lo--;
  while (hi < n - 1 && cover[hi + 1] <= near) hi++;
  const g0 = minX + lo * BIN;
  const g1 = minX + (hi + 1) * BIN;
  const X = (g0 + g1) / 2;
  if (g1 - g0 < Math.max(body * 0.5, 4)) return null;
  const sides: Record<"L" | "R", SideRow[]> = { L: [], R: [] };
  for (const r of rows) {
    if (r.parts.some((p) => p.x < X && p.x + p.w > X)) continue;
    for (const s of ["L", "R"] as const) {
      const ps = r.parts.filter((p) => (p.x + p.w / 2 < X) === (s === "L"));
      if (ps.length) {
        sides[s].push({
          y: r.y, h: Math.max(...ps.map((p) => p.h)), w: Math.max(...ps.map((p) => p.x + p.w)) - Math.min(...ps.map((p) => p.x)),
          n: ps.reduce((a, p) => a + p.s.trim().length, 0), word: /[\p{L}\p{M}]{4}/u.test(ps.map((p) => p.s).join("")), both: ps.length < r.parts.length,
        });
      }
    }
  }
  const column = (s: "L" | "R", width: number) => {
    const a = sides[s];
    if (a.length < 4 || width < W * 0.25) return false;
    const gaps = a.slice(1).map((x, i) => a[i].y - x.y);
    return median(a.map((x) => x.w)) >= width * 0.6 && median(a.map((x) => x.n)) >= 15 && a.filter((x) => !x.word).length < a.length * 0.4 &&
      (median(gaps) <= median(a.map((x) => x.h)) * 2.5 || a.filter((x) => x.both).length >= a.length * 0.5);
  };
  return column("L", g0 - minX) && column("R", maxX - g1) && sides.L.length + sides.R.length >= 12 ? { X, gap: g1 - g0 } : null;
}

/** Reading order: each column top to bottom, left before right; lines across the gutter split the page into bands. */
export function layout(parts: Part[], body: number, depth = 0, rows: Line[] = toLines(parts)): Line[] {
  const straight = parts.filter((p) => !p.turned);
  const srows = straight.length === parts.length ? rows : toLines(straight);
  const g = depth < 2 ? findGutter(srows, body) : null;
  if (!g) return rows;
  const { X, gap } = g;
  const side = new Map<Part, string>();
  const spans: Line[] = [];
  for (const r of srows) {
    const ps = r.parts;
    const across = ps.some((p, i) => (p.x < X && p.x + p.w > X) ||
      (i > 0 && p.x >= X && ps[i - 1].x + ps[i - 1].w <= X && p.x - (ps[i - 1].x + ps[i - 1].w) < Math.min(gap * 0.75, body * 0.8)));
    if (across) spans.push(r);
    for (const p of ps) side.set(p, across ? "S" : p.x + p.w / 2 < X ? "L" : "R");
  }
  const bandOf = (y: number) => { let k = 0; while (k < spans.length && spans[k].y > y) k++; return k; };
  const out: Line[] = [];
  // Arabic, Hebrew and Urdu pages begin with the column on the right.
  const sides = runsLeft(rows.map((r) => r.text).join(" ")) ? ["R", "L"] : ["L", "R"];
  for (let k = 0; k <= spans.length; k++) {
    for (const s of sides) {
      const ps = straight.filter((p) => side.get(p) === s && bandOf(p.y) === k);
      if (ps.length) for (const l of layout(ps, body, depth + 1)) { l.flow = k + s + (l.flow ? "." + l.flow : ""); out.push(l); }
    }
    if (k < spans.length) { spans[k].flow = "s"; out.push(spans[k]); }
  }
  return out;
}

const CAP = /^["“‘'(]?\p{Lu}{1,2}$/u;
interface Cap { p: Part; quote?: Part; beside: Part[] }

/** Drop caps: one big capital set beside the first lines of a paragraph. */
export function dropCaps(parts: Part[], body: number): Cap[] {
  const caps: Cap[] = [];
  for (const p of parts) {
    if (p.h < body * 1.8 || !CAP.test(p.s.trim())) continue;
    const beside = parts.filter((q) => q !== p && Math.abs(q.h - body) <= body * 0.25 && q.x >= p.x + p.w * 0.5 &&
      q.x <= p.x + p.w + body * 3 && q.y >= p.y - body * 0.6 && q.y <= p.y + p.h);
    if (!beside.length) continue;
    const quote = parts.find((q) => q !== p && /^["“‘']$/.test(q.s.trim()) && q.h >= p.h * 0.6 && Math.abs(q.y - p.y) < p.h * 0.5 && Math.abs(q.x + q.w - p.x) < p.h * 0.5);
    caps.push({ p, quote, beside });
  }
  return caps;
}

function attachCap({ p, quote, beside }: Cap, lines: Line[], body: number): void {
  const by = lines.filter((l) => l.x >= p.x + p.w * 0.5 && l.x <= p.x + p.w + body * 3 && l.y >= p.y - body * 0.6 && l.y <= p.y + p.h);
  const top = beside.reduce((a, q) => (q.y > a.y ? q : a));
  const first = by.length ? by.reduce((a, l) => (l.y > a.y ? l : a)) : lines.find((l) => l.parts.includes(top));
  if (!first) return;
  const lead = first.parts[0];
  first.text = (quote ? quote.s.trim() : "") + p.s.trim() + (/^\s/.test(lead.s) || lead.x - (p.x + p.w) > body * 0.6 ? " " : "") + first.text;
  for (const l of by.length ? by : [first]) l.x = Math.min(l.x, (quote || p).x);
}

const ROMAN = /^(?=[ivxlc])c{0,3}(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;
/** Page numbers: "12", "- 12 -", "Page 3 of 9", "12 / 300", or a lower-case roman numeral ("xiv"). */
export function isPageNumber(t: string): boolean {
  const s = t.trim().replace(/^[-–—•·|[(\s]+|[-–—•·|\])\s]+$/g, "");
  return /^(?:(?:page|pg\.?|p\.|पृष्ठ|صفحة|第)\s*)?\p{Nd}{1,4}(?:\s*(?:of|\/)\s*\p{Nd}{1,4})?(?:\s*(?:页|頁|ページ))?$/iu.test(s) || ROMAN.test(s);
}
const BOLD = /bold|black|heavy|demi/i;
const PDFJS_FONT = /^g_d\d+_f\d+$/;
const SPAN = /(^|\.)s$/;

interface Page { parts: Part[]; box: number[] | null; rows: Line[]; lines: Line[] }

/** Pages of pdf.js text → blocks ({ t: "h" | "h3" | "p", s }). Throws ReaderError("no-article") for scanned PDFs. */
export function pdfBlocks(input: PdfPageInput[]): PdfBlock[] {
  const pages: Page[] = input.map((pg) => ({ parts: pg.parts || toParts(pg.items, pg.styles), box: pg.box || null, rows: [], lines: [] }));
  const pieces = pages.flatMap((pg) => pg.parts);
  const size0 = median(pieces.filter((p) => p.s.trim().length > 40).map((p) => p.h)) || median(pieces.map((p) => p.h)) || 10;
  for (const pg of pages) {
    const caps = dropCaps(pg.parts, size0);
    const taken = new Set(caps.flatMap((c) => (c.quote ? [c.p, c.quote] : [c.p])));
    const parts = taken.size ? pg.parts.filter((p) => !taken.has(p)) : pg.parts;
    pg.rows = toLines(parts);
    pg.lines = layout(parts, size0, 0, pg.rows);
    for (const c of caps) attachCap(c, pg.lines, size0);
    for (const l of pg.lines) l.flow = l.flow || "";
  }
  const allLines = pages.flatMap((pg) => pg.lines);
  if (!allLines.length) {
    throw new ReaderError("no-article", "This PDF has no selectable text. It’s probably scanned pages, which need text recognition (OCR).");
  }
  const set = [...new Set([...allLines, ...pages.flatMap((pg) => pg.rows)])], right = hindiOrder(allLines.map((l) => l.text)), join = joiner(allLines.map((l) => l.text));
  // A text that runs from the right is looked at in a mirror: "short", "indented" and "column" mean the same then.
  const mirrored = runsLeft(allLines.map((l) => l.text).join(" "));
  for (const l of set) { l.text = right(l.text); if (mirrored) [l.x, l.right] = [-l.right, -l.x]; }
  const body = median(allLines.filter((l) => l.text.length > 40).map((l) => l.h)) || median(allLines.map((l) => l.h));
  const gaps: number[] = [];
  for (const pg of pages) for (let i = 1; i < pg.lines.length; i++) {
    const a = pg.lines[i - 1];
    const b = pg.lines[i];
    const g = a.y - b.y;
    if (a.flow === b.flow && g > 0 && Math.abs(b.h - body) < 1) gaps.push(g);
  }
  const lineGap = median(gaps) || body * 1.3;
  const flatLines = allLines.filter((l) => !l.flow);
  const left = median((flatLines.length ? flatLines : allLines).filter((l) => Math.abs(l.h - body) < 1).map((l) => l.x));
  for (const pg of pages) {
    const cols = new Map<string, Line[]>();
    for (const l of pg.lines) if (l.flow) { if (!cols.has(l.flow)) cols.set(l.flow, []); cols.get(l.flow)!.push(l); }
    for (const ls of cols.values()) {
      const x = median(ls.filter((l) => Math.abs(l.h - body) < 1).map((l) => l.x)) || median(ls.map((l) => l.x));
      const right = Math.max(...ls.map((l) => l.right));
      for (const l of ls) { l.colLeft = x; l.colRight = right; }
    }
  }

  // Page furniture: page numbers (top or bottom two rows, no bigger than body text, in the margin or repeated),
  // and running headers/footers: the same words at the same height on many pages, or on pages that follow each other.
  const norm = (t: string) => t.toLowerCase().replace(/\p{Nd}+/gu, "#").trim();
  const places = new Map<string, { page: number; y: number }[]>();
  pages.forEach((pg, page) => {
    pg.rows.forEach((r, i) => { r.edge = i < 2 || i >= pg.rows.length - 2; for (const p of r.parts) p.row = r; });
    for (const l of pg.lines) l.edge = l.parts.some((p) => p.row && p.row.edge);
    for (const l of new Set([...pg.rows, ...pg.lines])) if (l.edge) { const t = norm(l.text), at = places.get(t); if (at) at.push({ page, y: l.y }); else places.set(t, [{ page, y: l.y }]); }
  });
  const inMargin = (l: Line, box: number[] | null) => !box || l.y > box[3] - (box[3] - box[1]) * 0.1 || l.y < box[1] + (box[3] - box[1]) * 0.1;
  const headings = new Set(allLines.filter((l) => l.h > body * 1.22 && /\p{L}{2}/u.test(l.text)).map((l) => norm(l.text)));
  /** A height in the margin where heads stand: other words come back there, too. */
  const headAt = (l: Line, t: string) => [...places].some(([words, at]) => words !== t && at.length > 2 && at.filter((o) => Math.abs(o.y - l.y) < 3).length > 2);
  const repeated = (l: Line, pg: Page) => {
    const t = norm(l.text), all = places.get(t) ?? [], here = pages.indexOf(pg), margin = !!pg.box && inMargin(l, pg.box);
    const same = new Set(all.filter((o) => Math.abs(o.y - l.y) < 3).map((o) => o.page)), many = pages.length * 0.3;
    if (pages.length < 5) return margin && pages.length > 1 && same.size === pages.length;
    if (same.size > many || (inMargin(l, pg.box) && new Set(all.map((o) => o.page)).size > many)) return true;
    // The name of the chapter stands on its own pages only, often on every other one, and may come just twice.
    if (!margin) return false;
    if (headings.has(t) && l.h <= body * 1.05) return true;
    const inStep = Math.max(...[1, 2].map((step) => { let n = 1; for (const way of [-step, step]) for (let k = here + way; same.has(k); k += way) n++; return n; }));
    return inStep > 2 || (inStep === 2 && l.h <= body * 1.05 && headAt(l, t));
  };
  const isFurniture = (l: Line, pg: Page) => !!l.edge && (isPageNumber(l.text) ? l.h <= body * 1.15 && (inMargin(l, pg.box) || repeated(l, pg)) :
    l.h <= body * 1.22 && !ROMAN.test(l.text.trim().toLowerCase()) && repeated(l, pg));
  for (const pg of pages) for (const r of pg.rows) r.furniture = isFurniture(r, pg);
  const dropped = (l: Line, pg: Page) => isFurniture(l, pg) || l.parts.every((p) => p.row && p.row.furniture);

  function markSubheads(lines: Line[], pageRight: number, box: number[] | null): void {
    const chars = new Map<string, number>();
    for (const l of lines) if (Math.abs(l.h - body) <= body * 0.15) for (const p of l.parts) chars.set(p.f, (chars.get(p.f) || 0) + p.s.trim().length);
    let bodyFont: string | null = null;
    let most = 0;
    for (const [f, c] of chars) if (c > most) { most = c; bodyFont = f; }
    if (!bodyFont) return;
    const strong = (l: Line) => l.font !== bodyFont && !l.mono && l.fontShare >= 0.9 && Math.abs(l.h - body) <= body * 0.15 && (BOLD.test(l.font) || PDFJS_FONT.test(l.font)) &&
      !(l.edge && box && inMargin(l, box)) && !/^((fig(ure)?|table|chart|plate|exhibit)\.?\s*\d|(photo|image|source|credit|note)s?\s*:)/i.test(l.text);
    for (let i = 0; i < lines.length;) {
      const a = lines[i];
      if (!strong(a)) { i++; continue; }
      let j = i;
      while (j + 1 < lines.length && j - i < 3 && strong(lines[j + 1]) && lines[j + 1].font === a.font && lines[j + 1].flow === a.flow &&
        lines[j].y - lines[j + 1].y > 0 && lines[j].y - lines[j + 1].y <= lineGap * 1.3) j++;
      const z = lines[j];
      const prev = lines[i - 1];
      const next = lines[j + 1];
      const text = lines.slice(i, j + 1).map((l) => l.text).join(" ");
      const above = !prev || prev.flow !== a.flow || prev.y - a.y > lineGap * 1.3;
      const below = !next || next.flow !== z.flow || z.y - next.y > lineGap * 1.15;
      const short = z.right < (z.colRight ?? pageRight) - body * 2;
      if (j - i < 3 && text.length <= 160 && /^[\p{Lu}\p{Lo}\p{Nd}]/u.test(text) && /\p{L}[\p{L}\p{M}]/u.test(text) && !/[.,;:।。،؛]$/.test(text) && above && below && short) {
        for (let x = i; x <= j; x++) lines[x].sub = true;
      }
      i = j + 1;
    }
  }

  let mono = 0, chars = 0;
  for (const l of allLines) { chars += l.text.length; if (l.mono) mono += l.text.length; }
  const allMono = mono > chars * 0.5;
  const blocks: PdfBlock[] = [];
  let cur: PdfBlock | null = null;
  let tail = "";
  let prevLine: Line | null = null;
  let prevPage = -1;
  let code: Line[] = [];
  /** The line the point of a list began with, how far in from the margin of its page or column, and where that ended. */
  let point: Line | null = null;
  let pointIn = 0, pointFar = 0;
  /** Signs of one list: letters, figures or bullets. A list of (a), (b) says nothing of the numbered clause after it. */
  const sameKind = (a: Mark, b: Mark) => !!a.letter === !!b.letter && /\d/.test(a.sign) === /\d/.test(b.sign);
  /** A point of the list being read whose next line hung under its words. */
  let hung: Line | null = null;
  const flush = () => {
    if (code.length) {
      // A lone sign or the figures beside a chart are set in the letters of code too, but are no code.
      const s = codeText(code, lineGap), is = s.trim().length >= 8 && /\p{L}{2}|[{}=();]/u.test(s);
      blocks.push(is ? { t: "pre", s } : { t: "p", s: code.map((l) => l.text).join(" ") });
      code = [];
    }
    if (cur) blocks.push(cur);
    cur = null;
  };
  /** The last line of the page before. */
  let foot: Line | undefined;
  pages.forEach((pg, pi) => {
    const pageRight = Math.max(...pg.lines.map((l) => l.right));
    // A page with nothing but short lines (a poem) still ends where the margin on the other side begins.
    const box = pg.box, start = Math.min(...pg.lines.map((l) => l.x)), side = box ? start - (mirrored ? -box[2] : box[0]) : 0;
    const far = box && pageRight - start < (box[2] - box[0]) / 2 ? (mirrored ? -box[0] : box[2]) - side : pageRight;
    const lines = pg.lines.filter((l) => !dropped(l, pg));
    markSubheads(lines, pageRight, pg.box);
    shapeLines(lines, { body, lineGap, allMono, before: foot }, far);
    // How far it reaches counts against its own page, not against the next one.
    foot = lines.length ? { ...lines.at(-1)!, colRight: lines.at(-1)!.colRight ?? pageRight } : undefined;
    // Margins differ from page to page in a book, so a place is measured from where its own page or column begins.
    const from = new Map<string, number>();
    for (const l of lines) from.set(l.flow!, Math.min(l.x, from.get(l.flow!) ?? l.x));
    lines.forEach((l) => {
      const t = l.mark ? l.mark.rest : l.text;
      const samePage = pi === prevPage && !!prevLine;
      const sameFlow = samePage && prevLine!.flow === l.flow;
      const was = prevLine;
      prevLine = l;
      prevPage = pi;
      if (l.as === "code") { if (cur || (code.length && sameFlow && code.at(-1)!.y - l.y > lineGap * 3)) flush(); code.push(l); return; }
      if (code.length) flush();
      if (!l.as && !l.mark && ((l.h > body * 1.22 && t.length < 140) || l.sub)) {
        flush();
        hung = null;
        const kind = l.sub ? "h3" : "h";
        const last = blocks[blocks.length - 1];
        if (last && last.t === kind && sameFlow && (l.sub ? was!.sub : was!.y - l.y < l.h * 1.8)) last.s = join(last.s, t);
        else blocks.push({ t: kind, s: t });
        return;
      }
      const gap = sameFlow ? was!.y - l.y : 0;
      const endedSentence = !!cur && /[.!?:…।॥։۔؟。！？：”"’')\]»«›」』）|]$/.test(tail);
      const shortPrev = !!was && was.right < (was.colRight ?? pageRight) - body * 3;
      const indented = l.x > (l.colLeft ?? left) + body * 0.8;
      const spanGap = samePage && !sameFlow && (SPAN.test(was!.flow || "") || SPAN.test(l.flow || "")) && was!.y - l.y > lineGap * 1.45;
      const lined = l.as === "row" || l.as === "verse", goesOn = !!cur && !!was && was.as === l.as;
      const follows = (a: Line, b: Line) => a.y > b.y && a.y - b.y <= lineGap * 1.45;
      if (point && was === point && !l.mark && sameFlow && l.x > point.x + body * 0.5) hung = point;
      // An indented first line that begins with a number or a dash: the rest stands further out than the sign. It is one
      // paragraph, with its sign, unless that first line ended a sentence or had room for the next word.
      // The rest may stand at the top of the next page. Between columns a margin can't be told: a column may hold one line.
      // Nor can it on a page that holds nothing but the rest of an indented list, so a list whose points hang is left whole.
      const into = l.x - from.get(l.flow!)!;
      const indentedSign = cur?.t === "li" && !!point && was === point && !l.mark && (sameFlow ? follows(point, l) : !point.flow && !l.flow && !(hung && Math.abs(hung.x - point.x) < body * 0.5 && sameKind(hung.mark!, point.mark!))) && Math.abs(l.h - point.h) < body * 0.1 && into < pointIn - body * 0.3 && !endedSentence &&
        point.right + (l.right - l.x) * (/^\S+/.exec(l.text)![0].length / l.text.length) + body >= (point.colRight ?? pointFar);
      if (indentedSign) { cur = { t: "p", s: `${point!.mark!.sign} ${cur!.s}` }; point = hung = null; }
      // A point ends where a line stands further out than its sign, or under the sign after a sentence or a line that
      // stops far short.
      const pastPoint = cur?.t === "li" && !!point && !l.mark && sameFlow && (l.x < point.x - body * 0.3 ||
        (l.x < point.x + body * 0.4 && (endedSentence || was!.right < (was!.colRight ?? far) - body * 12)));
      const newPara = !cur || !!l.mark || pastPoint || (l.as === "row" ? !goesOn || gap > lineGap * 3 : was?.as === "row") || (sameFlow && gap > lineGap * 1.45) || spanGap ||
        (l.as === "verse" || was?.as === "verse" ? sameFlow && !goesOn : l.stop || (endedSentence && (shortPrev || indented)) || (!sameFlow && endedSentence && indented));
      if (newPara) { flush(); cur = l.mark ? { t: "li", s: t, mark: l.mark } : { t: "p", s: t }; point = l.mark ? l : null; pointIn = into; pointFar = far; if (!l.mark) hung = null; }
      else cur!.s = lined && goesOn ? `${cur!.s}\n${t}` : join(cur!.s, t);
      tail = t;
    });
  });
  flush();
  return blocks;
}

/** "pdf:<name>:<size>": lower-case name without a browser's " (1)" copy number, and the size in bytes. */
export function pdfSourceKey(file: { name: string; size: number }): string {
  return `pdf:${String(file.name || "").trim().toLowerCase().replace(/\s*\(\d+\)(?=\.pdf$)/, "")}:${file.size}`;
}

/** The words of a title without signs and spaces, to see whether two say the same. */
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Blocks → HTML; a first heading that repeats the title is dropped. */
export function blocksToHtml(blocks: PdfBlock[], title: string): string {
  const bs = blocks[0] && blocks[0].t === "h" && bare(title) && bare(blocks[0].s) === bare(title) ? blocks.slice(1) : blocks, out: string[] = [];
  // Lines that stay lines. The space keeps the words on both sides apart where only the words count.
  const p = (s: string) => `<p>${esc(s).replace(/\n/g, "<br> ")}</p>`;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.t === "h") out.push(`<h2>${esc(b.s)}</h2>`);
    else if (b.t === "h3") out.push(`<h3>${esc(b.s)}</h3>`);
    else if (b.t === "pre") out.push(`<pre>${esc(b.s)}</pre>`);
    else if (b.t === "p") out.push(p(b.s));
    else {
      const run: PdfBlock[] = [];
      while (bs[i]?.t === "li") run.push(bs[i++]);
      i--;
      let list: { m: Mark; items: string[] } | null = null;
      const close = () => { if (list) { const { n, letter } = list.m; out.push(n ? `<ol${letter ? ' type="a"' : ""}${n > 1 ? ` start="${n}"` : ""}>${list.items.join("")}</ol>` : `<ul>${list.items.join("")}</ul>`); list = null; } };
      for (const it of run) {
        const m = it.mark!, now: { m: Mark; items: string[] } | null = list;
        // A number alone, with nothing before or after it that counts on, is only the beginning of a paragraph.
        if (m.n && !run.some((o) => o.mark!.letter === m.letter && Math.abs(o.mark!.n - m.n) === 1 && o.mark!.n)) { close(); out.push(p(`${m.sign} ${it.s}`)); continue; }
        if (!now || !!now.m.n !== !!m.n || now.m.letter !== m.letter || (m.n && m.n !== now.m.n + now.items.length)) { close(); list = { m, items: [] }; }
        list!.items.push(`<li>${esc(it.s)}</li>`);
      }
      close();
    }
  }
  return out.join("\n");
}

/** What programs write when nobody said a title or a name, beside what every kind of file has (import/title.ts). */
const NOBODY = /^\(?(anonymous|unspecified|unknown)\)?$/i;
const said = (v: unknown) => { const s = typeof v === "string" ? v.trim() : ""; return NOBODY.test(s) ? "" : s; };

/** The line in large letters on the first page: what the text is called when the file doesn't say. */
export function titleOnPage(parts: Part[], body: number, later: Part[][] = []): string {
  // A large first letter of a paragraph is no title, and would take its line with it.
  const lines = toLines(parts.filter((p) => !p.turned && !(p.h >= body * 1.8 && CAP.test(p.s.trim()))));
  const word = (l: Line) => (l.text.match(/\p{L}/gu)?.length ?? 0) > 2;
  const size = Math.max(0, ...lines.filter(word).map((l) => l.h));
  if (size < body * 1.3) return "";
  // Large lines of the same size on later pages are chapter headings: the first of them isn't the name of the book.
  let i = lines.findIndex((l) => word(l) && l.h > size - 0.5), title = lines[i].text;
  for (; lines[i + 1] && Math.abs(lines[i + 1].h - size) < 0.5 && lines[i].y - lines[i + 1].y < size * 1.8; i++) title += ` ${lines[i + 1].text}`;
  // Lines of the same size further on are headings of chapters: the first of them isn't the name of the whole book.
  const same = (h: number, text: string) => Math.abs(h - size) < 0.5 && (text.match(/\p{L}/gu)?.length ?? 0) > 2;
  if (lines.slice(i + 1).some((l) => same(l.h, l.text)) || later.some((page) => page.some((p) => !p.turned && same(p.h, p.s)))) return "";
  // The signs of a page may be in the order they are drawn, so the title is put right the same way the text is.
  title = hindiOrder(lines.map((l) => l.text))(title).replace(/[⁰¹²³⁴-⁹]+$/u, "");
  const chapter = headingIn(title);
  return title.length > 160 || (chapter && (chapter.sure || chapter.n > 0)) ? "" : title;
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;
export function loadPdfJs(): Promise<PdfJs> {
  // The worker is pdf.js's own with one line more, made by scripts/pdf-worker.mjs.
  pdfjsPromise ||= Promise.all([import("pdfjs-dist"), import("virtual:pdf-worker")]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  }).catch((e) => { pdfjsPromise = null; throw e; });
  return pdfjsPromise;
}

/** How every PDF is opened. Without pdf.js's decoders (scripts/engines.mjs) many scans come out blank, with no error. */
export const PDF_OPTIONS = { isEvalSupported: false, enableXfa: false, wasmUrl: "/pdfjs/wasm/" };

/** Longer PDFs are cut here (with a note), so one huge file can't exhaust the tab's memory or the library's storage. */
export const MAX_PDF_PAGES = 2000;

/** Reads a PDF in the browser and turns it into reflowable text. `pages` tells the caller whether it's book-length. */
export async function pdfToResult(file: File, onProgress?: (done: number, total: number) => void): Promise<ExtractResult & { sourceKey: string; pages: number }> {
  const pdfjs = await loadPdfJs();
  // isEvalSupported is gone from pdf.js 6 (it no longer uses eval); it is still passed for older builds.
  const params = { ...PDF_OPTIONS, data: new Uint8Array(await file.arrayBuffer()) };
  const task = pdfjs.getDocument(params);
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
  } catch (e) {
    const name = (e as { name?: string })?.name || "";
    if (name === "PasswordException") throw new ReaderError("no-article", "This PDF is password-protected. Open it, save an unprotected copy, and add that.");
    throw new ReaderError("no-article", "Couldn’t read this PDF. The file may be damaged.");
  }
  try {
    const meta = await pdf.getMetadata().catch(() => null);
    const pages: PdfPageInput[] = [];
    const total = pdf.numPages;
    const read = Math.min(total, MAX_PDF_PAGES);
    for (let p = 1; p <= read; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent({ includeMarkedContent: true });
      pages.push({ parts: toParts(tc.items as PdfTextItem[], tc.styles as Record<string, { fontFamily?: string }>), box: page.view });
      try { page.cleanup(); } catch { /* freeing the page's memory is only an optimisation */ }
      onProgress?.(p, read);
      if (p % 10 === 0) await new Promise((r) => setTimeout(r));
    }
    // Putting a long book together takes a moment, and so does what follows: the page answers in between.
    await new Promise((r) => setTimeout(r));
    // Pages with hardly any letters may be pictures of pages, which can be read on the device (lib/ocr).
    let pictures = false;
    for (let p = 1; p <= read && !pictures; p++) {
      if (pages[p - 1].parts!.reduce((n, part) => n + part.s.trim().length, 0) >= 25) continue;
      // A page that can't be looked into is left as it is.
      try { pictures = (await classifyPage(await pdf.getPage(p), pdfjs.OPS as unknown as Record<string, number>)).kind === "scan"; } catch { /* no picture to speak of */ }
    }
    // A PDF that is pictures throughout has no text yet: it comes in empty and is read from the reader.
    let blocks: PdfBlock[] = [];
    try { blocks = pdfBlocks(pages); } catch (e) { if (!pictures) throw e; }
    const lost = pages.reduce((n, pg) => n + pg.parts!.reduce((a, p) => a + (p.lost ?? 0), 0), 0);
    const info = ((meta && meta.info) || {}) as { Title?: string; Author?: string; CreationDate?: string };
    const metaTitle = saidTitle(said(info.Title));
    const body = median(pages.slice(0, 5).flatMap((pg) => pg.parts!).map((p) => p.h));
    const onPage = metaTitle.length > 2 ? "" : titleOnPage(pages[0]?.parts ?? [], body, pages.slice(1).map((pg) => pg.parts!));
    const title = (metaTitle.length > 2 ? metaTitle : onPage || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim()).slice(0, 160) || "Untitled PDF";
    await new Promise((r) => setTimeout(r));
    const html = sanitizeArticle(blocksToHtml(blocks, title));
    const text = textOfHtml(html);
    if (!pictures && (!blocks.length || !text.trim())) throw new ReaderError("no-article", "No readable text came out of this PDF. It may be scanned pages or images, which need text recognition (OCR).");
    return {
      title,
      author: saidName(said(info.Author)),
      siteName: file.name,
      published: pdfDate(info.CreationDate),
      url: "",
      html,
      text,
      words: countWords(text),
      leadImage: "",
      previewOnly: false,
      extractor: pictures || lettersWrong(text, lost) ? "pdf-scan" : "pdf",
      notes: [
        ...(pictures ? ["Some or all of these pages are pictures. Paperdesk can read them on this device: open the item and choose “Read the pages”."] : []),
        ...(lettersWrong(text, lost) ? ["Some letters in this PDF came out wrong."] : []),
        ...(total > read ? [`This PDF has ${total} pages; only the first ${read} were imported.`] : []),
      ],
      sourceKey: pdfSourceKey(file),
      pages: total,
    };
  } finally {
    void task.destroy();
  }
}

/** PDF dates look like "D:20240131120000Z". */
function pdfDate(v: unknown): string {
  const m = typeof v === "string" ? v.match(/^D:(\d{4})(\d{2})?(\d{2})?/) : null;
  if (!m) return "";
  return [m[1], m[2], m[3]].filter(Boolean).join("-");
}
