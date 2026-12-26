// Cutting a text into sentences and into short phrases, for dynamic highlighting, one sentence at a time and
// reading aloud. Places are [start, end) offsets into the text that was given, without the spaces around them.
import type { Place } from "./search";

const TITLES = "mr mrs ms dr prof st sr jr rev hon gen col sgt capt lt gov sen rep pres mt messrs mme mlle fr डॉ डा प्रो पं श्री श्रीमती";
const SHORT = "fig figs vol vols p pp ch sec eq ed eds cf vs v ibid approx ca al dept est inc ltd co corp e.g i.e viz trans repr op cit resp";
const MONTHS = "jan feb mar apr jun jul aug sep sept oct nov dec";
const ALWAYS = new Set(`${TITLES} ${SHORT}`.split(" ")), MONTH = new Set(MONTHS.split(" "));
/** German short forms that lead on to something ("z. B.", "bzw."), and the words a date's or an ordinal's number goes before. */
const GERMAN = new Set("z d u bzw vgl evtl ggf inkl sog bsp nr hr str".split(" "));
const DATED = /^\s*(Januar|Jänner|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Jahrhundert|Mal\b)/;
/** Words a sentence begins with and a surname doesn't: after "plan B." they say that the sentence has ended. */
const BEGINS = /^\s*(It|Its|He|She|His|Her|They|Their|We|Our|You|I|My|The|This|That|These|Those|Then|There|Here|But|And|So|Or|If|When|While|After|Before|Now|In|On|At|For|As|A|An|No|Yes|Not|Some|Many|Most|All|Each)(?![\p{L}\p{M}.])/u;

/** What "No." goes before: figures, a Roman numeral or a letter with figures. A lone "I" that words follow is the person speaking. */
const NUMBERED = /^\s*(\d|([IVXLC]{2,}|[VXLC])(?![\p{L}\p{M}])|I(?![\p{L}\p{M}’']|\s+\p{L})|\p{Lu}-?\d)/u;

/** Does a cut here split one sentence in two? (After "Dr.", an initial, "e.g.", or before a small letter.) */
function falseEnd(before: string, after: string, lang: string): boolean {
  if (!after) return false;
  if (/^[\s"'“”‘’([]*\p{Ll}/u.test(after)) return true; // “Why?” she asked.
  const word = /(\S+?)\.\s*$/.exec(before)?.[1]?.replace(/^[("'“‘[]+/, "");
  if (!word) return false;
  // “A.”, “IV.” or “12.” with nothing before it labels what follows: “A. The cat sat on the mat.”
  if (/^(\d+|[ivxlc]+|\p{L})$/iu.test(word) && !/\S\s+\S+\.\s*$/.test(before)) return true;
  const low = word.toLowerCase();
  if (lang.startsWith("de") && (GERMAN.has(low) || /(^|\s)([zZ]\. ?B|[dD]\. ?h|[uU]\. ?a)\.\s*$/.test(before) || (/^\d{1,4}$/.test(word) && DATED.test(after)))) return true;
  // "No. 5", "No. IV", "No. A12" and "Jan. 3", but "No. It is not." and "No. I am not."
  if (ALWAYS.has(low) || ((low === "no" || low === "nos") && NUMBERED.test(after)) || (MONTH.has(low) && /^\s*\d/.test(after))) return true;
  // An initial or "U.S.": a name goes on after it, a new sentence doesn't.
  if (/^\p{Lu}$/u.test(word) || /^(\p{Lu}\.)+\p{Lu}$/u.test(word)) return /^\s*\p{Lu}\./u.test(after) || !BEGINS.test(after);
  return false;
}

/** Closing marks that stand apart ("Bonjour ! »", "end.*") belong to the sentence before them, and a Chinese opening
 *  quotation mark to the one after it. */
function mended(text: string, end: number): number {
  const after = text.slice(end, end + 12), closing = /^[»›”“’"')\]]+(?=\s|$)\s*/.exec(after) ?? (/\S/.test(text[end - 1] ?? "") ? /^[*†‡]+(?=\s|$)\s*/.exec(after) : null);
  if (closing) return end + closing[0].length;
  const opening = /[。！？]\s*([“‘「『（《【]+)\s*$/.exec(text.slice(Math.max(0, end - 12), end));
  return opening ? end - opening[0].length + opening[0].indexOf(opening[1]) : end;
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
export function sentenceEnds(given: string, lang?: string): number[] {
  // A line break inside a paragraph is a space (pasted and wrapped text has them in the middle of sentences).
  const text = given.replace(/\s/g, " ");
  let ends: number[];
  try { ends = [...new Intl.Segmenter(lang || undefined, { granularity: "sentence" }).segment(text)].map((s) => s.index + s.segment.length); }
  catch { ends = [...text.matchAll(/[.!?…।]+["'”’)\]]*\s+/g)].map((m) => m.index + m[0].length).concat(text.length); }
  ends = [...new Set(ends.map((e) => mended(text, e)))];
  let start = 0;
  return ends.flatMap((e, i) => {
    if (i < ends.length - 1 && falseEnd(text.slice(start, e), text.slice(e, e + 40), lang || "")) return [];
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

/** The sentences of a paragraph, in order. `shown` is the paragraph as it stands, when what is cut had footnote marks
 *  taken out: a mark then stays with the sentence it follows. */
export function sentences(text: string, lang?: string, shown = text): Place[] {
  let start = 0;
  return sentenceEnds(text, lang).flatMap((e) => { const p = trim(shown, start, e); start = e; return p ? [p] : []; });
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
