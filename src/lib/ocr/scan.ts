// What kind of page is this? A scan has no letters of its own, only a picture of them; some scans carry a hidden layer of
// text; some PDFs have letters that can't be used. Only the first kind and the last are worth reading again.
import type { PDFPageProxy } from "pdfjs-dist";

export type PageKind = "text" | "scan" | "scan-with-text-layer" | "text-unreadable" | "empty";
export interface PageInfo { kind: PageKind; dpi: number }

/** Words can't begin with a combining mark: a sign of text saved in the order it was drawn (common in Hindi PDFs). */
export function brokenShare(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  return words.filter((w) => /^\p{M}/u.test(w)).length / (words.length || 1);
}

/** The judgement, apart from pdf.js. `cover` is the share of the page under pictures; `hidden`/`shown` count letters. */
export function judgePage({ text, cover, hidden, shown }: { text: string; cover: number; hidden: number; shown: number }): PageKind {
  const chars = text.replace(/\s/g, "").length;
  if (chars < 25) return cover > 0.5 ? "scan" : "empty";
  if (hidden > shown && cover > 0.5) return "scan-with-text-layer";
  const junk = (text.match(/[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000E-\u001F]/g) || []).length;
  return junk / chars > 0.2 || brokenShare(text) > 0.01 ? "text-unreadable" : "text";
}

type Matrix = number[];
const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

export async function classifyPage(page: PDFPageProxy, OPS: Record<string, number>): Promise<PageInfo> {
  const [x0, y0, x1, y1] = page.view, pageArea = (x1 - x0) * (y1 - y0);
  const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str + (i.hasEOL ? " " : "") : "")).join("");
  const list = await page.getOperatorList();
  let ctm: Matrix = [1, 0, 0, 1, 0, 0], mode = 0, area = 0, dpi = 0, hidden = 0, shown = 0;
  const stack: [Matrix, number][] = [];
  // An image fills the unit square of the current matrix.
  const image = (w: number) => {
    const dw = Math.hypot(ctm[0], ctm[1]), dh = Math.hypot(ctm[2], ctm[3]);
    area += Math.min(dw * dh, pageArea);
    if (dw * dh > 0.02 * pageArea && w) dpi = Math.max(dpi, w / (dw / 72));
  };
  for (let i = 0; i < list.fnArray.length; i++) {
    const a = list.argsArray[i];
    switch (list.fnArray[i]) {
      case OPS.save: stack.push([ctm, mode]); break;
      case OPS.paintFormXObjectBegin: stack.push([ctm, mode]); if (a[0]) ctm = times(ctm, a[0]); break;
      case OPS.restore: case OPS.paintFormXObjectEnd: { const s = stack.pop(); if (s) [ctm, mode] = s; break; }
      case OPS.transform: ctm = times(ctm, a as number[]); break;
      case OPS.setTextRenderingMode: mode = a[0]; break;
      case OPS.showText: { const n = (a[0] as unknown[]).filter((g) => g && typeof g === "object").length; if (mode === 3 || mode === 7) hidden += n; else shown += n; break; }
      case OPS.paintImageXObject: image(a[1]); break;
      case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: image(a[0]?.width); break;
    }
  }
  return { kind: judgePage({ text, cover: Math.min(1, area / pageArea), hidden, shown }), dpi: Math.round(dpi) };
}

export const needsReading = (kind: PageKind) => kind === "scan" || kind === "text-unreadable";
