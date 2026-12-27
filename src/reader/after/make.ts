// What a marked passage can become by itself: a flashcard with a gap, a word to learn, one line for the list of
// actions. No AI: only the text's own words are used, so nothing here can be made up. Everything can be changed
// afterwards (CardSheet, TaskSheet, DefineSheet).
import { flatFormula } from "../../lib/extract/formula";
import { passageWords } from "../../lib/highlightWords";
import { keySentences, keyTerms } from "../../lib/gist";
import { fillGap } from "../../lib/recall";
import type { Place } from "../../lib/search";
import { sentences, words } from "../../lib/sentences";
import type { Card, Highlight } from "../../lib/types";
import { written } from "../formulas";
import type { KitApi } from "../kit";
import { unitsOf, type Block } from "../units";
import { tellingGap } from "./telling";

/** A passage and what stands around it. */
export interface Passage {
  start: number;
  end: number;
  /** The words themselves, whole words only, one line for each paragraph they touch. */
  text: string;
  /** The rest of its sentence, in front of it and behind it. */
  head: string;
  tail: string;
  /** The sentences next to that one in the same paragraph ("" when there are none). */
  before: string;
  after: string;
  /** The heading it is under ("" before the first one). */
  section: string;
  /** The text around it, which shows what matters there. Its own sentences are left out, or they would count twice. */
  about: string;
  /** What stands under it, when it is a whole heading ("" for anything else). */
  under: string;
  /** The language the item is written in. */
  lang: string;
}

/** How much of the text around a passage is looked at, on each side, and how much of the passage itself. */
const AROUND = 3000;
const LONG = 12_000;
const squash = (s: string) => s.replace(/\s+/g, " ");
const oneLine = (s: string) => squash(s).trim();
/** Cut at a word, for something that is read in a few seconds. */
const clip = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max).replace(/[\s,;:–—-]+\S*$/u, "") + "…");
/** Scripts written without spaces: where a word ends can't be seen from the letters beside it. */
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;
const LETTER = /[\p{L}\p{M}\p{N}]/u;
const LETTERS_BEFORE = /[\p{L}\p{M}\p{N}]+$/u, LETTERS_AFTER = /^[\p{L}\p{M}\p{N}]+/u;

/** The text between two places, a line for each paragraph, without the stretch `except`. */
function lines(api: KitApi, from: number, to: number, except?: Place): string {
  const units = unitsOf(api), out: string[] = [], said = (a: number, b: number) => written(api, a, b).words;
  for (let b = units.blockAt(from); b && b.start < to; b = units.blocks[b.index + 1] ?? null) {
    const a = Math.max(from, b.start), z = Math.min(to, b.end);
    if (a >= z) continue;
    const cut = except && except[0] < z && except[1] > a;
    out.push(oneLine(cut ? `${said(a, Math.max(a, except[0]))} ${said(Math.min(z, except[1]), z)}` : said(a, z)));
  }
  return out.filter(Boolean).join("\n");
}

/** Without the spaces at its ends, and grown to whole words when it began or ended inside one. */
function wholeWords(text: string, start: number, end: number): Place {
  while (start < end - 1 && /\s/.test(text[start])) start++;
  while (end > start + 1 && /\s/.test(text[end - 1])) end--;
  if (UNSPACED.test(text.slice(start, end))) return [start, end];
  const a = LETTER.test(text[start] ?? "") ? LETTERS_BEFORE.exec(text.slice(Math.max(0, start - 40), start))?.[0].length ?? 0 : 0;
  const b = LETTER.test(text[end - 1] ?? "") ? LETTERS_AFTER.exec(text.slice(end, end + 40))?.[0].length ?? 0 : 0;
  return [start - a, end + b];
}

/** Words that belong to no paragraph (a table, the line under a picture), a line for each cell they touch. */
function cells(api: KitApi, from: number, to: number): string {
  const range = api.rangeAt(from, to), within = range?.commonAncestorContainer;
  if (!range || !(within instanceof Element)) return oneLine(written(api, from, to).words);
  const out: string[] = [], walk = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  let cell: Element | null | undefined, formula: Element | null = null;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (!range.intersectsNode(n)) continue;
    const math = n.parentElement!.closest("math");
    if (math && math === formula) continue;
    formula = math;
    const words = math ? flatFormula(math) : n.data.slice(n === range.startContainer ? range.startOffset : 0, n === range.endContainer ? range.endOffset : undefined), box = n.parentElement!.closest("td,th,caption,figcaption,li,p,h1,h2,h3,h4,h5,h6");
    if (box === cell) out[out.length - 1] += words; else out.push(words);
    cell = box;
  }
  return out.map(oneLine).filter(Boolean).join("\n");
}

/** What stands under a heading, up to the next one of its size. */
function underHeading(api: KitApi, h: Block): string {
  const { blocks } = unitsOf(api);
  let i = h.index;
  while (blocks[i + 1] && blocks[i + 1].start < h.end + LONG && !(blocks[i + 1].heading && blocks[i + 1].el.tagName <= h.el.tagName)) i++;
  return lines(api, h.end, blocks[i].end);
}

/** A stretch of the item with its sentences and what is around them. */
export function passageAt(api: KitApi, from: number, to: number): Passage {
  const all = api.text(), units = unitsOf(api), first = units.blockAt(from), last = units.blockAt(Math.max(from, to - 1));
  const section = api.sections().find((s) => s.el && s.start <= from && s.end > from)?.title ?? "";
  if (!first || !last || first.start > from || last.end < to) {
    return { start: from, end: to, text: cells(api, from, to), head: "", tail: "", before: "", after: "", section, about: lines(api, Math.max(0, from - AROUND), Math.min(all.length, to + AROUND), [from, to]), under: "", lang: units.lang };
  }
  // A paragraph's last word touches the next one's first in the text, so growing stops at the paragraph.
  const grown = wholeWords(all, from, to), start = Math.max(first.start, grown[0]), end = Math.min(last.end, grown[1]);
  const mine = units.of(first, "sentence"), theirs = units.of(last, "sentence");
  const i = mine.findIndex((s) => s[1] > start), j = theirs.findIndex((s) => s[1] >= end);
  const s0 = Math.min(start, mine[i]?.[0] ?? start), s1 = Math.max(end, theirs[j]?.[1] ?? end);
  return {
    start, end, section, lang: units.lang,
    text: lines(api, start, end),
    head: squash(written(api, s0, start).words).trimStart(), tail: squash(written(api, end, s1).words).trimEnd(),
    before: i > 0 ? units.text(mine[i - 1]) : "", after: j >= 0 && theirs[j + 1] ? units.text(theirs[j + 1]) : "",
    about: lines(api, Math.max(0, start - AROUND), Math.min(all.length, end + AROUND), [s0, s1]),
    under: first === last && first.heading && !LETTER.test(all.slice(first.start, start) + all.slice(end, first.end)) ? underHeading(api, first) : "",
  };
}

/** What the engine calls the part before the first heading. */
export const FIRST_PART = "Introduction";
/** Words that have no place in the text. */
export const plainPassage = (text: string, section = "", lang = "en"): Passage => ({ start: 0, end: 0, text: oneLine(text), head: "", tail: "", before: "", after: "", section, about: "", under: "", lang });

/** A highlight as a passage, also when its words aren't on the page any more. */
export function passageOf(api: KitApi, h: Highlight): Passage {
  const at = api.get(h.id)?._pos;
  if (at) return passageAt(api, at[0], at[1]);
  if (at === undefined && api.text().slice(h.start, h.end) === h.text) return passageAt(api, h.start, h.end);
  return plainPassage(passageWords(h), h.section === FIRST_PART ? "" : h.section, unitsOf(api).lang);
}

/** The text a passage stands in, a few paragraphs to each side, for the AI to understand it by. */
export const textAround = (api: KitApi, p: Pick<Passage, "start" | "end">, upTo = Infinity) => lines(api, Math.max(0, p.start - AROUND), Math.min(api.text().length, p.end + AROUND, Math.max(p.end, upTo)));

/** The whole sentence (or sentences) a passage stands in. */
export const sentenceOf = (p: Passage) => oneLine(p.head + p.text + p.tail);
export const wordCount = (s: string, lang?: string) => words(s, lang).length;
/** The same, short enough to stand beside an answer. */
export const contextOf = (p: Passage) => clip(sentenceOf(p), CONTEXT_MAX);

/** A word that opens a sentence has a capital there. When the text also writes it small, it isn't a name. */
function asUsual(word: string, about: string): string {
  const small = word[0].toLowerCase() + word.slice(1);
  if (small === word || word.slice(1) !== word.slice(1).toLowerCase()) return word;
  return new RegExp(`(?:^|[^\\p{L}\\p{M}])${small.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{M}])`, "u").test(about) ? small : word;
}

// ── A flashcard ──

/** What a rule of ours fills in of a card. */
export type CardText = Pick<Card, "kind" | "front" | "back" | "context">;
/** As many marked words can be asked for as a gap; more than that is a passage. */
const GAP_WORDS = 6;
/** Words that must be left around a gap, or there is nothing to go by. */
const HOLD = 3;
/** A question longer than this isn't read. */
const FRONT_WORDS = 60;
const CONTEXT_MAX = 600;

/** A sentence that leans on the one before it ("Psychologists call this…") is asked together with it. */
const LEANS = /^["“(]?(?:it|its|this|that|these|those|they|their|he|his|she|her|such|but|and|so|yet|also|instead|then|still|however|therefore)\b|\b(?:call|calls|called|known as|means)\s+(?:this|that|it|these|them)\b/i;

/** The words of a gap without the punctuation at their ends, and never half a word. */
function gap(front: string): { front: string; back: string } | null {
  const m = /^(.*?)\{\{(.+?)\}\}(.*)$/su.exec(front);
  if (!m) return null;
  let [, a, mid, b] = m;
  const open = /^[^\p{L}\p{M}\p{N}]+/u.exec(mid)?.[0] ?? "", close = /[^\p{L}\p{M}\p{N}%°]+$/u.exec(mid)?.[0] ?? "";
  mid = mid.slice(open.length, mid.length - close.length);
  if (!mid) return null;
  a += open; b = close + b;
  if (!UNSPACED.test(mid)) {
    const left = LETTERS_BEFORE.exec(a)?.[0] ?? "", right = LETTERS_AFTER.exec(b)?.[0] ?? "";
    a = a.slice(0, a.length - left.length); b = b.slice(right.length); mid = left + mid + right;
  }
  return { front: `${a}{{${mid}}}${b}`, back: mid };
}
const plain = (s: string) => s.replace(/[{}]/g, "");

/** The passage's sentence with its most telling words left out, or null when nothing in it is worth asking about. */
export function gapFor(p: Passage): CardText | null {
  const long = p.text.slice(0, LONG), text = oneLine(long), sentence = sentenceOf({ ...p, text }), n = wordCount(text, p.lang), whole = wordCount(sentence, p.lang);
  const single = !long.includes("\n") && sentences(sentence, p.lang).length <= 1, fits = whole <= FRONT_WORDS;
  let made: { front: string; back: string } | null = null;
  // A few words marked in a sentence: they are what matters, so they are the gap.
  if (single && fits && n <= GAP_WORDS && whole - n >= HOLD) made = gap(`${plain(p.head)}{{${plain(text)}}}${plain(p.tail)}`);
  if (!made && single) {
    const q = tellingGap(text, p.about, p.lang) ?? (fits ? tellingGap(sentence, p.about, p.lang) : null);
    // Part of a sentence is asked inside the whole of it.
    if (q) made = gap(fits && oneLine(fillGap(q.front)) === oneLine(plain(text)) ? `${plain(p.head)}${q.front}${plain(p.tail)}` : q.front);
  }
  // Several sentences: the one that carries the most, or else another of the strongest.
  if (!made && !single) for (const [a, b] of [...keySentences(long, 1, p.lang), ...keySentences(long, 3, p.lang)]) {
    const q = tellingGap(long.slice(a, b), `${p.about}\n${long.slice(0, a)} ${long.slice(b)}`, p.lang);
    if ((made = q && gap(q.front))) break;
  }
  if (!made) return null;
  const leans = single && p.before && LEANS.test(oneLine(fillGap(made.front))) && whole + wordCount(p.before, p.lang) <= FRONT_WORDS;
  const front = leans ? `${plain(p.before)} ${oneLine(made.front)}` : oneLine(made.front);
  const around = single ? [p.before, sentence, p.after].filter(Boolean).join(" ") : text;
  return { kind: "cloze", front, back: made.back, context: plain(around) === fillGap(front) ? "" : clip(around, CONTEXT_MAX) };
}

/** What a passage is about. */
const termOf = (text: string, lang: string): string => keyTerms(text, 1, lang)[0] ?? "";

/** A plain question about the passage, with the passage as the answer. */
export function questionFor(p: Passage, title: string): CardText {
  const text = oneLine(p.text.slice(0, LONG)), term = termOf(p.text.slice(0, LONG), p.lang), where = p.section || title || "this text";
  return { kind: "basic", front: term ? `What does “${where}” say about ${asUsual(term, `${p.about} ${text}`)}?` : `What did you mark in “${where}”?`, back: clip(text, CONTEXT_MAX), context: "" };
}

/** A heading by itself says little, but it is a good question about what stands under it: the strongest sentences there answer it. */
function headingFor(p: Passage): CardText | null {
  const at = keySentences(p.under, 2, p.lang), name = oneLine(p.text);
  if (!at.length) return null;
  const said = at.map(([a, b], i) => (i ? (p.under.slice(at[i - 1][1], a).trim() ? " … " : " ") : "") + p.under.slice(a, b)).join("");
  return { kind: "basic", front: /[?？]$/.test(name) ? name : `What is “${name}” about?`, back: clip(said, CONTEXT_MAX), context: "" };
}

/** The card for a passage. A few words with no sentence around them (a line in a list) are a term to know. */
export function cardFor(p: Passage, title: string): CardText {
  return headingFor(p) ?? gapFor(p) ?? (wordCount(p.text, p.lang) < HOLD && /\p{L}/u.test(p.text) ? wordCardFor(p) : questionFor(p, title));
}

// ── A word to learn ──

/** Up to this many words are a word or a saying to learn; more is a passage. */
export const PHRASE_WORDS = 8;
export const isPhrase = (p: Pick<Passage, "text" | "lang">) => !p.text.includes("\n") && p.text.length <= 80 && wordCount(p.text, p.lang) <= PHRASE_WORDS;

/** The word as it would stand in a dictionary's margin: without the punctuation around it. */
export function wordOf(p: Passage): string {
  const w = oneLine(p.text).replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "").replace(/[’']s$/u, "");
  return w ? (p.head.trim() ? w : asUsual(w, `${p.about} ${p.tail} ${p.after}`)) : oneLine(p.text);
}

/** The card for a word: the word, what it means (when that is known), and the sentence it stood in. */
export function wordCardFor(p: Passage, meaning = ""): CardText {
  const word = wordOf(p);
  return { kind: "word", front: word, back: meaning, context: wordCount(sentenceOf(p), p.lang) > wordCount(word, p.lang) ? contextOf(p) : "" };
}

// ── An action ──

const ACTION_MAX = 120;
const BULLET = /^\s*(?:[•◦▪●○■*·–—-]+|\(?\d{1,3}[.)]|\(?[a-z]\)|step\s+\d+\s*[:.)–-])\s+/iu;
const LEAD_IN = /^(?:(?:and|but|so|then|also|instead|or)[\s,:]+|(?:first|second|third|next|now|finally|lastly)\s*[,:]\s*)/i;
/** "You should put the phone away" says "Put the phone away"; "The first is to make the step tiny" says "Make the step tiny". */
const ADVICE = /^(?:you\s+(?:should|must|need to|have to|ought to)\s+(?!not\b)|(?:the|one|another|a|my|your|our)\b[^.,;:]{0,60}?\bis to\s+(?!(?:be|what|which|whom|some|the|a|an)\b))/i;
/** How a sentence that says what to do often gives itself away. */
const DO = /\b(?:should|must|need to|have to|ought to|is to|make sure|remember to|try|avoid|never|always|don[’']t|let[’']s)\b/i;

/** A passage tidied to one short line that says what to do. */
export function actionFor(p: Pick<Passage, "text" | "lang">): string {
  const rows = p.text.slice(0, LONG).split("\n").map((x) => oneLine(x.replace(BULLET, ""))).filter(Boolean);
  const parts = rows.flatMap((x) => sentences(x, p.lang).map(([a, b]) => x.slice(a, b)));
  // The sentence that gives the advice, else the first one that is more than a word or two ("Wait. The waiting…").
  const said = parts.find((x) => DO.test(x)) ?? parts.find((x) => wordCount(x, p.lang) > 2) ?? parts[0] ?? rows[0] ?? "";
  const bare = said.replace(/^["“‘']([^"“”]+)["”’']$/u, "$1").replace(LEAD_IN, "").replace(ADVICE, "").replace(/[.,;:।॥]+(["”’']?)$/u, "$1").trim() || said;
  return bare && clip(bare[0].toUpperCase() + bare.slice(1), ACTION_MAX);
}
