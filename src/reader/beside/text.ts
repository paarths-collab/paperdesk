// The words of the side text as offsets, the same ones the reader counts in: highlights are places in that text.
import { sanitizeArticle } from "../../lib/extract/index";
import type { Doc, Highlight } from "../../lib/types";
import { esc } from "../kit";
import { inParts } from "../parts";

/** The item as the reader draws it, so that places count the same on both sides. */
export function itemHtml(doc: Pick<Doc, "html" | "text">): string {
  if (doc.html) return inParts(sanitizeArticle(doc.html));
  return inParts(doc.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join(""));
}

export interface TextIndex { text: string; rangeAt(start: number, end: number): Range | null; offsetOf(node: Node, offset: number): number }

export function indexOf(root: HTMLElement): TextIndex {
  const nodes: Text[] = [], ends: number[] = [], walk = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let n; (n = walk.nextNode() as Text | null);) { nodes.push(n); text += n.data; ends.push(text.length); }
  /** The first node that ends after `at` (or at it, for where a range stops). */
  const find = (at: number, closing: boolean) => {
    let lo = 0, hi = nodes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (closing ? ends[mid] >= at : ends[mid] > at) hi = mid; else lo = mid + 1; }
    return lo;
  };
  return {
    text,
    rangeAt(start, end) {
      const a = find(start, false), b = find(end, true);
      if (a >= nodes.length || b >= nodes.length || end < start) return null;
      const r = root.ownerDocument.createRange();
      r.setStart(nodes[a], start - (ends[a] - nodes[a].length));
      r.setEnd(nodes[b], end - (ends[b] - nodes[b].length));
      return r;
    },
    offsetOf(node, offset) {
      const r = root.ownerDocument.createRange();
      r.setStart(root, 0);
      r.setEnd(node, offset);
      return r.toString().length;
    },
  };
}

/** Where a highlight's words are now: at its own offsets, else where they are with the same words around them. */
export function locate(text: string, h: Pick<Highlight, "start" | "end" | "text" | "prefix" | "suffix">): [number, number] | null {
  if (text.slice(h.start, h.end) === h.text) return [h.start, h.end];
  if (!h.text) return null;
  let best = -1, score = -1;
  for (let i = text.indexOf(h.text); i !== -1; i = text.indexOf(h.text, i + 1)) {
    const before = text.slice(Math.max(0, i - (h.prefix || "").length), i), after = text.slice(i + h.text.length, i + h.text.length + (h.suffix || "").length);
    let s = 0;
    while (s < before.length && before[before.length - 1 - s] === h.prefix[h.prefix.length - 1 - s]) s++;
    let t = 0;
    while (t < after.length && after[t] === h.suffix[t]) t++;
    if (s + t > score) { best = i; score = s + t; }
  }
  return best < 0 ? null : [best, best + h.text.length];
}

/** The place for a selection, as a highlight keeps it. Null when it holds no words. */
export function anchorFrom(root: HTMLElement, x: TextIndex, range: Range): Pick<Highlight, "start" | "end" | "text" | "words" | "prefix" | "suffix" | "section"> | null {
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  let start = x.offsetOf(range.startContainer, range.startOffset), end = x.offsetOf(range.endContainer, range.endOffset);
  while (start < end && /\s/.test(x.text[start])) start++;
  while (end > start && /\s/.test(x.text[end - 1])) end--;
  if (end <= start) return null;
  const headings = [...root.querySelectorAll("h2, h3")].filter((h) => x.offsetOf(h, 0) <= start);
  const section = headings[headings.length - 1]?.textContent?.replace(/\s+/g, " ").trim();
  // Over a paragraph break the offsets' text has no space: the words as selected are kept too.
  const text = x.text.slice(start, end), said = range.toString() === text ? "" : range.toString().replace(/\s+/g, " ").trim();
  return { start, end, text, ...(said ? { words: said } : {}), prefix: x.text.slice(Math.max(0, start - 32), start), suffix: x.text.slice(end, end + 32), section: section || "Introduction" };
}

/** The paragraphs and headings of a text, in order: what "Scroll together" counts. */
export function blocksOf(root: Element): HTMLElement[] {
  const all = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, figure, table";
  return [...root.querySelectorAll<HTMLElement>(all)].filter((el) => !el.parentElement?.closest(all));
}

/** Which block is at height `y` of the window, and how far into it. */
export function blockAt(blocks: Element[], y: number): { i: number; into: number } {
  let lo = 0, hi = blocks.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (blocks[mid].getBoundingClientRect().bottom > y) hi = mid; else lo = mid + 1; }
  const r = blocks[lo]?.getBoundingClientRect();
  return { i: lo, into: r && r.height ? Math.max(0, Math.min(1, (y - r.top) / r.height)) : 0 };
}

/**
 * How far to scroll `to` so that it shows what `from` shows at its reading line: the same paragraph when both texts
 * have as many, else the same share of the way.
 */
export function together(from: { root: Element; blocks: Element[]; line: number }, to: { root: Element; blocks: Element[]; line: number }): number {
  if (from.blocks.length && from.blocks.length === to.blocks.length) {
    const at = blockAt(from.blocks, from.line), r = to.blocks[at.i].getBoundingClientRect();
    return r.top + at.into * r.height - to.line;
  }
  const a = from.root.getBoundingClientRect(), b = to.root.getBoundingClientRect();
  const share = a.height ? Math.max(0, Math.min(1, (from.line - a.top) / a.height)) : 0;
  return b.top + share * b.height - to.line;
}
