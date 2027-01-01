// Words you've met: a word kept in “my words” gets a faint dotted line under it wherever it turns up again, in any
// item, until it is remembered. A tap on it shows what it means. Only what is near the window is looked through.
import { useEffect, useRef, useState } from "react";
import { fold } from "../../lib/search";
import { listCards } from "../../lib/study";
import type { Card } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { useKitEvent, useReader } from "../reader";
import { unitsOf } from "../units";

const OFF = "paperdesk:met";
const NAME = "rd-met";
/** A card that waits this long between askings (step 2: a week) is remembered. */
const REMEMBERED = 2;
const MOST_MARKS = 200;

export const underlinesOn = () => { try { return localStorage.getItem(OFF) !== "off"; } catch { return true; } };
const listeners = new Set<() => void>();
export function setUnderlines(on: boolean): void {
  try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "off"); } catch { /* private window */ }
  listeners.forEach((fn) => fn());
}

/** The words to mark, folded, with their cards. */
export function wordsToMark(cards: readonly Card[]): Map<string, Card> {
  return new Map(cards.filter((c) => c.kind === "word" && c.back && !c.suspended && c.step < REMEMBERED && /\p{L}/u.test(c.front) && c.front.length <= 60)
    .map((c) => [fold(c.front.trim()), c]));
}
/** Where those words stand in a piece of text, as whole words. */
export function findMet(text: string, words: ReadonlyMap<string, Card>): { start: number; end: number; card: Card }[] {
  const out: { start: number; end: number; card: Card }[] = [];
  if (!words.size) return out;
  const tokens = [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:[’'-][\p{L}\p{M}\p{N}]+)*/gu)];
  const most = Math.max(...[...words.keys()].map((w) => w.split(/\s+/).length));
  for (let i = 0; i < tokens.length; i++) {
    for (let n = Math.min(most, tokens.length - i); n > 0; n--) {
      const start = tokens[i].index, end = tokens[i + n - 1].index + tokens[i + n - 1][0].length;
      const said = fold(text.slice(start, end).replace(/\s+/g, " ")), card = words.get(said) ?? words.get(said.replace(/['’]s$/, ""));
      if (card) { out.push({ start, end, card }); i += n - 1; break; }
    }
  }
  return out;
}

export function useMetWords(): void {
  const r = useReader(), { api } = r;
  const cards = useLive(() => listCards().catch(() => [] as Card[]), [], [] as Card[]);
  const [on, setOn] = useState(underlinesOn), [turn, setTurn] = useState(0);
  const marked = useRef<{ start: number; end: number; card: Card }[]>([]), timer = useRef(0);
  useEffect(() => { const fn = () => setOn(underlinesOn()); listeners.add(fn); return () => { listeners.delete(fn); }; }, []);
  const soon = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setTurn((n) => n + 1), 250); };
  useKitEvent("move", soon);
  useKitEvent("layout", soon);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    marked.current = [];
    const can = typeof Highlight !== "undefined" && !!globalThis.CSS?.highlights;
    const words = on ? wordsToMark(cards) : new Map<string, Card>();
    if (api && words.size) {
      const units = unitsOf(api), text = api.text(), tall = window.innerHeight;
      const first = units.blockAt(Math.max(0, api.offsetAt(window.innerWidth / 2, tall / 3)))?.index ?? 0;
      const near = (i: number) => { const b = units.blocks[i].el.getBoundingClientRect(); return b.bottom > -tall && b.top < tall * 2; };
      let from = first, to = first;
      while (from > 0 && first - from < 60 && near(from - 1)) from--;
      while (to < units.blocks.length - 1 && to - first < 60 && near(to + 1)) to++;
      for (const block of units.blocks.slice(from, to + 1)) {
        for (const m of findMet(text.slice(block.start, block.end), words))
          if (marked.current.length < MOST_MARKS) marked.current.push({ ...m, start: m.start + block.start, end: m.end + block.start });
      }
    }
    if (!can) return;
    const ranges = marked.current.flatMap((m) => api!.rangeAt(m.start, m.end) ?? []);
    if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges)); else CSS.highlights.delete(NAME);
    return () => { CSS.highlights.delete(NAME); };
  }, [api, cards, on, turn]);

  useEffect(() => {
    if (!api) return;
    const tap = (e: MouseEvent) => {
      if (e.defaultPrevented || (e.target as Element).closest("a, button, rd-beside") || window.getSelection()?.toString()) return;
      const at = api.offsetAt(e.clientX, e.clientY), hit = marked.current.find((m) => m.start <= at && at < m.end);
      if (hit) r.offer({ id: "met", text: `${hit.card.front}: ${hit.card.back}`, icon: "book", priority: 2, seconds: 12, actions: [] });
    };
    api.root.addEventListener("click", tap);
    return () => api.root.removeEventListener("click", tap);
  }, [api, r.offer]);
}
