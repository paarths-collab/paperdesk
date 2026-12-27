// Rank text on the device. Keep the offsets of the source sentences so the
// same evidence can be shown, temporarily marked, or attached to a plan step.
import { full, keyTerms, LEANS } from "../../lib/gist";
import { WPM } from "../../lib/reading";
import { fold } from "../../lib/search";
import { sentences } from "../../lib/sentences";
import { adviceScore } from "../actions/advice";
import { actionFor } from "../after/make";
import { countWords, type KitApi } from "../kit";
import { unitsOf } from "../units";

export interface Evidence { start: number; end: number; text: string; matches: string[] }
export interface Chapter {
  start: number; end: number; title: string; focus: Evidence; score: number;
  minutes: number; source: Evidence; step: string; instruction: boolean;
}

const GENERIC = new Set("read reading learn learning understand study improve better build change apply develop goal help practice chapter book article".split(" "));
const root = (s: string) => s.length > 4 ? s.replace(/ies$/, "y").replace(/([^su])s$/, "$1") : s;
const tokens = (s: string) => (fold(s).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])
  .filter((t) => (full(t) || /[\u3040-\u30ff\u3400-\u9fff]/u.test(t)) && !GENERIC.has(t)).map(root);

// Small, explainable families for common goals. An exact goal word outranks a related one.
const families = [
  "focus attention concentration concentrate distraction interrupt interruption multitasking",
  "memory remember recall retrieval retention flashcard revision revise exam testing",
  "exercise fitness training workout", "sleep bedtime insomnia rest",
  "habit routine repetition consistency", "finance spending budget saving money",
  "writing write drafting draft", "coding programming code software",
].map((s) => s.split(" "));

function matcher(goal: string) {
  const targets = new Set(tokens(goal)), related = new Set(families.filter((f) => f.some((t) => targets.has(t))).flat());
  return (s: string) => {
    const terms = [...new Set(tokens(s))].filter((x) => targets.has(x) || related.has(x));
    return { terms, relevance: terms.reduce((n, t) => n + (targets.has(t) ? 3 : 1), 0) };
  };
}

interface Candidate { line: Evidence; rank: number; relevance: number; advice: number }
interface Part { title: string; start: number; end: number; el: Element | null }

/** Read every section, yielding between batches. A chapter without advice gets
 * an application exercise, explicitly separate from the author's words. */
export async function outline(api: KitApi, goal: string, signal: AbortSignal): Promise<Chapter[]> {
  const units = unitsOf(api), text = api.text(), match = matcher(goal), parts: Part[] = api.sections();
  const chapters: Chapter[] = [];
  let blockIndex = 0, tick = performance.now();
  for (const section of parts) {
    const title = section.el ? section.title : parts.length > 1 ? "Introduction" : "Full text";
    let best: Candidate | undefined, advice: Candidate | undefined;
    while (units.blocks[blockIndex]?.end <= section.start) blockIndex++;
    for (let k = blockIndex; k < units.blocks.length; k++) {
      const block = units.blocks[k];
      if (block.start >= section.end) break;
      if (block.heading) continue;
      const from = Math.max(section.start, block.start), para = text.slice(from, Math.min(section.end, block.end));
      for (const [a, b] of sentences(para, units.lang)) {
        const words = para.slice(a, b);
        if (words.length < 8 || !/\p{L}/u.test(words)) continue;
        const { terms, relevance } = match(words);
        const value = words.length <= 520 ? adviceScore(words, units.lang) : 0;
        const rank = relevance * 10 + value + (words.length >= 32 && words.length <= 240 ? 3 : 0)
          + (/\b(because|evidence|example|instead|therefore|helps?|improves?|reduces?)\b/i.test(words) ? 2 : 0) - (LEANS.test(words) ? 1 : 0);
        const candidate = { line: { text: words, start: from + a, end: from + b, matches: terms }, rank, relevance, advice: value };
        if (!best || best.rank < rank) best = candidate;
        if (value && (!advice || advice.rank < rank)) advice = candidate;
      }
      if (performance.now() - tick > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        tick = performance.now();
      }
      signal.throwIfAborted();
    }
    if (!best) continue;
    // Don't replace a goal match with unrelated advice just because it starts with a verb.
    const chosen = advice && (!best.relevance || advice.relevance) ? advice : best;
    const { line: source } = chosen;
    const direct = chosen.advice && source.text.length <= 120 ? actionFor({ text: source.text, lang: units.lang }) : "";
    const topic = keyTerms(source.text.slice(0, 500), 2, units.lang).join(" and ") || title.slice(0, 60);
    const step = direct || (/\b(exam|recall|revision|revise|test|remember)\b/i.test(goal)
      ? `Explain ${topic} from memory, then check one detail against the text.`
      : `Describe a situation where the idea about ${topic} applies. Write down one change to test.`);
    const minutes = Math.max(1, Math.ceil(countWords(text.slice(section.start, section.end)) / WPM));
    chapters.push({ minutes, start: section.start, end: section.end, title, focus: best.line, score: best.relevance, source, step, instruction: !!direct });
  }
  return chapters;
}

export const matches = (chapters: Chapter[]) => chapters.filter((c) => c.score > 0)
  .sort((a, b) => b.score - a.score || a.start - b.start);
