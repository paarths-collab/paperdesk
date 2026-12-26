// What there is to remember in a part, found without any AI: its main points in its own words, and sentences with a few
// words left out. Each is an Ask: something to answer now, and the card that comes back tomorrow when it was missed.
import { keySentences, LEANS } from "../../lib/gist";
import { fold, type Place } from "../../lib/search";
import { sentences, words } from "../../lib/sentences";
import { normalizeCard } from "../../lib/studyRows";
import type { Card } from "../../lib/types";
import { mixed } from "../../ui/practice/grade";
import { tellingGap } from "../after/telling";
import { countWords, type KitApi } from "../kit";
import { unitsOf } from "../units";
import { marksIn, type Part } from "./part";

export interface Ask {
  card: Card;
  /** A main point, to compare with what one remembers ("Had it", "Missed it"). Without one the card itself is asked. */
  point?: string;
  /** The sentence before it, when it makes little sense alone ("It holds only a few ideas at once"). */
  lead?: string;
  /** Its place in the item; null for a card whose place is looked up when it is wanted. */
  at: Place | null;
  /** The model that wrote it. */
  by?: string;
}

/** What came up already, so that the next questions are about something else as long as there is something else. */
export interface Before {
  /** Sentences shown as main points. */
  points: Set<string>;
  questions: Set<string>;
  /** Highlights, by id. */
  marks: Set<string>;
}
export const nothing = (): Before => ({ points: new Set(), questions: new Set(), marks: new Set() });
export function cameUp(before: Before, asks: readonly Ask[]) {
  for (const { card, point } of asks) {
    if (point) before.points.add(card.context); else before.questions.add(card.front);
    if (card.highlightId) before.marks.add(card.highlightId);
  }
}

/** A card that isn't saved (yet). */
export const newCard = (c: Partial<Card> & Pick<Card, "docId" | "front" | "back">): Card => normalizeCard({ id: crypto.randomUUID(), source: "auto", ...c });

const plain = (s: string) => s.replace(/\s+/g, " ").trim();
/** Words in another script than the page says aren't English. */
const language = (sentence: string, lang: string) => (/^en\b/i.test(lang) && !/[a-z]/i.test(sentence) ? "" : lang);

/** A full stop or a quotation mark next to the hidden words stays in the sentence. */
const GAP = /\{\{([^\p{L}\p{N}]*)(.+?)([^\p{L}\p{M}\p{N}%]*)\}\}/u;

/** A sentence as a question: without its most telling words, or (when none stand out) its first half to go on from. */
export function askAbout(sentence: string, about: string, lang: string): Pick<Card, "kind" | "front" | "back"> | null {
  const s = plain(sentence), gap = GAP.exec(tellingGap(s, about, language(s, lang))?.front ?? "");
  if (gap) return { kind: "cloze", front: gap.input.replace(gap[0], () => `${gap[1]}{{${gap[2]}}}${gap[3]}`), back: gap[2] };
  const ws = words(s, lang);
  if (ws.length < 6) return null;
  const half = ws[Math.floor(ws.length / 2)][0];
  return { kind: "basic", front: `How does this go on?\n“${s.slice(0, half).trim()} …”`, back: `… ${s.slice(half)}` };
}

/** How many main points a part has. */
const pointsIn = (n: number) => (n < 150 ? 3 : n < 400 ? 4 : 5);
/** The text around a place, which shows what matters there. */
const AROUND = 3000;

/** The sentence before a place in its paragraph, when the one there leans on it. */
function leadOf(text: string, [a, b]: Place, lang: string): string | undefined {
  if (!LEANS.test(text.slice(a, b))) return undefined;
  const from = text.lastIndexOf("\n", a) + 1, before = sentences(text.slice(from, a), lang).at(-1);
  return before && text.slice(from + before[0], from + before[1]);
}

/** Where a text has no whole sentences (a list, a poem): some of its longer lines. */
function lines(text: string, n: number): Place[] {
  const all = [...text.matchAll(/[^\n]+/g)].filter((m) => countWords(m[0]) >= 5).map((m): Place => [m.index, m.index + m[0].length]);
  return all.length <= n ? all : Array.from({ length: n }, (_, i) => all[Math.floor((i * all.length) / n)]);
}
const keyPlaces = (text: string, n: number, lang: string) => { const key = keySentences(text, n, lang); return key.length ? key : lines(text, n); };

function fromPlace(part: Part, docId: string, lang: string, [a, b]: Place): Ask | null {
  const sentence = plain(part.text.slice(a, b)), q = askAbout(sentence, part.text.slice(Math.max(0, a - AROUND), b + AROUND), lang);
  return q && { card: newCard({ docId, context: sentence, ...q }), point: sentence, lead: leadOf(part.text, [a, b], lang), at: part.back([a, b]) };
}

/** A highlight as something to remember: the sentence it is in. A few marked words are what is asked for there. */
function fromMark(api: KitApi, docId: string, mark: ReturnType<typeof marksIn>[number]): Ask | null {
  const units = unitsOf(api), inside: Place[] = [];
  for (let p = units.at(mark._pos[0], "sentence"); p && p[0] < mark._pos[1] && inside.length < 12; p = units.step(p[0], 1, "sentence")) inside.push(p);
  // Of a longer passage the first sentence that stands by itself.
  const at = inside.find((p) => countWords(units.text(p)) >= 6 && !LEANS.test(units.text(p))) ?? inside[0];
  if (!at) return null;
  const sentence = units.text(at), few = plain(api.text().slice(...mark._pos)), i = sentence.indexOf(few);
  const q = inside.length === 1 && i > 0 && countWords(few) <= 4 ? { kind: "cloze" as const, front: `${sentence.slice(0, i)}{{${few}}}${sentence.slice(i + few.length)}`, back: few }
    : askAbout(sentence, api.text().slice(Math.max(0, at[0] - AROUND), at[1] + AROUND), units.lang);
  return q && { card: newCard({ docId, highlightId: mark.id, context: sentence, ...q }), point: sentence, at };
}

const found = <T>(x: T | null): x is T => x !== null;
/** Highlights to ask about: a few, others each time, and one for a sentence. */
function someMarks(api: KitApi, docId: string, before: Before, n: number): Ask[] {
  const all = marksIn(api), others = all.filter((h) => !before.marks.has(h.id)), list = others.length >= n ? others : all;
  const pick = new Set(mixed(list.map((h) => h.id), String(Date.now())).slice(0, n + 3));
  const asks = list.filter((h) => pick.has(h.id)).map((h) => fromMark(api, docId, h)).filter(found);
  return asks.filter((q, i) => asks.findIndex((x) => x.card.context === q.card.context) === i).slice(0, n);
}

/** The main points of a part, in reading order. */
export function pointAsks(api: KitApi, docId: string, part: Part, before = nothing()): Ask[] {
  const { lang } = unitsOf(api);
  return part.kind === "marks" ? someMarks(api, docId, before, 5) : keyPlaces(part.text, pointsIn(countWords(part.text)), lang).map((p) => fromPlace(part, docId, lang, p)).filter(found);
}

/** The words are what the sentence says something is called. */
const NAMING = /\b(?:calls?|called|named|known as|termed)\b[^{]{0,40}\{\{/i;
/** How much a gap asks: what something is called says the most, then a name or a figure, then a long word rather than a short one ("page"). What the text comes back to matters more; a sentence that leans on another is asked last. */
function weight({ card, lead }: Ask, text: string): number {
  const gap = card.back, again = text.split(fold(gap)).length > 2;
  const says = NAMING.test(card.front) ? 2 : /\d|(?<!^)\p{Lu}/u.test(gap) ? 1.5 : Math.max(0, Math.min(1, (gap.length - 4) / 4));
  return says + (again ? 1 : 0) - (lead ? 1 : 0);
}
/** Sentences with a few words left out: the ones that ask the most, in reading order. Nothing is asked twice while there is something else. */
export function gapAsks(api: KitApi, docId: string, part: Part, before = nothing(), n = 4): Ask[] {
  const { lang } = unitsOf(api), text = fold(part.text);
  const all = part.kind === "marks" ? someMarks(api, docId, before, n + 2) : keyPlaces(part.text, n * 2 + 4 + before.questions.size, lang).map((p) => fromPlace(part, docId, lang, p)).filter(found);
  const every = all.filter((q) => q.card.kind === "cloze"), others = every.filter((q) => !before.questions.has(q.card.front)), gaps = others.length ? others : every;
  const main = [3, 6].map((k) => new Set(keyPlaces(part.text, k, lang).map((p) => plain(part.text.slice(...p)))));
  const rank = new Map(gaps.map((q) => [q, weight(q, text) + main.filter((m) => m.has(q.card.context)).length * 0.5 - (before.points.has(q.card.context) ? 1 : 0)]));
  // One question for a word, also when it comes with another ending ("cook", "cooks").
  const pick: Ask[] = [], word = (q: Ask) => fold(q.card.back);
  for (const q of [...gaps].sort((a, b) => rank.get(b)! - rank.get(a)!)) if (pick.length < n && !pick.some((p) => word(p).startsWith(word(q)) || word(q).startsWith(word(p)))) pick.push(q);
  return gaps.filter((q) => pick.includes(q)).map((q) => ({ card: q.card, at: q.at, lead: q.lead }));
}
