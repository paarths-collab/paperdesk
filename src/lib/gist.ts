// The gist of a text without any AI: its key terms, its key sentences and a gap question about one of them. Nothing is
// written here, only picked out of the text, so it can't be wrong about what the text says, only about what matters
// most. Recaps, summaries and questions use it when AI is off, not set up or out of reach.
import type { Place } from "./search";
import { sentences, words } from "./sentences";

// Words that say little by themselves.
const EMPTY = new Set((
  "a an the this that these those there here it its itself he him his she her hers they them their theirs we us our ours you your yours i me my mine one ones " +
  "is are was were be been being am do does did done doing have has had having will would shall should can could may might must ought " +
  "and or but nor so yet if then than as of in on at to for from by with without within into onto over under above below between among through during before after " +
  "again against about around across along up down off out not no yes only very too also just even still already always never often sometimes ever once twice " +
  "what which who whom whose when where why how all any both each every few more most other others another some such own same much many less least little " +
  "because while although though since unless until whether however therefore thus hence rather quite really almost perhaps maybe " +
  "say says said tell told make makes made making take takes took taken get gets got give gives gave given go goes went gone come comes came " +
  "see sees saw seen look looks looked know knows knew known think thinks thought want wants wanted use uses used using find finds found keep keeps kept let lets put puts " +
  "thing things something anything nothing everything someone anyone everyone people person way ways time times day days year years lot lots kind kinds sort part parts " +
  "new old good better best great big small long short high low first second third last next two three four five many several enough own able like well back away " +
  "don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't cannot couldn't shouldn't haven't hasn't hadn't it's that's there's he's she's they're we're you're i'm i've you've we've they've " +
  "और या लेकिन का के की को से में पर है हैं था थे थी हो होता होती होते कि यह वह ये वे इस उस एक भी ही नहीं तो जो जब तब अपने अपनी अपना कर करना करने करता करती करते किया गया गई लिए साथ हर कुछ सब बहुत"
).split(" "));

// \p{M}: the vowel signs of Hindi and its like stand after their letter and belong to the word.
export const bare = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "").replace(/[’']s$/u, "");
/** One form for a word and its plural, so "habits" and "habit" count together. */
const stem = (w: string) => { const s = w.toLowerCase().replace(/’/g, "'"); return s.length > 4 && /[^su]s$/.test(s) ? (s.endsWith("ies") ? s.slice(0, -3) + "y" : s.slice(0, -1)) : s; };
/** A word that says something by itself. */
export const full = (w: string) => w.length > 2 && !EMPTY.has(w.toLowerCase().replace(/’/g, "'")) && /\p{L}/u.test(w);

export interface Term { text: string; score: number; key: string }
interface Counted { terms: Term[]; scores: Map<string, number> }

function count(text: string, lang?: string): Counted {
  const seen = new Map<string, { n: number; as: Map<string, number>; name: number }>(), pairs = new Map<string, { n: number; as: string; parts: [string, string] }>();
  let before = "", beforeEnd = -1;
  for (const [a, b] of words(text, lang)) {
    const raw = text.slice(a, b), w = bare(raw);
    if (!full(w)) { before = ""; continue; }
    const key = stem(w), row = seen.get(key) ?? { n: 0, as: new Map(), name: 0 };
    row.n++; row.as.set(w, (row.as.get(w) ?? 0) + 1);
    const opens = a === 0 || /[.!?…।:\n]["'”’)\]]*\s*$/.test(text.slice(Math.max(0, a - 6), a));
    if (/^\p{Lu}/u.test(w) && !opens) row.name++;
    seen.set(key, row);
    if (before && a - beforeEnd <= 1 && !/^[^\p{L}\p{N}]/u.test(raw)) {
      const k = `${stem(before)} ${key}`, p = pairs.get(k) ?? { n: 0, as: `${before} ${w}`, parts: [stem(before), key] };
      p.n++; pairs.set(k, p);
    }
    before = /[^\p{L}\p{M}\p{N}’']$/u.test(raw) ? "" : w; beforeEnd = b;
  }
  const scores = new Map<string, number>();
  for (const [k, r] of seen) scores.set(k, (r.n + r.name * 0.5) * (k.length > 7 ? 1.25 : 1));
  // Two words that keep standing together ("working memory") are one term, worth more than either.
  const together = [...pairs.entries()].filter(([, p]) => p.n > 1);
  const inPair = new Map<string, number>();
  for (const [, p] of together) for (const x of p.parts) inPair.set(x, (inPair.get(x) ?? 0) + p.n);
  const terms: Term[] = together.map(([key, p]) => ({ key, text: p.as, score: ((scores.get(p.parts[0]) ?? 0) + (scores.get(p.parts[1]) ?? 0)) * 0.8 + p.n }));
  for (const [key, r] of seen) if (r.n - (inPair.get(key) ?? 0) > 0) terms.push({ key, text: [...r.as].sort((x, y) => y[1] - x[1])[0][0], score: scores.get(key)! });
  return { terms: terms.sort((x, y) => y.score - x.score), scores };
}

/** What a text keeps talking about, most important first, written as in the text. */
export const keyTerms = (text: string, n = 8, lang?: string): string[] => count(text, lang).terms.slice(0, n).map((t) => t.text);

/** Sentences that lean on the one before make little sense alone. */
export const LEANS = /^["“(]?(it|this|that|these|those|they|he|she|him|her|such|but|and|so|yet|also|instead|then|still|however|therefore|because|यह|वह|ये|वे|लेकिन|और)(?![\p{L}\p{M}\p{N}])/iu;
const SIGNAL = /\b(is called|are called|known as|means that|the key|the main|the point|most important|in short|in other words|as a result|the reason|because|we found|studies show|research shows|evidence|therefore|the strongest|the first|must|should)\b/i;

/** The sentences that carry the most of a text, in reading order, as places in it. Headings and very short lines are passed over. */
export function keySentences(text: string, n = 3, lang?: string): Place[] {
  const { scores } = count(text, lang), all: { at: Place; keys: Set<string>; score: number }[] = [];
  const paras = [...text.matchAll(/[^\n]+/g)];
  paras.forEach((m, p) => {
    const list = sentences(m[0], lang);
    list.forEach(([a, b], i) => {
      const s = m[0].slice(a, b), ws = words(s, lang).map(([x, y]) => bare(s.slice(x, y))), keys = new Set(ws.filter(full).map(stem));
      if (ws.length < 6 || !/[.!।。…]["'”’)\]]*$/.test(s)) return;
      const sum = [...keys].reduce((t, k) => t + Math.min(12, scores.get(k) ?? 0), 0);
      let score = sum / Math.sqrt(Math.max(8, ws.length));
      if (i === 0) score *= 1.15;
      if (p === 0 && i === 0) score *= 1.1;
      if (SIGNAL.test(s)) score *= 1.25;
      if (LEANS.test(s)) score *= 0.7;
      if (ws.length > 45) score *= 0.75;
      all.push({ at: [m.index + a, m.index + b], keys, score });
    });
  });
  const out: typeof all = [];
  while (out.length < n && all.length) {
    // Each next one should add something: words already covered count for little.
    let best = 0, top = -1;
    all.forEach((s, i) => {
      const same = out.reduce((m, o) => Math.max(m, [...s.keys].filter((k) => o.keys.has(k)).length / Math.max(1, s.keys.size)), 0), v = s.score * (1 - same * 0.8);
      if (v > top) { top = v; best = i; }
    });
    out.push(...all.splice(best, 1));
  }
  return out.map((s) => s.at).sort((a, b) => a[0] - b[0]);
}

const NAMED = /\b(?:is|are|was|were|calls?|called|named|known as|term(?:ed)?)\s+(?:this\s+)?(?:the\s+|an?\s+)?([\p{L}’'-]+(?:\s+[\p{L}’'-]+)?)\s*[.,;:]/u;

/**
 * A sentence with its most telling words taken out: "Psychologists call this the {{testing effect}}." Null when nothing in it is
 * worth asking about. `about` is the text around it, which shows what matters there.
 */
export function gapQuestion(sentence: string, about = "", lang?: string): { front: string; back: string } | null {
  const s = sentence.replace(/[{}]/g, "").replace(/\s+/g, " ").trim(), ws = words(s, lang);
  if (ws.length < 5 || ws.length > 60) return null;
  const { terms } = count(`${about}\n${s}`, lang), low = s.toLowerCase();
  const cut = (a: number, b: number) => ({ front: `${s.slice(0, a)}{{${s.slice(a, b)}}}${s.slice(b)}`, back: s.slice(a, b) });
  const at = (t: string) => { const m = new RegExp(`(?<![\\p{L}\\p{N}])${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{M}\\p{N}])`, "u").exec(low); return m ? m.index : -1; };
  // A name being given to something, then a figure, then the most important term.
  const named = /\b(call|called|known as|term)/i.test(s) ? NAMED.exec(s) : null;
  if (named && named[1].split(" ").some((w) => full(bare(w)))) { const i = named.index + named[0].indexOf(named[1], named[0].search(/\s/)); return cut(i, i + named[1].length); }
  const figure = /(?<![\p{L}\p{N}])\d[\d.,]*(?:\s?%|\s(?:per cent|percent|million|billion|years?|days?|weeks?|months?|hours?|minutes?))?/u.exec(s);
  if (figure && figure.index > 0) return cut(figure.index, figure.index + figure[0].replace(/[.,]$/, "").length);
  let again: ReturnType<typeof cut> | null = null;
  for (const t of terms) {
    const i = at(t.text);
    // Not the first word: a sentence that begins with a blank gives no hold. Nor, if possible, one that the sentence says again.
    if (i <= 0) continue;
    if (low.indexOf(t.text.toLowerCase(), i + 1) < 0) return cut(i, i + t.text.length);
    again ??= cut(i, i + t.text.length);
  }
  return again;
}
