// What a flashcard asks, what its answer is, and how kindly a typed answer is judged. Plain functions, without a
// screen or a database, because cards are asked on the Practice screen and in the reader.
import { fillGap, hasGap, hideGap, nextLabel } from "../../lib/recall";
import { fold } from "../../lib/search";
import type { Card, Grade } from "../../lib/types";

/** The four answers, in the order of the buttons and of the keys 1 to 4. */
export const ANSWERS: readonly (readonly [Grade, string])[] = [["again", "Again"], ["hard", "Hard"], ["good", "Good"], ["easy", "Easy"]];

/**
 * Would Hard, Good and Easy bring this card back on the same day? Then there is nothing to choose between them. With a
 * plan that adapts, the grade still counts for later waits, so there that is only so for a card asked once more.
 */
export const oneWayOn = (card: Card, plan: "fixed" | "adaptive", onceMore: boolean, now = Date.now()): boolean =>
  (plan === "fixed" || onceMore) && new Set((["hard", "good", "easy"] as const).map((g) => nextLabel(card, g, now, plan))).size === 1;

// ── What is on a card ──
export type Piece = { text: string } | { gap: string };
/** A gap card's sentence in pieces: the words that show and the hidden ones. */
export function gapPieces(front: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of front.matchAll(/\{\{(.+?)\}\}/g)) {
    if (m.index > last) out.push({ text: front.slice(last, m.index) });
    out.push({ gap: m[1] });
    last = m.index + m[0].length;
  }
  if (last < front.length) out.push({ text: front.slice(last) });
  return out;
}
/** The hidden words of a gap card. */
export const gapsOf = (front: string): string[] => gapPieces(front).flatMap((p) => ("gap" in p ? [p.gap] : []));

export interface Quiz { question: string; options: string[]; right: string; why: string }
const OPTION = /^\s*[-•]\s+(\S.*?)\s*$/;
/**
 * A question with options. They are kept under the question, each on a line of its own after a dash, so the card
 * still reads well as plain text; the back is the right one, with the reason (if any) on the lines after it. Null
 * when there is nothing to choose from: the card is then asked like any other question.
 */
export function quizOf(c: Pick<Card, "front" | "back">): Quiz | null {
  const lines = c.front.split("\n"), [first, ...why] = c.back.split("\n");
  const options = lines.flatMap((l) => OPTION.exec(l)?.[1] ?? []), right = options.find((o) => o === first.trim()) ?? options.find((o) => same(o, first));
  if (options.length < 2 || right === undefined) return null;
  return { question: lines.filter((l) => !OPTION.test(l)).join("\n").trim(), options, right, why: why.join("\n").trim() };
}
/** The two sides of a card for a question with options, as quizOf reads them. */
export function quizSides(q: Omit<Quiz, "why"> & { why?: string }): Pick<Card, "kind" | "front" | "back"> {
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  return { kind: "quiz", front: [q.question.trim(), ...q.options.map((o) => `- ${line(o)}`)].join("\n"), back: [line(q.right), q.why?.trim()].filter(Boolean).join("\n") };
}
/** The options in an order that changes from one time to the next, so it isn't the place of the right one that is
 *  remembered. "All of these" and the like only make sense where they stand. */
export function mixed(options: readonly string[], seed: string): string[] {
  const out = [...options];
  if (out.some((o) => /^(all|none|both|neither)\b/i.test(o))) return out;
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 13), 1540483477);
    const j = (h >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The options as this card shows them now: in another order each time it comes round. */
export const optionsOf = (c: Pick<Card, "id" | "reviews">, quiz: Quiz) => mixed(quiz.options, `${c.id}:${c.reviews}`);

/** A card as two short texts: for lists, and for finding it again. */
export function asText(c: Pick<Card, "kind" | "front" | "back">): { ask: string; answer: string } {
  const quiz = c.kind === "quiz" ? quizOf(c) : null;
  if (quiz) return { ask: quiz.question, answer: quiz.right };
  if (c.kind === "cloze" && hasGap(c.front)) return { ask: hideGap(c.front), answer: gapsOf(c.front).join(", ") };
  return { ask: c.front, answer: c.back };
}
/** Where a looked-up word stands in its sentence: the whole word, also when it has an ending there ("clause" in "clauses"). */
export function wordIn(sentence: string, word: string): [start: number, end: number] | null {
  const s = fold(sentence), w = fold(word).trim(), letter = /[\p{L}\p{M}\p{N}]/u;
  if (!w) return null;
  let at = -1;
  for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!i || !letter.test(s[i - 1])) { at = i; break; }
  if (at < 0) return null;
  let end = at + w.length;
  while (end < s.length && letter.test(s[end])) end++;
  return [at, end];
}
/** The sentence a card comes from, to find its place in the text. */
export const sentenceOf = (c: Pick<Card, "kind" | "front" | "context">): string => c.context || (c.kind === "cloze" ? fillGap(c.front) : "");

// ── What was typed ──
/** Right; right but for a letter; close to it; or something else. */
export type Verdict = "right" | "typo" | "nearly" | "wrong";

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** "four" and "4" are the same answer. */
const asNumber = (w: string) => { const n = NUMBERS.indexOf(w); return n < 0 ? w : String(n); };
/** Any script's digit as 0 to 9 (each script has its ten in a row). */
const digit = (d: string) => {
  const c = d.codePointAt(0)!, row = c & ~15;
  return String(c - (/\p{Nd}/u.test(String.fromCodePoint(row)) ? row : row + 6));
};
/** The words to compare: without capitals, accents, punctuation, a leading article, or the different ways to spell the same sound. */
function bare(s: string): string[] {
  const ws = fold(s.normalize("NFKC"))
    .replace(/\p{Nd}/gu, digit)
    // Devanagari: invisible joiners and the dot under a letter are often left out, and हिन्दी, हिंदी and हिँदी are one word.
    .replace(/[\u200c\u200d\u093c]/g, "").replace(/\u0901|[\u0919\u091e\u0923\u0928\u092e]\u094d(?=[\u0915-\u0939])/g, "\u0902")
    // 1,900 is 1900, and 3,5 is 3.5.
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.")
    .replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{M}\p{N}.]+/gu, " ").split(" ").filter(Boolean);
  return ws.length > 1 && /^(the|an?)$/.test(ws[0]) ? ws.slice(1) : ws;
}
const joined = (ws: string[]) => ws.map(asNumber).join("");
/** The same words, whatever the capitals, accents and punctuation. */
export const same = (a: string, b: string) => joined(bare(a)) === joined(bare(b));

/** How many letters are missing, extra, changed or swapped with the next one. */
function apart(a: string[], b: string[]): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let before: number[] = [], last = b.map((_, j) => j).concat(b.length);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2] + 1 : Infinity;
      row.push(Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), swap));
    }
    before = last; last = row;
  }
  return last[b.length];
}
/** The same word but for `most` letters. Numbers and short words have to be exact, and so does the first letter: "atypical" isn't "typical". */
function near(typed: string, wanted: string, most = 1): boolean {
  if (asNumber(typed) === asNumber(wanted)) return true;
  const a = [...typed], b = [...wanted];
  return b.length >= most * 4 && a[0] === b[0] && !/\d/.test(typed + wanted) && apart(a, b) <= most;
}

/** How a typed answer compares with the words that were wanted. Null when nothing was typed. */
export function judge(typed: string, wanted: string): Verdict | null {
  if (!typed.trim()) return null;
  const t = bare(typed), w = bare(wanted);
  if (!t.length || !w.length) return typed.trim() === wanted.trim() ? "right" : "wrong"; // signs only
  if (joined(t) === joined(w)) return "right";
  if ((t.length === w.length && t.every((x, i) => near(x, w[i]))) || near(t.join(""), w.join(""))) return "typo";
  // Close: a longer word two letters off, some of the words, or the words with others around them.
  const some = t.length * 2 >= w.length && t.every((x) => w.some((y) => near(x, y))), more = w.every((y) => t.some((x) => near(x, y)));
  return some || more || (t.length === w.length && t.every((x, i) => near(x, w[i], 2))) ? "nearly" : "wrong";
}

/** How the try went on any card: what was typed into the gaps, or the option that was picked. Null when nothing was. */
export function verdictOf(c: Pick<Card, "kind" | "front" | "back">, tried: readonly string[]): Verdict | null {
  const quiz = c.kind === "quiz" ? quizOf(c) : null;
  if (quiz) return tried[0] ? (tried[0] === quiz.right ? "right" : "wrong") : null;
  if (c.kind !== "cloze") return null;
  const all = gapsOf(c.front).map((gap, i) => judge(tried[i] ?? "", gap));
  if (all.every((v) => v === null)) return null;
  if (all.every((v) => v === "right")) return "right";
  if (all.every((v) => v === "right" || v === "typo")) return "typo";
  return all.some((v) => v && v !== "wrong") ? "nearly" : "wrong";
}
/** The answer to put forward after a try. The person decides; this only saves a thought. */
export const suggested = (v: Verdict | null): Grade => (v === "wrong" ? "again" : v === "nearly" ? "hard" : "good");
/** What to say about a try: true, short, and never a telling-off. */
export const SAYS: Record<Verdict, string> = { right: "That’s right.", typo: "Right, but for a letter.", nearly: "Nearly.", wrong: "Not this time." };
