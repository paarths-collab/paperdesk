// Finding words in a text the way people look for them: in any order, whatever the case and accents, by the
// beginning of a word, and "in quotes" exactly as they stand. It works on a folded copy of the text, in any script.
import { fold } from "../search";

// ── The folded copy ───────────────────────────────────────────────────
/** A text ready to be searched. `folded` is shorter than the text where signs were left out (`gone` says where). */
export interface Searchable { text: string; folded: string; gone: number[] }

/** Letters that are written in more than one way, each as one letter, so that places stay the same. */
const SAME: Record<string, string> = {
  "ø": "o", "ł": "l", "đ": "d", "ħ": "h", "ŧ": "t", "ı": "i", "ς": "σ", "ё": "е",
  "\u0901": "\u0902", // हँस and हंस
  "\u0622": "\u0627", "\u0623": "\u0627", "\u0625": "\u0627", "\u0671": "\u0627", "\u0649": "\u064a", "\u06cc": "\u064a", "\u06a9": "\u0643", "\u0629": "\u0647",
};
/** Those, accented Greek, and Indian letters that hold their dot (ज़, ड़) in one sign. */
const VARIANTS = /[øłđħŧıςё\u0901\u0622\u0623\u0625\u0629\u0649\u0671\u06a9\u06cc\u0390\u03ac-\u03b0\u03ca-\u03ce\u1f00-\u1fff\u0929\u0931\u0934\u0958-\u095f\u09dc\u09dd\u09df\u0a33\u0a36\u0a59-\u0a5b\u0a5e\u0b5c\u0b5d]/g;
/** Signs that change nothing about which word it is: accents and dots written on their own, vowel points, soft hyphens, joiners. */
const EXTRA = "[\\u00ad\\u0300-\\u036f\\u0591-\\u05bd\\u05bf\\u05c1\\u05c2\\u05c4\\u05c5\\u05c7\\u0610-\\u061a\\u0640\\u064b-\\u065f\\u0670\\u06d6-\\u06dc\\u06df-\\u06e8\\u06ea-\\u06ed\\u093c\\u09bc\\u0a3c\\u0abc\\u0b3c\\u0cbc\\u200b-\\u200f\\u2060-\\u2064\\ufeff]";
const HAS_EXTRA = new RegExp(EXTRA), EXTRAS = new RegExp(EXTRA, "g");
const NONE: number[] = [];

export function searchable(text: string): Searchable {
  const same = fold(text).replace(VARIANTS, (c) => SAME[c] ?? c.normalize("NFD")[0]);
  if (!HAS_EXTRA.test(same)) return { text, folded: same, gone: NONE };
  const gone: number[] = [];
  const folded = same.replace(EXTRAS, (_c, at: number) => { gone.push(at - gone.length); return ""; });
  return { text, folded, gone };
}

/** How many of the numbers (in rising order) are at most `x`. */
export function countUpTo(list: readonly number[], x: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= x) lo = m + 1; else hi = m; }
  return lo;
}
/** The place in the text itself of a place in its folded copy. */
export const placeIn = (s: Searchable, at: number) => (s.gone.length ? at + countUpTo(s.gone, at) : at);

// ── Words ─────────────────────────────────────────────────────────────
const BETWEEN = 1, WORD = 2, RUNNING = 3;
const isWord = /[\p{L}\p{M}\p{N}]/u;
/** Scripts written without spaces between the words: a match can start anywhere. */
const isRunning = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u30fc\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const kinds = new Uint8Array(65_536); // worked out once per letter; 0 = not looked at yet
function kindAt(s: string, i: number): number {
  const code = s.charCodeAt(i);
  if (kinds[code]) return kinds[code];
  const c = String.fromCharCode(code);
  return (kinds[code] = isRunning.test(c) ? RUNNING : isWord.test(c) ? WORD : BETWEEN);
}
const startsWord = (s: string, i: number) => i === 0 || kindAt(s, i - 1) !== WORD || kindAt(s, i) === RUNNING;
/** Where the word ends that has been matched up to `i`. */
function wordEnd(s: string, i: number): number {
  if (kindAt(s, i - 1) !== WORD) return i;
  while (i < s.length && kindAt(s, i) === WORD) i++;
  return i;
}

/** Goes through the words of a folded text (not in scripts without spaces, where nothing says where a word ends). */
export function eachWord(s: string, tell: (word: string) => void): void {
  for (let i = 0; i < s.length;) {
    if (kindAt(s, i) !== WORD) { i++; continue; }
    const from = i;
    while (i < s.length && kindAt(s, i) === WORD) i++;
    tell(s.slice(from, i));
  }
}

// ── What was typed ────────────────────────────────────────────────────
/** One thing to look for: a word, or words that belong together ("in quotes", mind-wandering, don't). */
export interface Term {
  words: string[];
  /** For each word: does an apostrophe come before it? Then it has to be there in the text as well. */
  tight: boolean[];
  /** In quotes: these words and no other endings. */
  exact: boolean;
  /** The last word may still be going on: every word that begins with it counts. */
  open: boolean;
  /** Signs without letters (€, →) are looked for just as they are. */
  sign?: true;
  /** As it was typed, to be able to suggest a search without it. */
  typed: string;
}
const MAX_TERMS = 24;

/** A search as it is typed, in terms. The very last word is taken as a beginning. */
export function readQuery(q: string): Term[] {
  const typed = searchable(q), s = typed.folded.trimEnd(), terms: Term[] = [], seen = new Map<string, Term>();
  for (const m of s.matchAll(/"([^"]*)("?)|[^\s"]+/g)) {
    const parts = [...(m[1] ?? m[0]).matchAll(/('?)([\p{L}\p{M}\p{N}]+)/gu)], end = m.index + m[0].length;
    if (!parts.length) continue;
    const term: Term = {
      words: parts.map((p) => p[2]), tight: parts.map((p, i) => i > 0 && !!p[1]), exact: m[1] !== undefined, open: end === s.length && !m[2],
      typed: q.slice(placeIn(typed, m.index), placeIn(typed, end)),
    };
    const key = `${term.exact} ${term.words.join(" ")}`, same = seen.get(key);
    if (same) { same.open ||= term.open; continue; }
    seen.set(key, term);
    if (terms.length < MAX_TERMS) terms.push(term);
  }
  const sign = terms.length ? "" : s.replace(/"/g, " ").trim().replace(/\s+/g, " ");
  return sign ? [{ words: [sign], tight: [false], exact: true, open: false, sign: true, typed: q.trim() }] : terms;
}
/** One letter is too little to look inside texts for (a single sign of a script like Chinese says enough). */
export const tooShort = (terms: Term[]) => terms.length > 0 && terms.every((t) => !t.sign && t.words.join("").length < 2 && kindAt(t.words[0], 0) === WORD);

// ── Where it is ───────────────────────────────────────────────────────
/** One place of a term in a folded text. `fit` is 1 for the word itself, less for another ending or a longer word. */
export interface Hit { start: number; end: number; fit: number }

/** How many letters more a finished word may have in the text: read → reading, book → books, but not in → interest. */
const endings = (w: string) => (/^\p{N}/u.test(w) || w.length < 2 ? 0 : w.length === 2 ? 1 : 3);

function hitAt(s: string, t: Term, start: number): Hit | null {
  let i = start;
  for (let k = 0; ; k++) {
    const w = t.words[k];
    if (k) {
      const from = i;
      if (t.tight[k]) { if (s[i] !== "'") return null; i++; }
      else while (i < s.length && i - from < 12 && kindAt(s, i) === BETWEEN) i++;
      if ((i === from && !startsWord(s, i)) || !s.startsWith(w, i)) return null;
    }
    i += w.length;
    const end = wordEnd(s, i), more = end - i;
    if (k < t.words.length - 1) { if (more) return null; continue; }
    if (!more) return { start, end, fit: 1 };
    if (more <= (t.exact ? 0 : endings(w))) return { start, end, fit: 0.9 };
    return t.open || (!t.exact && w.length >= 5) ? { start, end, fit: 0.7 } : null;
  }
}
/** The first place of a term at or after `from`. */
export function nextHit(s: string, t: Term, from = 0): Hit | null {
  const w = t.words[0];
  for (let i = s.indexOf(w, from); i !== -1; i = s.indexOf(w, i + 1)) {
    if (t.sign) return { start: i, end: i + w.length, fit: 1 };
    const hit = startsWord(s, i) ? hitAt(s, t, i) : null;
    if (hit) return hit;
  }
  return null;
}
export const has = (s: string, t: Term) => nextHit(s, t) !== null;
/** How well a term fits a short text at best: 1 for the very word, 0 when it isn't there. */
export function bestFit(s: string, t: Term): number {
  let best = 0;
  for (let h = nextHit(s, t); h && best < 1; h = nextHit(s, t, h.end)) best = Math.max(best, h.fit);
  return best;
}

/** The places of a term, looked up only as far as they are needed. */
class Hits {
  private list: Hit[] = [];
  private ended = false;
  constructor(private s: string, private t: Term) {}
  at(k: number): Hit | undefined {
    while (this.list.length <= k && !this.ended) {
      const hit = nextHit(this.s, this.t, this.list.at(-1)?.end ?? 0);
      if (hit) this.list.push(hit); else this.ended = true;
    }
    return this.list[k];
  }
}

// ── Passages ──────────────────────────────────────────────────────────
/** A stretch of text worth showing. `rank`: 3 = the words as they were typed, 2 = all of them close together, 1 = only some. */
export interface Passage { start: number; end: number; rank: 1 | 2 | 3; score: number }

/** How far apart the words may be and still count as one passage. */
const NEAR = 280;
/** Places this close are shown as one. */
const JOIN = 160;

/** Everything that was typed, as one run of words. */
export const asPhrase = (terms: Term[]): Term => (terms.length === 1 ? terms[0] : {
  words: terms.flatMap((t) => t.words), tight: terms.flatMap((t) => t.tight), exact: terms.at(-1)!.exact, open: terms.at(-1)!.open, typed: "",
});

/** Where all the words are close to each other, going by the places of the rarest one. */
function together(s: string, terms: Term[]): { near: Passage[]; rare: Hits } {
  const all = terms.map((t) => new Hits(s, t)), near: Passage[] = [];
  let k = 0, rare: Hits | undefined;
  while (!(rare = all.find((h) => !h.at(k)))) k++;
  const next = all.map(() => 0); // for each word: its last place that isn't after the one looked at
  const away = (h: Hit, r: Hit) => Math.max(0, h.start - r.end, r.start - h.end);
  for (let i = 0, r: Hit | undefined; (r = rare.at(i)); i++) {
    const here = all.map((hits, j) => {
      if (hits === rare) return r;
      for (let n; (n = hits.at(next[j] + 1)) && n.start <= r.start;) next[j]++;
      const a = hits.at(next[j]), b = hits.at(next[j] + 1), best = a && b ? (away(b, r) < away(a, r) ? b : a) : a ?? b;
      return best && away(best, r) <= NEAR ? best : null;
    });
    if (here.some((h) => !h)) continue;
    const found = here as Hit[], start = Math.min(...found.map((h) => h.start)), end = Math.max(...found.map((h) => h.end));
    const letters = found.reduce((n, h) => n + h.end - h.start, 0), fit = found.reduce((n, h) => n + h.fit, 0) / found.length;
    const inOrder = found.every((h, j) => !j || h.start >= found[j - 1].start);
    near.push({ start, end, rank: 2, score: 8 * Math.min(1, letters / (end - start)) + 4 * fit + (inOrder ? 2 : 0) });
  }
  return { near, rare };
}

/**
 * The passages of a folded text that have the terms (each of them has to be in it), in reading order. When the words
 * are never close to each other, the places of the rarest one are given.
 */
export function passages(s: string, terms: Term[]): Passage[] {
  if (!terms.length) return [];
  const list: Passage[] = [], phrase = asPhrase(terms);
  for (let h = nextHit(s, phrase); h; h = nextHit(s, phrase, h.end)) list.push({ start: h.start, end: h.end, rank: 3, score: 10 * h.fit });
  if (terms.length > 1) {
    const { near, rare } = together(s, terms);
    list.push(...near);
    if (!list.length) for (let i = 0, h: Hit | undefined; (h = rare.at(i)); i++) list.push({ start: h.start, end: h.end, rank: 1, score: 10 * h.fit });
    list.sort((a, b) => a.start - b.start);
  }
  // Neighbours are one passage: the better place stands for both, and counts for a little more.
  const out: Passage[] = [];
  let more = 0;
  for (const p of list) {
    const last = out.at(-1);
    if (!last || p.start - last.end > JOIN || p.end - last.start > NEAR + JOIN) { out.push({ ...p }); more = 0; continue; }
    if (p.rank > last.rank || (p.rank === last.rank && p.score > last.score + more)) Object.assign(last, p);
    if (more < 3) { more++; last.score++; }
  }
  return out;
}

/** The words as they were typed first, then close together; in reading order among equals. */
export const inTurn = (list: Passage[]) => [...list].sort((a, b) => b.rank - a.rank || a.start - b.start);
/** The best few passages. */
export const bestOf = (list: Passage[], max: number) =>
  inTurn([...list].sort((a, b) => b.rank - a.rank || b.score - a.score || a.start - b.start).slice(0, max));

/** How well the terms fit the name of something, who made it and its labels, all folded (null = not all of them are there). */
export function nameScore({ title, author, labels }: { title: string; author: string; labels: string }, terms: Term[]): number | null {
  let sum = 0;
  for (const t of terms) {
    const fit = Math.max(10 * bestFit(title, t), 8 * bestFit(author, t), 5 * bestFit(labels, t));
    if (!fit) return null;
    sum += fit;
  }
  const all = nextHit(title, asPhrase(terms));
  return sum / terms.length + (all ? 6 + (all.start === 0 ? 4 : 0) + 4 * ((all.end - all.start) / title.length) : 0);
}
