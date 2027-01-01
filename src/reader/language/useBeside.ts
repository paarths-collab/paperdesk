// Keeps the paragraphs near the window translated (or said more simply) while that is on: what is kept is put there at
// once and costs nothing; what is missing is asked a screenful at a time, and only while there are answers to spare.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAiUsage } from "../../lib/ai";
import { askParts, batchOf, codeOf, keepParts, keptPart, WrongParts, type Show, type Target } from "../../lib/translate";
import { wordsOf } from "../../lib/words";
import { problemOf, type Problem } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { useKitEvent, useReader } from "../reader";
import { unitsOf, type Block } from "../units";
import { besideOf, FOLDED, put, take, takeAll } from "./beside";

/** This many answers are left for other things, unless they say to go on. */
export const SPARE = 5;
const NEAR_MOST = 20, AHEAD = 12, REST_MS = 400;

export interface Beside {
  /** Asking the AI right now. */
  asking: boolean;
  /** Why it has stopped asking. */
  problem: Problem | null;
  /** Answers left today, or null while that isn't known. */
  left: number | null;
  /** It stopped to leave some answers for other things. */
  held: boolean;
  /** Who wrote what is shown ("" while nothing is). */
  by: string;
  /** Paragraphs for which no translation came: they stay as they are. */
  failed: number;
  retry(): void;
  goOn(): void;
  /** In "only when I tap": shows or hides the one for this paragraph. */
  toggle(block: Block): void;
  /** The words shown for a paragraph, once they are there. */
  wordsFor(block: Block): string | undefined;
}

export function useBeside(target: Target | null, show: Show): Beside {
  const r = useReader(), { api, doc, settings } = r, help = useAiHelp(), usage = useAiUsage();
  const count = usage?.[settings.ai.model];
  const left = count ? Math.max(0, count.limit - count.used) : null;
  const [asking, setAsking] = useState(false), [problem, setProblem] = useState<Problem | null>(null), [by, setBy] = useState(""), [failed, setFailed] = useState(0), [anyway, setAnyway] = useState(false), [held, setHeld] = useState(false);
  const now = useRef({ help, left, anyway, problem, show });
  now.current = { help, left, anyway, problem, show };
  const state = useRef({ words: new Map<number, string>(), tapped: new Set<number>(), opened: new Set<number>(), failed: new Set<number>(), busy: false, stop: new AbortController(), again: false });
  const timer = useRef(0);
  const lang = target?.mode === "translate" ? codeOf(target.lang) : "";

  const textOf = useCallback((b: Block) => wordsOf(api!.root, b.start, b.end).replace(/\s+/g, " ").trim(), [api]);

  const draw = useCallback((b: Block) => {
    if (!api || !target) return;
    const s = state.current, words = s.words.get(b.index), tap = now.current.show === "tap";
    if (words === undefined || (tap && !s.tapped.has(b.index))) return take(api, b.el);
    const folded = now.current.show === "only" && !s.opened.has(b.index);
    put(api, b.el, { text: words, lang: lang || (target.mode === "simpler" ? unitsOf(api).lang : ""), folded }, () => { s.opened.add(b.index); draw(b); });
  }, [api, target, lang]);

  /** The paragraphs in and just below the window. A folded one is where its other words are. */
  const near = useCallback((): Block[] => {
    const blocks = unitsOf(api!).blocks, tall = window.innerHeight;
    const rect = (i: number) => (blocks[i].el.hasAttribute(FOLDED) ? besideOf(blocks[i].el) ?? blocks[i].el : blocks[i].el).getBoundingClientRect();
    let lo = 0, hi = blocks.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (rect(mid).bottom >= 0) hi = mid; else lo = mid + 1; }
    const out: Block[] = [];
    for (let i = lo; i < blocks.length && out.length < NEAR_MOST && rect(i).top <= tall * 1.5; i++) out.push(blocks[i]);
    return out;
  }, [api]);

  const pump = useCallback(async () => {
    const s = state.current;
    if (!api || !target) return;
    if (s.busy) { s.again = true; return; }
    s.busy = true;
    const signal = s.stop.signal;
    try {
      const blocks = unitsOf(api).blocks;
      const wanted = now.current.show === "tap" ? blocks.filter((b) => s.tapped.has(b.index)) : near();
      // What is kept costs nothing and works without AI.
      for (const b of wanted) {
        if (s.words.has(b.index)) continue;
        const kept = await keptPart(doc.id, target, textOf(b));
        if (signal.aborted) return;
        if (kept) { s.words.set(b.index, kept.text); setBy(kept.by || "AI"); draw(b); }
      }
      const missing = wanted.filter((b) => !s.words.has(b.index) && !s.failed.has(b.index));
      const { help: ai, left, anyway, problem } = now.current;
      if (!missing.length || !ai.ready || ai.share === "passage" || problem) return;
      const spare = left !== null && left <= SPARE && !anyway;
      setHeld(spare);
      if (spare) return;
      // A few more than are in view go along, so that one answer covers the next screen too.
      const waiting = [...missing];
      if (now.current.show !== "tap") for (let i = missing[missing.length - 1].index + 1; i < blocks.length && waiting.length < AHEAD; i++) if (!s.words.has(i) && !s.failed.has(i)) waiting.push(blocks[i]);
      const batch: { b: Block; text: string }[] = [];
      for (const b of waiting) {
        const text = textOf(b), kept = await keptPart(doc.id, target, text);
        if (signal.aborted) return;
        if (kept) { s.words.set(b.index, kept.text); draw(b); } else if (text) batch.push({ b, text });
      }
      const sent = batchOf(batch);
      if (!sent.length) return;
      setAsking(true);
      try {
        const out = await askParts(sent.map((x) => x.text), target, (quoted) => ai.context({ text: quoted, at: 0 }), signal, unitsOf(api).lang);
        if (signal.aborted) return;
        await keepParts(doc.id, target, sent.map((x, i): [string, string] => [x.text, out.parts[i]]), out.by).catch(() => {});
        if (signal.aborted) return;
        sent.forEach((x, i) => { s.words.set(x.b.index, out.parts[i]); draw(x.b); });
        setBy(out.by || "AI");
        s.again = true;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof WrongParts) { sent.forEach((x) => s.failed.add(x.b.index)); setFailed(s.failed.size); s.again = true; }
        else setProblem(problemOf(e));
      }
    } finally {
      // A run that was stopped leaves the state to the one that took its place.
      if (!signal.aborted) {
        s.busy = false;
        setAsking(false);
        if (s.again) { s.again = false; soon(); }
      }
    }
  }, [api, target, doc.id, near, textOf, draw]); // eslint-disable-line react-hooks/exhaustive-deps

  const latest = useRef(pump);
  latest.current = pump;
  const soon = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void latest.current(), REST_MS); };
  useKitEvent("move", soon);
  useKitEvent("layout", soon);

  const key = target ? JSON.stringify(target) : "";
  useEffect(() => {
    const s = state.current;
    s.stop = new AbortController();
    s.words.clear(); s.tapped.clear(); s.opened.clear(); s.failed.clear(); s.busy = false; s.again = false;
    setAsking(false); setProblem(null); setBy(""); setFailed(0); setHeld(false); setAnyway(false);
    if (!api || !key) return;
    now.current.problem = null;
    soon();
    return () => { s.stop.abort(); window.clearTimeout(timer.current); takeAll(api); };
  }, [api, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!api || !key) return;
    const s = state.current;
    s.opened.clear();
    for (const i of s.words.keys()) draw(unitsOf(api).blocks[i]);
    soon();
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the AI can be asked (the settings were read, the connection came back), or there are answers again.
  useEffect(() => { if (key) soon(); }, [help.ready, anyway, problem === null, (left ?? SPARE + 1) > SPARE]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useCallback((b: Block) => {
    const s = state.current;
    if (s.tapped.has(b.index)) s.tapped.delete(b.index); else s.tapped.add(b.index);
    draw(b);
    void latest.current();
  }, [draw]);

  return {
    asking, problem, left, held, by, failed, toggle,
    retry: () => setProblem(null),
    goOn: () => { setAnyway(true); setHeld(false); },
    wordsFor: (b) => state.current.words.get(b.index),
  };
}
