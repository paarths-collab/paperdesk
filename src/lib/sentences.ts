// Cutting a text into sentences and into short phrases, for dynamic highlighting, one sentence at a time and
// reading aloud. Places are [start, end) offsets into the text that was given, without the spaces around them.
import type { Place } from "./search";

const TITLES = "mr mrs ms dr prof st sr jr rev hon gen col sgt capt lt gov sen rep pres mt messrs mme mlle fr";
const SHORT = "fig figs no nos vol vols p pp ch sec eq ed eds cf vs v ibid approx ca al dept est inc ltd co corp e.g i.e viz trans repr op cit resp";
const MONTHS = "jan feb mar apr jun jul aug sep sept oct nov dec";
const ALWAYS = new Set(`${TITLES} ${SHORT}`.split(" ")), MONTH = new Set(MONTHS.split(" "));

/** Does a cut here split one sentence in two? (After "Dr.", an initial, "e.g.", or before a small letter.) */
function falseEnd(before: string, after: string): boolean {
  if (!after) return false;
  if (/^[\s"'“”‘’([]*\p{Ll}/u.test(after)) return true; // “Why?” she asked.
  const word = /(\S+?)\.\s*$/.exec(before)?.[1]?.replace(/^[("'“‘[]+/, "");
  if (!word) return false;
  const low = word.toLowerCase();
  return ALWAYS.has(low) || (MONTH.has(low) && /^\s*\d/.test(after)) || /^\p{Lu}$/u.test(word) || /^(\p{Lu}\.)+\p{Lu}$/u.test(word) // an initial, U.S.
    || (/^(\d+|[ivxlc]+|[a-z])$/i.test(word) && !/\S\s+\S+\.\s*$/.test(before)); // "1." at the start of a line
}

/** A sentence longer than this never ends (a transcript without full stops): it is cut into parts of a few lines. */
const ENDLESS = 900, LINES = 300;
/** Where to cut it: between phrases. */
function linesIn(text: string, a: number, b: number, lang?: string): number[] {
  const cuts: number[] = [];
  let from = a;
  for (const [s, e] of phrases(text.slice(a, b), 6, lang)) if (a + e - from > LINES && a + s > from) cuts.push((from = a + s));
  return cuts;
}

/** Where each sentence ends (the start of the next one). */
export function sentenceEnds(text: string, lang?: string): number[] {
  let ends: number[];
  try { ends = [...new Intl.Segmenter(lang || undefined, { granularity: "sentence" }).segment(text)].map((s) => s.index + s.segment.length); }
  catch { ends = [...text.matchAll(/[.!?…।]+["'”’)\]]*\s+/g)].map((m) => m.index + m[0].length).concat(text.length); }
  ends = [...new Set(ends)];
  let start = 0;
  return ends.flatMap((e, i) => {
    if (i < ends.length - 1 && falseEnd(text.slice(start, e), text.slice(e, e + 40))) return [];
    const from = start;
    start = e;
    return e - from > ENDLESS ? [...linesIn(text, from, e, lang), e] : [e];
  });
}

/** A place without the spaces at its ends, or null when nothing is left. */
function trim(text: string, a: number, b: number): Place | null {
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  return b > a ? [a, b] : null;
}

/** The sentences of a paragraph, in order. */
export function sentences(text: string, lang?: string): Place[] {
  let start = 0;
  return sentenceEnds(text, lang).flatMap((e) => { const p = trim(text, start, e); start = e; return p ? [p] : []; });
}

/** The words of a text. Where words aren't written with spaces between them (Chinese, Japanese, Thai) the browser finds them. */
export function words(text: string, lang?: string): Place[] {
  const spaced = [...text.matchAll(/\S+/g)].map((m): Place => [m.index, m.index + m[0].length]);
  if (!/[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/.test(text)) return spaced;
  try {
    const out: Place[] = [];
    for (const s of new Intl.Segmenter(lang || undefined, { granularity: "word" }).segment(text)) {
      if (s.isWordLike) out.push([s.index, s.index + s.segment.length]);
      else if (out.length && /\S/.test(s.segment)) out[out.length - 1][1] = s.index + s.segment.trimEnd().length; // its full stop
    }
    return out;
  } catch { return spaced; }
}

// A phrase starts well at one of these: “… the house | on the hill | where we lived”.
const OPENERS = new Set(("of in on at to for from with by about as into through over after before between under during without within against among toward towards upon " +
  "and or but so because when while where which who whom whose that if than though although until since unless whether " +
  "और या लेकिन क्योंकि जब कि जो तो पर").split(" "));

/** A sentence in phrases of about `size` words, cut at punctuation and before words like “of” and “because” where it can. */
export function phrases(text: string, size = 4, lang?: string): Place[] {
  const ws = words(text, lang), out: Place[] = [], counts: number[] = [];
  let from = 0;
  const close = (to: number) => { if (to > from) { out.push([ws[from][0], ws[to - 1][1]]); counts.push(to - from); from = to; } };
  ws.forEach(([a, b], i) => {
    const n = i - from; // words in the phrase before this one
    const word = text.slice(a, b), stops = /[.,;:!?…।。、—–][)"'”’\]]*$/.test(word);
    // The word that ends a clause stays with it, even one over the size.
    if (n > size || (n === size && !stops) || (n >= Math.max(2, size - 1) && OPENERS.has(word.toLowerCase()))) close(i);
    if (stops && i + 1 - from >= 2) close(i + 1);
  });
  close(ws.length);
  // A single word left over at the end goes with the phrase before it.
  if (out.length > 1 && counts[counts.length - 1] === 1 && counts[counts.length - 2] <= size) { const last = out.pop()!; out[out.length - 1][1] = last[1]; }
  return out;
}
