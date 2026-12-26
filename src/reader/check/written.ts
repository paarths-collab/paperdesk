// Questions and main points written by the AI: the kept ones first (they cost nothing and work offline), else asked for.
// Each rests on words copied from the text. One whose words aren't there is left out, and so is a muddled one.
import type { AiContext } from "../../lib/ai";
import { PART_MAX } from "../../lib/aiContext";
import type { DataOf, DataTask } from "../../lib/aiTasks";
import { askOnce, readData, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import type { Place } from "../../lib/search";
import { sentences } from "../../lib/sentences";
import { listKept } from "../../lib/study";
import { quizSides } from "../../ui/practice/grade";
import type { AiHelp } from "../aiHelp";
import { askAbout, newCard, type Ask } from "./asks";
import type { Part } from "./part";

export interface Written { data: Ask[]; by: string }
type Kind = Extract<DataTask, "quiz" | "digest">;

const line = (s: string) => s.replace(/\s+/g, " ").trim();
const found = <T>(x: T | null): x is T => x !== null;

/** Whole sentences around a quote, which may begin or end in the middle of one. */
function sentenceAround(text: string, [a, b]: Place, lang: string): Place {
  const from = text.lastIndexOf("\n", a) + 1, to = (text.indexOf("\n", b) + 1 || text.length + 1) - 1;
  const its = sentences(text.slice(from, to), lang).filter(([x, y]) => from + y > a && from + x < b);
  return its.length ? [from + its[0][0], from + its[its.length - 1][1]] : [a, b];
}
/** Where the sentence a quote is from lies in the part, or null when the words aren’t there. */
export const placeOf = (part: Part, quote: string, lang: string) => { const p = findQuote(part.text, quote); return p && sentenceAround(part.text, p, lang); };

function questions(part: Part, docId: string, lang: string, data: DataOf<"quiz">, by: string): Ask[] {
  return data.questions.map((q): Ask | null => {
    const place = placeOf(part, q.quote, lang), options = q.options.map(line), right = options[q.right], question = line(q.question), answer = line(q.answer);
    const muddled = options.length ? options.length < 2 || !right || new Set(options.map((o) => o.toLowerCase())).size < options.length || options.includes("") : !answer;
    if (!place || !question || muddled) return null;
    const sides = options.length ? quizSides({ question, options, right, why: answer }) : { kind: "basic" as const, front: question, back: answer };
    return { card: newCard({ docId, source: "ai", context: line(part.text.slice(...place)), ...sides }), at: part.back(place), by };
  }).filter(found);
}
/** A point said by the AI; what comes back tomorrow is asked in the text's own words. */
function points(part: Part, docId: string, lang: string, data: DataOf<"digest">, by: string): Ask[] {
  return data.points.map((p): Ask | null => {
    const place = placeOf(part, p.quote, lang), context = place && line(part.text.slice(...place)), q = context && askAbout(context, part.text.slice(Math.max(0, place[0] - 3000), place[1] + 3000), lang);
    return q && line(p.text) ? { card: newCard({ docId, context, ...q }), point: line(p.text), at: part.back(place!), by } : null;
  }).filter(found).slice(0, 5);
}
const read = (kind: Kind, part: Part, docId: string, lang: string, data: unknown, by: string): Ask[] => {
  if (kind === "quiz") { const d = readData("quiz")(data); return d ? questions(part, docId, lang, d, by) : []; }
  const d = readData("digest")(data);
  return d ? points(part, docId, lang, d, by) : [];
};

/** Fewer main points than this are no picture of a part. */
const FEWEST_POINTS = 2;
/** Enough kept questions to choose from. */
const PLENTY = 8;
/** What was kept about this part, or about more than it: everything whose words are in it. The newest first. */
export async function keptAsks(kind: Kind, part: Part, docId: string, lang: string): Promise<Ask[]> {
  const out: Ask[] = [];
  for (const row of (await listKept(docId, kind)).sort((a, b) => b.updatedAt - a.updatedAt)) {
    const its = read(kind, part, docId, lang, row.data, row.by);
    if (kind === "digest") { if (its.length >= FEWEST_POINTS) return its; continue; }
    out.push(...its.filter((q) => !out.some((x) => x.card.front === q.card.front)));
    if (out.length >= PLENTY) break;
  }
  return out;
}

const chosen = (part: Part) => part.kind === "marks" || part.kind === "picked";
/** May the AI be asked about this part? When only picked words may be sent, that is the person's highlights or selection. */
export const mayAsk = (ai: AiHelp, part: Part) => ai.ready && (ai.mayReadAlong || chosen(part));
/** Only the last pages of this part go along, so what comes back is about those. */
export const lastPagesSent = (ai: AiHelp, part: Part) => !chosen(part) && ai.share === "part" && part.text.length > PART_MAX;
export const material = (ai: AiHelp, part: Part): AiContext[] => chosen(part) ? ai.context({ text: "", passage: { text: part.text, section: part.title } })
  : ai.context({ text: part.text, at: part.text.length, upTo: part.text.length });

/** Asks the AI, and keeps what it said with the item. `before`: questions it shouldn't ask once more. */
export async function askFor(kind: Kind, ai: AiHelp, part: Part, docId: string, lang: string, signal: AbortSignal, before: readonly string[] = []): Promise<Written> {
  const about = part.title ? ` of “${part.title}”` : "";
  const prompt = kind === "digest" ? `Give me the 3 to 5 main points${about}.`
    : `Ask me 4 questions about the main points${about}: three to choose an answer for, and one to answer in my own words.${before.length ? ` I was already asked these, so ask about other things:\n${before.map((q) => `- ${q}`).join("\n").slice(0, 2500)}` : ""}`;
  const got = await askOnce(kind, { docId, key: `${part.start}-${textKey(part.text)}` }, { prompt, context: material(ai, part), signal }, true);
  const data = read(kind, part, docId, lang, got.data, got.by);
  return { data: kind === "digest" && data.length < FEWEST_POINTS ? [] : data, by: got.by };
}
