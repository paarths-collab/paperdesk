// Answers that say where they have something from. The passages go to the AI with a mark in front of each ([p1], [p2]…)
// and the answer repeats the mark after what it says. Here the marks are taken out of the answer again, also while it
// is still being written, and the sentence of the passage that a statement rests on is found.
import { bare, full } from "./gist";
import { fold, type Place } from "./search";
import { sentences, words } from "./sentences";
import { stem } from "./stem";

/** A passage that goes along with a question. */
export interface Source { text: string; /** The item or the section it is from. */ title?: string }

/** The passages as they are sent. Marks that stand in the text itself would point to the wrong place: they lose their brackets. */
export const numbered = (list: Source[]): string =>
  list.map(({ text, title }, i) => `[p${i + 1}]${title ? ` (${title.replace(/\s+/g, " ").trim()})` : ""}\n${text.replace(/[[【](\s*p\s*\d[^\]】\n]{0,40})[\]】]/gi, "$1").trim()}`).join("\n\n");

// In the text that is shown a mark is one character from the part of Unicode that belongs to nobody, so that
// paragraphs, lists and bold words are found as if it weren't there.
const FIRST = 0xe100, MOST = 400;
/** Marks that stand together. */
export const MARKS = /[\ue100-\ue28f]+/g;
/** Which passages (from 0) the marks stand for. */
export const pointsTo = (marks: string): number[] => [...marks].map((c) => c.charCodeAt(0) - FIRST).filter((i) => i >= 0 && i < MOST);

const GROUP = /[ \t]*[[【]([^[\]【】\n]{1,80})[\]】](?:\([^()\s]*\))?/g; // [p3], 【p3】, and [p3](…) when it was made a link
const LIST = /^\s*p\s*\.?\s*\d{1,3}(?:\s*(?:[-–,;&]|and|और)?\s*p?\s*\.?\s*\d{1,3})*\s*$/i;
const OPEN = /[ \t]*[[【]\s*(?:p\s*\.?\s*(?:\d[\dp\s,;&.–-]*)?)?$/i; // the beginning of a mark that isn't finished yet

/**
 * Puts the marks of an answer into the text as single characters. A mark for a passage that wasn't there is left out,
 * and so is one that is still being written.
 */
export function placeMarks(answer: string, count: number, done = true): string {
  const text = answer.replace(/[\ue100-\ue28f]/g, "").replace(GROUP, (all: string, inside: string) => {
    if (!LIST.test(inside)) return all;
    const out: number[] = [];
    for (const m of inside.matchAll(/(\d{1,3})(?:\s*[-–]\s*p?\s*\.?\s*(\d{1,3}))?/gi)) {
      const a = +m[1], b = m[2] ? +m[2] : a;
      if (b - a < 12) for (let n = a; n <= Math.max(a, b); n++) if (n >= 1 && n <= Math.min(count, MOST) && !out.includes(n)) out.push(n);
    }
    return out.map((n) => String.fromCharCode(FIRST + n - 1)).join("");
  });
  // A bracket at the very end may become a mark; once the answer is finished it is only a bracket.
  const end = OPEN.exec(text);
  return end && (!done || /p/i.test(end[0])) ? text.slice(0, end.index) : text;
}

/** The passages an answer rests on (from 0), in the order it comes to them. */
export const passagesUsed = (answer: string, count: number): number[] => [...new Set((placeMarks(answer, count).match(MARKS) ?? []).flatMap(pointsTo))];

/** The answer without its marks: to read aloud, to copy. */
export const withoutMarks = (answer: string): string => placeMarks(answer, 0);

/**
 * The answer for a note: each mark becomes [1], [2]… in the order they come up, and `from` says under it where each is
 * from (a line of Markdown, for instance a quote with a link).
 */
export function withNotes(answer: string, count: number, from: (passage: number, n: number) => string): string {
  const used = passagesUsed(answer, count), text = placeMarks(answer, count).replace(MARKS, (m) => " " + pointsTo(m).map((p) => `[${used.indexOf(p) + 1}]`).join(""));
  return used.length ? `${text.trim()}\n\n${used.map((p, i) => from(p, i + 1)).join("\n\n")}` : text.trim();
}

/** The words that carry the meaning, each in its basic form, with how often. */
function telling(text: string, lang?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [a, b] of words(text, lang)) {
    const w = bare(text.slice(a, b));
    if (!full(w) && !/\d/.test(w)) continue;
    const key = stem(fold(w));
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** The sentence of a passage that a statement rests on, or null when none has anything in common with it (another language, say). */
export function closest(passage: string, statement: string, lang?: string): Place | null {
  const said = telling(statement, lang), all = telling(passage, lang);
  let best: Place | null = null, top = 0;
  for (const [a, b] of sentences(passage, lang)) {
    let score = 0, n = 0;
    for (const [key, times] of telling(passage.slice(a, b), lang)) { n += times; if (said.has(key)) score += 1 / (all.get(key) ?? 1) + 0.25; }
    if (score && (score /= Math.sqrt(n + 4)) > top) { top = score; best = [a, b]; }
  }
  return best;
}

/** What a mark belongs to: the sentence before it in the line (marks taken out). */
export function statementAt(line: string, at: number): string {
  const before = line.slice(0, at).replace(MARKS, "").replace(/\*\*/g, "").trimEnd(), last = sentences(before).at(-1);
  return last ? before.slice(last[0], last[1]) : before;
}
