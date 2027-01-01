// Where the suggestions come from: the part or the highlights they are about, the sentences that read like advice
// (advice.ts), and what the AI is asked and how its answer is tied back to the text.
import { passageWords } from "../../lib/highlightWords";
import type { AiRequest } from "../../lib/ai";
import { textKey, type Spot } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import { fold } from "../../lib/search";
import type { DataOf } from "../../lib/aiTasks";
import type { Task } from "../../lib/types";
import { actionFor } from "../after/make";
import type { AiHelp } from "../aiHelp";
import type { At } from "../../ui/actions/places";
import type { EngineHighlight, KitApi } from "../kit";
import { sectionHere, justRead } from "../passage";
import type { Reader } from "../reader";
import { unitsOf } from "../units";
import { adviceScore, findAdvice } from "./advice";

export interface Suggestion {
  /** Stays the same while the sheet is open. */
  key: string;
  start: number;
  end: number;
  /** The words of the text it rests on. */
  words: string;
  highlightId: string;
  /** What the AI would have them do, why, and how often. All empty without it. */
  text: string;
  why: string;
  repeat: Task["repeat"];
}

export interface Range { start: number; end: number; name: string }

/** More of a part than this isn't gone through at once: the stretch around where someone is. */
const MOST = 40_000;
const BEHIND = 30_000;

/** The part someone is in: its section, or the text around them when that is very long or the item has none. */
export function partHere(r: Pick<Reader, "api" | "attention">): Range {
  const api = r.api!, s = sectionHere(r)!, length = api.text().length;
  const name = s.el && s.title ? s.title : "";
  if (Math.min(s.end, length) - s.start <= MOST) return { start: s.start, end: Math.min(s.end, length), name };
  const at = justRead(r, 1)?.end ?? s.start;
  return { start: Math.max(s.start, at - BEHIND), end: Math.min(s.end, at + MOST - BEHIND), name };
}

const paras = (api: KitApi) => unitsOf(api).blocks;

/** Is there anything in this stretch that reads like advice? (Decides whether the offer of it is worth showing.) */
export const hasAdvice = (api: KitApi, start: number, end: number): boolean => findAdvice(api.text(), paras(api), start, end, { lang: unitsOf(api).lang, first: true }).length > 0;

const plain = (start: number, end: number, words: string, highlightId = ""): Suggestion => ({ key: `${start}:${end}:${highlightId}`, start, end, words, highlightId, text: "", why: "", repeat: "" });

/** The advice in a part, as it stands there. */
export function fromPart(api: KitApi, r: Pick<Range, "start" | "end">, marks: readonly EngineHighlight[]): Suggestion[] {
  const all = api.text();
  return findAdvice(all, paras(api), r.start, r.end, { lang: unitsOf(api).lang }).map(({ start, end }) => {
    const h = marks.find((m) => m._pos && m._pos[0] <= start && m._pos[1] >= end);
    return plain(start, end, all.slice(start, end), h?.id);
  });
}

const MARKS_MOST = 10;
/** What someone marked that reads like advice, or that they marked as something to do. */
export function fromMarks(api: KitApi, list: readonly EngineHighlight[], actionable: (h: EngineHighlight) => boolean): Suggestion[] {
  const lang = unitsOf(api).lang;
  const found = list.filter((h) => h._pos).map((h) => ({ h, score: actionable(h) ? 9 : Math.max(0, ...passageWords(h).split(/(?<=[.!?।])\s+|\n+/).map((s) => adviceScore(s, lang))) })).filter((x) => x.score > 0);
  return found.sort((a, b) => b.score - a.score).slice(0, MARKS_MOST).sort((a, b) => a.h._pos![0] - b.h._pos![0]).map(({ h }) => plain(h._pos![0], h._pos![1], passageWords(h), h.id));
}

/** What the words of a suggestion are when the person makes an action of it: tidied, and theirs to change. */
export const draftFor = (s: Suggestion, lang: string): string => s.text || actionFor({ text: s.words, lang }) || s.words;

// ── With AI ──

const PROMPT = "Find the advice in this that I could act on, and turn it into things to do.";
const MARKED_PROMPT = "These are passages I marked. Turn the advice in them into things I could do.";
/** So much of what someone marked goes along at most. */
const MARKED_MAX = 12_000;

export interface Asking { ask: Omit<AiRequest, "task">; spot: Omit<Spot, "kind"> }

/** The request about a part, or about the marked passages. Null when what may be sent doesn't cover it. */
export function asking(ai: Pick<AiHelp, "context" | "mayReadAlong">, docId: string, api: KitApi, of: Range | readonly EngineHighlight[]): Asking | null {
  if (!("start" in of)) {
    const marked = of.map(passageWords).join("\n\n").slice(0, MARKED_MAX);
    if (!marked.trim()) return null;
    // Words someone marked are words they picked: they go along even when only a selection may.
    return { ask: { prompt: MARKED_PROMPT, context: ai.context({ text: "", passage: { text: marked } }) }, spot: { docId, key: `marks:${textKey(marked)}` } };
  }
  if (!ai.mayReadAlong) return null;
  const text = unitsOf(api).blocks.filter((b) => b.end > of.start && b.start < of.end).map((b) => api.text().slice(Math.max(b.start, of.start), Math.min(b.end, of.end))).join("\n");
  return { ask: { prompt: PROMPT, context: ai.context({ text }) }, spot: { docId, key: `${of.start}:${textKey(text)}` } };
}

/** The AI's suggestions at their places. One whose words aren't in the text isn't backed, and is left out. */
export function placed(api: KitApi, data: DataOf<"actions">, near: number, marks: readonly EngineHighlight[]): Suggestion[] {
  const all = api.text(), seen = new Set<string>();
  return data.actions.slice(0, 10).flatMap((a, i) => {
    const at = a.quote.trim() && findQuote(all, a.quote, near), text = a.text.trim();
    if (!at || !text || seen.has(fold(text))) return [];
    seen.add(fold(text));
    const h = marks.find((m) => m._pos && m._pos[0] < at[1] && m._pos[1] > at[0]);
    return [{ key: `ai${i}:${at[0]}`, start: at[0], end: at[1], words: all.slice(at[0], at[1]), highlightId: h?.id ?? "", text, why: a.why.trim(), repeat: a.repeat === "once" ? "" : a.repeat }];
  });
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** The action there already is for a suggestion, if it was added before. `shown`: the suggestions beside it. */
export function addedFor(s: Suggestion, tasks: readonly Task[], places: ReadonlyMap<string, At>, shown: readonly Suggestion[], lang: string): Task | undefined {
  if (s.text) return tasks.find((t) => fold(t.text) === fold(s.text));
  return tasks.find((t) => {
    const at = places.get(t.id);
    // Made from words that lie within these. One made from a whole highlight says more than any sentence of it.
    if (at) return at.offset >= s.start && at.offset < s.end && (!t.highlightId || oneLine(s.words).includes(at.snippet));
    // Without a place (made from the highlight itself, or before places were kept): the one sentence that says it.
    if (!s.highlightId || t.highlightId !== s.highlightId) return false;
    return fold(t.text) === fold(draftFor(s, lang)) || shown.filter((x) => x.highlightId === s.highlightId).length === 1;
  });
}
