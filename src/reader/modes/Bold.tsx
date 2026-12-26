// Bold beginnings: the start of each word stands out, so the eyes have a place to land. It is drawn over the words
// (their full colour and a hair's breadth of shadow) while the rest of the text gets a step lighter (modes.css), so
// every line stays exactly as long as it was and the page's own text is untouched. Headings and code stay as they are.
import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import { firstWhere } from "../../lib/values";
import type { KitApi } from "../kit";
import { useKitEvent, useReader } from "../reader";
import type { Block } from "../units";
import { beginnings } from "./letters";
import { meet } from "./near";
import { canDraw, draw, erase, tell } from "./paint";
import type { Near } from "./useNear";

/** The beginning of a word, with its place in the paragraph. */
interface Head { at: Place; range: AbstractRange }

/** The beginnings of the words of a paragraph, as ranges over its text nodes. None in code. */
export function headsOf(el: Element): Head[] {
  const nodes: { node: Text; from: number; to: number }[] = [], out: Head[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = "", i = 0;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) { nodes.push({ node: n, from: text.length, to: text.length + n.length }); text += n.data; }
  // The words come in reading order, so the text nodes are walked through once.
  for (const at of beginnings(text)) {
    while (nodes[i].to <= at[0]) i++;
    let k = i;
    while (nodes[k].to < at[1]) k++;
    const a = nodes[i], b = nodes[k];
    if (!a.node.parentElement?.closest("code, kbd, samp, pre")) out.push({ at, range: new StaticRange({ startContainer: a.node, startOffset: at[0] - a.from, endContainer: b.node, endOffset: at[1] - b.from }) });
  }
  return out;
}

/** A paragraph with more beginnings than this can be many screens long (a pasted transcript). */
const LONG = 800;

/** Of such a paragraph only the words within a screen of the window: all of them are drawn again at every step. */
function inSight(api: KitApi, b: Block, heads: Head[]): Head[] {
  if (heads.length <= LONG) return heads;
  const h = window.innerHeight, box = (i: number) => api.rangeAt(b.start + heads[i].at[0], b.start + heads[i].at[1])!.getBoundingClientRect();
  const from = firstWhere(0, heads.length, (i) => box(i).bottom > -h);
  return heads.slice(from, firstWhere(from, heads.length, (i) => box(i).top > h * 2));
}

/** `lit` is what the spotlight leaves bright, when it dims the rest: words that step back don't get bold beginnings. */
export function Bold({ lit, near }: { lit: Place | null; near: Near | null }) {
  const known = useRef(new WeakMap<Element, Head[]>()), found = useRef(false);
  // Where the page stood when only a part of a long paragraph was drawn (null: everything near is drawn whole).
  const { api } = useReader(), part = useRef<number | null>(null), [moved, setMoved] = useState(0);
  const again = () => setMoved((n) => n + 1);
  useKitEvent("move", () => { if (part.current !== null && Math.abs(window.scrollY - part.current) > window.innerHeight / 2) again(); });
  useKitEvent("layout", () => { if (part.current !== null) again(); });
  useLayoutEffect(() => {
    if (!canDraw()) { tell("nobold", true); return; }
    if (!near) return;
    const heads = (b: Block) => { let list = known.current.get(b.el); if (!list) known.current.set(b.el, (list = headsOf(b.el))); return list; };
    const text = near.blocks.filter((b) => !b.heading);
    part.current = text.some((b) => heads(b).length > LONG) ? window.scrollY : null;
    draw("kit-head", text.filter((b) => !lit || meet([b.start, b.end], lit))
      .flatMap((b) => (api ? inSight(api, b, heads(b)) : []).filter(({ at }) => !lit || (b.start + at[0] >= lit[0] && b.start + at[1] <= lit[1])).map((h) => h.range)));
    // Text without a single beginning (Chinese, Thai) isn't made lighter for nothing.
    found.current ||= text.some((b) => heads(b).length > 0);
    tell("nobold", text.length > 0 && !found.current);
  }, [api, near, lit, moved]);
  useLayoutEffect(() => () => { erase("kit-head"); tell("nobold", false); }, []);
  return null;
}
