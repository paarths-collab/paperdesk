// Asks the AI how someone's explanation compares with the part they explained. What it says is missing or different
// rests on words of the text; a claim whose words aren't there is left out. Each becomes an Ask, so that it can be
// seen in the text and come back as a flashcard like anything else that was missed.
import { askOnce, textKey } from "../../../lib/once";
import { forSending } from "../../../lib/teach";
import type { AiHelp } from "../../aiHelp";
import { askAbout, newCard, type Ask } from "../asks";
import type { Part } from "../part";
import type { Score } from "../save";
import { lastPagesSent, material, placeOf } from "../written";

export interface Missing { idea: string; ask: Ask }
export interface Mistaken { said: string; instead: string; ask: Ask }
export interface Compared {
  got: string[];
  missing: Missing[];
  mistaken: Mistaken[];
  /** Claims of something missing or different that are left out, because their words aren't in the text or they say nothing. */
  unproved: number;
  /** Only the last pages of the part were sent, so nothing is counted against the whole of it. */
  lastOnly: boolean;
  /** One question to think further about. */
  question: string;
  by: string;
}

const line = (s: string) => s.replace(/\s+/g, " ").trim();

/** Nothing came back that says anything about the explanation. */
export const saysNothing = (c: Compared): boolean => !c.got.length && !c.missing.length && !c.mistaken.length;
/** How many of the points they had. Undefined when some were left out, or none were named: then nothing was counted. */
export function scoreOf(c: Compared): Score | undefined {
  const of = c.got.length + c.missing.length + c.mistaken.length;
  return of && !c.unproved && !c.lastOnly ? { had: c.got.length, of, by: "ai" } : undefined;
}

/** The sentence of the text a claim rests on, as something to remember. Null when its words aren't in the text. */
function backed(part: Part, docId: string, lang: string, quote: string, by: string): Ask | null {
  const place = placeOf(part, quote, lang);
  if (!place) return null;
  const context = line(part.text.slice(...place)), around = part.text.slice(Math.max(0, place[0] - 3000), place[1] + 3000);
  const q = askAbout(context, around, lang) ?? { kind: "basic" as const, front: `What does the text say about ${part.name}?`, back: context };
  return { card: newCard({ docId, context, source: "ai", ...q }), at: part.back(place), by };
}

export async function compare(ai: AiHelp, part: Part, docId: string, lang: string, said: string, signal: AbortSignal): Promise<{ data: Compared; by: string }> {
  const { prompt, rest } = forSending(said), context = material(ai, part);
  if (rest) context.push({ label: "My explanation, continued", title: "", text: rest });
  const got = await askOnce("teachback", { docId, key: `${part.start}-${textKey(part.text)}-${textKey(said)}` }, { prompt, context, signal });
  const d = got.data, seen = new Set<string>();
  let unproved = 0;
  /** One claim for a sentence: the same words are not listed as missing and as different. */
  const once = (claim: string, quote: string) => {
    const ask = line(claim) && backed(part, docId, lang, quote, got.by);
    if (!ask) unproved++;
    if (!ask || seen.has(ask.card.context)) return null;
    seen.add(ask.card.context);
    return ask;
  };
  const mistaken = d.mistaken.flatMap((m) => { const ask = once(m.instead, m.quote); return ask ? [{ said: line(m.said), instead: line(m.instead), ask }] : []; });
  const missing = d.missing.flatMap((m) => { const ask = once(m.idea, m.quote); return ask ? [{ idea: line(m.idea), ask }] : []; });
  return { data: { got: d.got.map(line).filter(Boolean), missing, mistaken, unproved, lastOnly: lastPagesSent(ai, part), question: line(d.ask), by: got.by }, by: got.by };
}
