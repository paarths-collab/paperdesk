// A copy of one step as it looks on the page, for showing it by itself. The page is never touched: the copy is made
// from it, links become plain words (a tap means "go on" here), and the person's highlights are drawn in again.
import type { Place } from "../../lib/search";
import { canonColor } from "../../lib/palette";
import type { EngineHighlight, KitApi } from "../kit";
import type { Step } from "./steps";

/** `from` is where the copy's words begin in the item's text. */
export interface Copy { node: Node; from: number }

export function copyOf(api: KitApi, step: Step, next: Step | null): Copy {
  const { stop } = step, copy = stop.whole ? { node: stop.whole.cloneNode(true), from: api.offsetOf(stop.whole, 0) } : wordsOf(api, step, next);
  const box = document.createDocumentFragment();
  box.append(copy.node);
  box.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  box.querySelectorAll("a").forEach((a) => { const words = document.createElement("span"); words.append(...a.childNodes); a.replaceWith(words); });
  box.querySelectorAll("img").forEach((img) => { img.loading = "eager"; });
  box.querySelectorAll("table").forEach(aside);
  for (const end of ["firstChild", "lastChild"] as const) while (box[end]?.nodeName === "BR") box[end]!.remove();
  highlight(box, copy.from, api.highlights);
  return { node: box, from: copy.from };
}

/** A wide table scrolls sideways in a box of its own, while its title stays in view above it. */
function aside(table: HTMLTableElement): void {
  const box = document.createElement("div"), title = table.querySelector("caption");
  box.className = "fw-wide";
  table.replaceWith(box);
  box.append(table);
  if (!title) return;
  const line = document.createElement("p");
  line.append(...title.childNodes);
  title.remove();
  box.before(line);
}

/** The words of a sentence with their bold, italics and small pictures: up to the start of the next one, so a picture between the two isn't lost. */
function wordsOf(api: KitApi, step: Step, next: Step | null): Copy {
  const { stop } = step, range = api.rangeAt(step.start, step.end) ?? document.createRange();
  if (!step.n && stop.first) range.setStartBefore(stop.first);
  if (step.n === step.of - 1) { if (stop.last) range.setEndAfter(stop.last); }
  else if (next) { const r = api.rangeAt(next.start, next.end); if (r) range.setEnd(r.startContainer, r.startOffset); }
  const from = api.offsetOf(range.startContainer, range.startOffset);
  let node: Node = range.cloneContents();
  // All of it inside one <em> or <b>: that isn't part of what a range copies.
  for (let el = around(range.commonAncestorContainer); el && el !== stop.holder && stop.holder.contains(el); el = el.parentElement) {
    const outer = el.cloneNode(false);
    outer.appendChild(node);
    node = outer;
  }
  return { node, from };
}
const around = (n: Node): Element | null => (n.nodeType === 1 ? (n as Element) : n.parentElement);

function textNodes(root: Node): Text[] {
  const out: Text[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) out.push(n as Text);
  return out;
}

/** Marks the person's highlights in the copy, in their colours, with a dotted line under those with a note. */
function highlight(root: Node, from: number, list: readonly EngineHighlight[]): void {
  const texts = textNodes(root), to = from + texts.reduce((n, t) => n + t.data.length, 0);
  const here = list.filter((h) => h._pos && h._pos[0] < to && h._pos[1] > from);
  if (!here.length) return;
  let at = from;
  for (let t of texts) {
    const end = at + t.data.length, cuts = [...new Set(here.flatMap((h) => h._pos!))].filter((x) => x > at && x < end).sort((a, b) => a - b);
    for (const cut of [...cuts, end]) {
      const rest = cut < end ? t.splitText(cut - at) : null, start = at, h = here.filter((x) => x._pos![0] <= start && x._pos![1] >= cut).pop();
      // Not inside a formula: an element of the page there would break its drawing.
      if (h && !t.parentElement?.closest("math")) {
        const mark = document.createElement("mark");
        mark.className = h.note ? "fw-hl has-note" : "fw-hl";
        mark.style.setProperty("--hl", `var(--hl-${canonColor(h.color)})`);
        t.replaceWith(mark);
        mark.append(t);
      }
      at = cut;
      if (rest) t = rest;
    }
  }
}

/** The same words in a copy as a place in the item's text, or null when they aren't in it. */
export function rangeIn(root: Node, from: number, [start, end]: Place): Range | null {
  const range = document.createRange();
  let at = from, begun = false;
  for (const t of textNodes(root)) {
    const to = at + t.data.length;
    if (!begun && start >= at && start < to) { range.setStart(t, start - at); begun = true; }
    if (begun && end <= to) { range.setEnd(t, end - at); return range; }
    at = to;
  }
  return null;
}
