// The passages of a text, or of many, that have to do with a question. Found on this device, so that a long book or
// a whole library never has to be sent anywhere, and useful without AI too: it answers "where did I read about that?".
//
// Texts are cut into passages of about 200 words. A passage counts for more the more of the question's words it has
// (in any form, see stem.ts), the rarer those words are, and the shorter it is: the usual way of ranking (BM25), with
// a little extra for words that stand together, for headings, and for being near the place that is being read.
import { bare, full } from "./gist";
import { fold, type Place } from "./search";
import { words } from "./sentences";
import { plainHindi, stem } from "./stem";

// ── The question ──

interface Word { key: string; weight: number; said: string }
export interface Question {
  text: string;
  /** The words to look for, each with the form it is compared by. */
  words: Word[];
  /** Finds what may be one of them; `stem` decides. */
  find: RegExp | null;
}

const ESCAPE = /[.*+?^${}()|[\]\\]/g;
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/; // Thai, Japanese, Chinese…: no spaces between words

/** What every form of the word begins with, as a pattern. */
function beginning(said: string, key: string): string {
  if (/[\u0900-\u097f]/.test(said)) {
    // Letters may have a dot under them, and the sound "n" before a consonant is written in several ways.
    return [...key].map((c) => (c === "ं" ? "(?:[ंँ]|[ङञणनम]्)" : /[क-ह]/.test(c) ? c + "\u093c?" : c) + "[\\u200c\\u200d]?").join("");
  }
  let n = 0;
  while (n < key.length && n < said.length && key[n] === said[n]) n++;
  return said.slice(0, Math.max(1, n > 3 && n === key.length && /[iy]$/.test(key) ? n - 1 : n)).replace(ESCAPE, "\\$&");
}

/** Words of questions about the whole, which say nothing about where to look: "What is this about?", "Summarise the chapter so far". */
const ABOUT_ALL = new Set(("summarise summarize summarised summarized summarising summarizing summary summaries sum overview gist recap main point points idea ideas key important importance message moral takeaway takeaways lesson lessons " +
  "topic topics theme themes subject content contents chapter chapters section sections book article text story paper essay page pages author writer far happened happens happen happening explain explained describe described " +
  "remember learn learned learnt understand mean means meaning please whole entire brief briefly short simple simply plain word words sentence sentences paragraph paragraphs " +
  "सारांश संक्षेप सार मुख्य विचार बात बातें अध्याय किताब लेख कहानी बताओ बताइए बताएं समझाओ समझाइए समझाएं हुआ").split(" ").map(fold));
const general = (w: string) => ABOUT_ALL.has(fold(w));

/** What someone says about their own reading, not about the thing they ask for: "What have I read about … in all my books?" */
const ASIDE = new RegExp([
  "\\b(?:have|did|do|had) i (?:ever |already )?(?:read|highlight(?:ed)?|noted?|saved?|learn(?:ed|t)?|mark(?:ed)?|wr(?:ite|itten)|know)\\b",
  "\\bi(?:'ve| have| had)? (?:ever |already )?(?:read|highlighted|noted|saved|learned|learnt|marked|wrote|written)\\b",
  "\\b(?:across|in|from|among|of) (?:all )?(?:of )?my (?:books?|articles?|notes?|highlights?|library|reading|texts?|items?)\\b", "\\bmy (?:books|articles|notes|highlights|library)\\b",
  "मैंने", "मेरी (?:सभी |सारी )?किताब(?:ों|ें)?(?: में)?", "मेरे (?:नोट्स|लेख(?:ों)?)(?: में)?", "पढ़ा (?:है|था)", "पढ़ा (?:है|था)",
].join("|"), "gi");

/**
 * Reads a question. `also` are other words for the same thing (from the person or the AI); they count half.
 * Words that say little ("what does the … about") are left out, unless there is nothing else.
 */
export function question(text: string, { also = [], lang }: { also?: string[]; lang?: string } = {}): Question {
  const read = (s: string) => words(s, lang).map(([a, b]) => bare(s.slice(a, b))).filter(Boolean);
  const straight = text.replace(/[‘’]/g, "'"), all = read(straight.replace(ASIDE, " ")), telling = all.filter((w) => full(w) || /\d/.test(w) || (/^\p{Lu}{2}/u.test(w) && w.length === 2) || (UNSPACED.test(w) && w.length > 1));
  const seen = new Map<string, Word>();
  const take = (list: string[], weight: number) => { for (const w of list) { const said = fold(w), key = stem(said); if (key && !seen.has(key)) seen.set(key, { key, weight, said }); } };
  const specific = telling.filter((w) => !general(w));
  take(specific.length ? specific : telling, 1);
  take(also.flatMap(read).filter((w) => full(w) || /\d/.test(w)), 0.5);
  const list = [...seen.values()];
  const spaced = list.filter((w) => !UNSPACED.test(w.key)), run = list.filter((w) => UNSPACED.test(w.key));
  const ways = [...(spaced.length ? [`(?<![\\p{L}\\p{M}\\p{N}])(?:${[...new Set(spaced.map((w) => beginning(w.said, w.key)))].join("|")})[\\p{L}\\p{M}\\p{N}\\u200c\\u200d]*`] : []), ...run.map((w) => w.said.replace(ESCAPE, "\\$&"))];
  return { text, words: list, find: ways.length ? new RegExp(ways.join("|"), "gu") : null };
}

/** Is the question about the text as a whole? Then `spread` gives better material than `retrieve`. */
export function aboutAll(text: string, lang?: string): boolean {
  const s = text.replace(/[‘’]/g, "'").replace(ASIDE, " "), telling = words(s, lang).map(([a, b]) => bare(s.slice(a, b))).filter((w) => full(w) || /\d/.test(w));
  return telling.every(general);
}

/** Words that name the text as a whole. "Why?" and "What does this mean?" are general too, but are about what came before. */
const THE_WHOLE = new Set(("summarise summarize summarised summarized summarising summarizing summary summaries sum overview gist recap main points ideas theme themes takeaway takeaways message moral topics lessons " +
  "book article text story paper essay chapters sections सारांश संक्षेप सार मुख्य किताब लेख कहानी").split(" ").map(fold));

/** After "this", "that" or "it": it goes on to name the whole ("this very long article", "it all"). */
const NAMING = "\\s+(?:(?!(?:for|in|from|of|about|on|at|to|with|within|by|and|or|the|a|an|as)\\b)[\\p{L}’'-]+\\s+){0,3}?(?:all|whole|entire|book|article|text|story|essay|paper|chapter|document|piece)\\b";
/** A question that points at something: "this paragraph", "the last sentence", "here", "summarise this", "the gist of that". */
const POINTS = new RegExp([
  "\\b(?:this|that|these|those)\\s+(?:[\\p{L}-]+\\s+)?(?:paragraph|sentence|passage|page|word|section|line|part|bit)s?\\b",
  "\\bthe\\s+(?:(?:last|next|previous|first|second|above)\\s+)?(?:paragraph|sentence|passage|page|word|section|line|part|bit)\\b",
  "\\bhere\\b",
  // ("All of this", "the whole of it" and "this as a whole" ask for everything.)
  `\\b(?:summari[sz]e|sum up|recap|(?<!\\b(?:all|whole|entirety)\\s)of)\\s+(?:this|that|it)\\b(?!${NAMING}|\\s+(?:as a whole|in full)\\b)`,
  "\\bsum\\s+(?:this|that|it)\\s+up\\b",
  // "What does this mean in the article?": "this" stands for something there, and the rest says where.
  "\\b(?:does|did|do|would|is|was|are)\\s+(?:this|that|it|these|those)\\s+(?:(?:so|really|actually|very)\\s+)?(?:mean|matter|important|significant|relevant)\\b",
  "(?:इस|उस) (?:पैराग्रा|अनुच्छेद|वाक्य|पन्ने|पृष्ठ|शब्द|हिस्से|भाग)", "यहाँ|यहां",
].join("|"), "iu");
/** "In the story" says where something is, not that the whole of it is asked about. */
const WITHIN = /\b(?:in|from|within)\s+(?:the|this|that)\s+(?:text|story)\b/gi;

/** "Section by section" says how to go through it, not which section. */
const EACH = /\b(paragraph|sentence|section|page|line|part|chapter)[\s-]+by[\s-]+\1\b/gi;

/** Does the question name the whole text and nothing in particular in it? */
export function asksForAll(text: string, lang?: string): boolean {
  const asked = text.replace(EACH, " ");
  if (!aboutAll(asked, lang) || POINTS.test(asked)) return false;
  const said = asked.replace(WITHIN, " ");
  return words(said, lang).some(([a, b]) => THE_WHOLE.has(fold(bare(said.slice(a, b)))));
}

// ── The passages of a text ──

/** Characters in a passage: about 200 words. */
export const PASSAGE = 1100;
const isHeading = (line: string) => line.length < 90 && !/[.!?।…:;,"”’)]$/.test(line);

/** Cuts a text into passages at paragraphs; a heading goes with what follows it, a very long paragraph is cut at sentences. */
export function cut(text: string, size = PASSAGE, from = 0, to = text.length): Place[] {
  const out: Place[] = [], most = size * 1.4;
  // The passage so far, and the heading it ends with (if it does) with the end of the text before that.
  let a = -1, b = -1, head = -1, beforeHead = -1;
  const close = () => { if (a >= 0) out.push([a, b]); a = head = -1; };
  /** The passage ends before the next line; a heading that came last goes over to the next passage. */
  const split = () => { if (head > a) { out.push([a, beforeHead]); a = head; } else if (head !== a || b - a > size * 0.5) close(); };
  for (let at = from; at < to;) {
    const nl = text.indexOf("\n", at), stop = nl < 0 || nl > to ? to : nl;
    let x = at, y = stop;
    at = stop + 1;
    while (x < y && /\s/.test(text[x])) x++;
    while (y > x && /\s/.test(text[y - 1])) y--;
    if (x === y) continue;
    const heading = y - x < 90 && isHeading(text.slice(x, y));
    if (a >= 0 && (y - a > most || (heading && b - a > size * 0.3))) split();
    while (y - x > most) {
      const piece = text.slice(x, x + most);
      let end = 0;
      for (const m of piece.matchAll(/[.!?…।。！？]["'”’)\]]*(?:\s+|$)/g)) { if (m.index > size * 0.4) end = m.index + m[0].length; if (end >= size) break; }
      if (!end) end = piece.lastIndexOf(" ") + 1 || piece.length;
      if (/[\uD800-\uDBFF]/.test(piece[end - 1])) end--; // never half a character such as an emoji
      if (a < 0) a = x;
      b = x + piece.slice(0, end).trimEnd().length;
      close();
      x += end;
      while (x < y && /\s/.test(text[x])) x++;
    }
    if (x >= y) continue;
    if (a < 0) a = x;
    if (!heading) head = -1;
    else if (head < 0) { head = x; beforeHead = b; }
    b = y;
    if (!heading && b - a >= size) close();
  }
  close();
  return out;
}

/** What a look through one text brought up: enough to rank its passages among those of other texts. */
export interface Looked<T = unknown> {
  /** Whatever the caller wants back with a passage (an item, a note). */
  of: T;
  /** How much a passage from here counts compared with others (1 = the same). */
  weight: number;
  /** All its passages, and their characters together. */
  passages: number;
  chars: number;
  /** `pairs`: how often word i stands right after word i - 1. */
  hits: { start: number; end: number; tf: number[]; pairs: number[] | null }[];
}
export interface LookOptions {
  /** Nothing from here on is looked at (what hasn't been read yet). */
  upTo?: number;
  /** Where sections begin, with their titles: a word in the title counts a little for all of the section. */
  titles?: { at: number; text: string }[];
  weight?: number;
  signal?: AbortSignal;
}

const STEP = 150_000; // characters looked at in one go: well under a frame or two
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** Looks through a text for the question's words, in steps, so that a whole book doesn't hold up the page. */
export async function look<T>(text: string, q: Question, of: T, { upTo = text.length, titles = [], weight = 1, signal }: LookOptions = {}): Promise<Looked<T>> {
  const end = Math.max(0, Math.min(upTo, text.length)), found: Looked<T> = { of, weight, passages: 0, chars: 0, hits: [] }, n = q.words.length;
  if (!q.find || !end) return found;
  const which = new Map<string, number>(q.words.map((w, i) => [w.key, i])), known = new Map<string, number>();
  const number = (form: string) => { let i = known.get(form); if (i === undefined) known.set(form, (i = which.get(stem(form)) ?? -1)); return i; };
  const count = (part: string) => { const tf: number[] = Array(n).fill(0); let any = false; for (const m of fold(part).matchAll(q.find!)) { const i = number(m[0]); if (i >= 0) { tf[i]++; any = true; } } return any ? tf : null; };
  const heads = titles.map((t) => ({ at: t.at, tf: count(t.text) })).sort((a, b) => a.at - b.at);
  let head = -1, last = performance.now();
  for (let from = 0; from < end;) {
    signal?.throwIfAborted();
    // A step ends at a line's end, so that no passage is cut in two for it (in a text without lines, at a space).
    let to = from + STEP * 1.2 < end ? text.indexOf("\n", from + STEP) : end;
    if (to < 0 || to > from + STEP * 2) to = text.lastIndexOf(" ", from + STEP);
    if (to <= from || to > end) to = Math.min(end, from + STEP);
    const places = cut(text, PASSAGE, from, to), folded = fold(text.slice(from, to));
    found.passages += places.length;
    let p = 0, tf: number[] | null = null, pairs: number[] | null = null, before = -1, beforeEnd = -9;
    const close = () => {
      const [a, b] = places[p];
      while (head + 1 < heads.length && heads[head + 1].at <= a) head++;
      const title = heads[head]?.tf;
      if (tf || title) found.hits.push({ start: a, end: b, tf: (tf ?? Array<number>(n).fill(0)).map((x, i) => x + (title?.[i] ? (x ? 1 : 0.5) : 0)), pairs });
      tf = null; pairs = null; before = -1;
    };
    for (const m of folded.matchAll(q.find)) {
      const i = number(m[0]), at = from + m.index;
      if (i < 0) continue;
      while (p < places.length && at >= places[p][1]) { close(); p++; }
      if (p >= places.length) break;
      tf ??= Array<number>(n).fill(0);
      tf[i]++;
      if (before >= 0 && i === before + 1 && at - beforeEnd <= 2) (pairs ??= Array<number>(n).fill(0))[i]++;
      before = i; beforeEnd = at + m[0].length;
    }
    for (; p < places.length; p++) close();
    for (const [a, b] of places) found.chars += b - a;
    from = to;
    if (from < end && performance.now() - last > 12) { await breathe(); last = performance.now(); }
  }
  return found;
}

// ── Ranking ──

export interface Passage<T = unknown> { of: T; start: number; end: number; score: number; /** Which of the question's words are in it. */ has: string[] }
export interface RankOptions {
  /** How many passages at most, how many characters together, and how many from one text. */
  max?: number;
  budget?: number;
  perText?: number;
  /** The place being read (for a question about one text). */
  near?: number;
}

const K = 1.3, B = 0.6;

/** The best passages of everything that was looked through, best first. Two from the same text have to be worth it. */
export function rank<T>(looked: Looked<T>[], q: Question, { max = 8, budget = Infinity, perText = Infinity, near }: RankOptions = {}): Passage<T>[] {
  const all = looked.reduce((s, l) => s + l.passages, 0), average = looked.reduce((s, l) => s + l.chars, 0) / Math.max(1, all);
  const idf = q.words.map((_, i) => { const n = looked.reduce((s, l) => s + l.hits.filter((h) => h.tf[i] >= 1).length, 0); return Math.log(1 + (all - n + 0.5) / (n + 0.5)); });
  const own = q.words.filter((w) => w.weight === 1).length || 1;
  const list = looked.flatMap((l) => l.hits.map((h) => {
    let score = 0, covered = 0;
    q.words.forEach((w, i) => { const tf = h.tf[i]; if (tf) { score += w.weight * idf[i] * (tf * (K + 1)) / (tf + K * (1 - B + (B * (h.end - h.start)) / average)); if (w.weight === 1 && tf >= 1) covered++; } });
    // Two of the question's words side by side ("working memory") mean more than each of them somewhere.
    h.pairs?.forEach((n, i) => { if (n) score += 0.9 * Math.min(idf[i], idf[i - 1]) * (n > 1 ? 1.3 : 1); });
    score *= (0.5 + (0.5 * covered) / own) * l.weight;
    if (near !== undefined) score *= 1 + 0.3 * Math.exp(-Math.abs((h.start + h.end) / 2 - near) / 15_000);
    return { of: l.of, from: l, start: h.start, end: h.end, score, has: q.words.filter((_, i) => h.tf[i] > 0).map((w) => w.said) };
  })).filter((p) => p.has.length && p.score > 0).sort((a, b) => b.score - a.score);
  const out: Passage<T>[] = [], used = new Map<Looked<T>, number>();
  let left = budget;
  // Take the best again and again; each further one of the same text counts for a little less.
  const pool = list.slice(0, 400);
  while (out.length < max && pool.length) {
    let best = -1, top = 0;
    pool.forEach((p, i) => { const s = p.score * (looked.length > 1 ? 0.85 ** (used.get(p.from) ?? 0) : 1); if (s > top) { top = s; best = i; } });
    if (best < 0) break;
    const [{ from, ...p }] = pool.splice(best, 1), n = used.get(from) ?? 0;
    if (n >= perText || p.end - p.start > left) continue;
    left -= p.end - p.start;
    used.set(from, n + 1);
    out.push(p);
  }
  return out;
}

/** The passages of one text that have to do with a question, best first. */
export async function retrieve(text: string, q: Question | string, options: LookOptions & RankOptions = {}): Promise<Passage<null>[]> {
  const asked = typeof q === "string" ? question(q) : q;
  return rank([await look(text, asked, null, options)], asked, options);
}

/**
 * For a question about the whole ("Summarise it so far"): how each section opens, or evenly spread passages when there
 * are too many for the budget or none are known. In reading order.
 */
export function spread(text: string, { upTo = text.length, budget = 24_000, starts = [] }: { upTo?: number; budget?: number; starts?: number[] } = {}): Place[] {
  const all = cut(text, PASSAGE, 0, Math.min(upTo, text.length)), total = all.reduce((n, [a, b]) => n + b - a, 0);
  if (total <= budget) return all;
  const opens = starts.length > 1 ? [...new Set(starts.filter((s) => s < upTo).map((s) => all.findIndex(([, b]) => b > s)).filter((i) => i >= 0))] : all.map((_, i) => i);
  const room = Math.max(1, Math.floor(budget / PASSAGE)), step = Math.max(1, opens.length / room);
  const out = new Set<number>();
  for (let i = 0; i < opens.length && out.size < room; i += step) out.add(opens[Math.floor(i)]);
  // Room left: how each section goes on.
  for (let next = 1; next < 4 && out.size < room; next++) for (const i of opens) { if (out.size >= room) break; if (i + next < all.length) out.add(i + next); }
  let left = budget;
  return [...out].sort((a, b) => a - b).map((i) => all[i]).filter(([a, b]) => (left -= b - a) >= 0);
}
