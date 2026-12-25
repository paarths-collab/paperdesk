// What is shown of a passage: whole sentences where they fit, never more than a few lines, with the words marked.
import { nextHit, placeIn, searchable, type Passage, type Searchable, type Term } from "./match";

export interface Piece { text: string; mark: boolean }
type Span = [start: number, end: number];

/** A text in pieces, with every place of the terms marked. */
export function marked(text: string, terms: Term[]): Piece[] {
  const s = searchable(text), spots: Span[] = [];
  for (const t of terms) {
    const single = t.words.join("").length < 2; // one letter that is being typed isn't every word that begins with it
    for (let h = nextHit(s.folded, t); h; h = nextHit(s.folded, t, h.end)) if (!single || h.fit === 1) spots.push([placeIn(s, h.start), placeIn(s, h.end)]);
  }
  const out: Piece[] = [], add = (a: number, b: number, mark: boolean) => { if (b > a) out.push({ text: text.slice(a, b), mark }); };
  let at = 0, open: Span | null = null;
  for (const [a, b] of spots.sort((x, y) => x[0] - y[0] || y[1] - x[1])) {
    if (open && !text.slice(open[1], a).trim()) { open[1] = Math.max(open[1], b); continue; } // next to each other: one mark
    if (open) { add(at, open[0], false); add(open[0], open[1], true); at = open[1]; }
    open = [a, b];
  }
  if (open) { add(at, open[0], false); add(open[0], open[1], true); at = open[1]; }
  add(at, text.length, false);
  return out;
}

// ── Sentences and paragraphs ──────────────────────────────────────────
/** The paragraph (line) a place is in. */
export function lineAt(text: string, at: number): Span {
  const end = text.indexOf("\n", at);
  return [at ? text.lastIndexOf("\n", at - 1) + 1 : 0, end < 0 ? text.length : end];
}
const STOP = /[.!?…।॥]+["”’')\]]*(?=\s)|[。！？]+[”’」』）]*/g;
/** A full stop after these isn't the end of a sentence: "Dr. Lee", "J. Smith". */
const SHORT = /(?:^|[\s("“‘'])(?:\p{L}|Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr|vs|cf|No|Fig|pp|vol|e\.g|i\.e)$/iu;
/** Where the sentences end between two places. */
function stops(text: string, from: number, to: number): number[] {
  const part = text.slice(from, to), out: number[] = [];
  for (const m of part.matchAll(STOP)) if (m[0] !== "." || !SHORT.test(part.slice(Math.max(0, m.index - 6), m.index))) out.push(from + m.index + m[0].length);
  return out;
}
const afterSpace = (text: string, i: number) => { while (i < text.length && /\s/.test(text[i])) i++; return i; };
/** Not between a letter and its sign, nor in the middle of an emoji. */
const whole = (text: string, i: number) => { while (i > 0 && i < text.length && /[\p{M}\u200c\u200d\udc00-\udfff]/u.test(text[i])) i--; return i; };

/** Where to begin so that `at` makes sense: its sentence or paragraph if that starts within `room`, else a few words before. */
function beginning(text: string, first: number, at: number, room: number): { at: number; cut: boolean } {
  const low = Math.max(first, at - room), stop = stops(text, low, at + 1).filter((i) => i <= at).at(-1);
  if (stop !== undefined && afterSpace(text, stop) <= at) return { at: afterSpace(text, stop), cut: false };
  if (low === first) return { at: first, cut: false };
  const near = Math.max(first, at - Math.min(room, 50)), space = text.slice(near, at).search(/\s/);
  return { at: space < 0 ? whole(text, near) : near + space + 1, cut: true };
}
/** Where to end after `at`: with the paragraph or a sentence if one ends before `limit`, else between two words. */
function ending(text: string, last: number, at: number, limit: number): { at: number; cut: boolean } {
  if (last <= limit) return { at: last, cut: false };
  const stop = stops(text, at, limit).at(-1);
  if (stop !== undefined) return { at: stop, cut: false };
  const space = text.lastIndexOf(" ", limit);
  return { at: space > at ? space : whole(text, Math.max(at, limit)), cut: true };
}

/** About three lines on a phone, two on a desktop. */
const MOST = 230;
/** Words further apart than this are shown with a gap between them. */
const GAP = 70;

/** The lines to show of a passage. */
export function extract(s: Searchable, p: Passage, terms: Term[]): Piece[] {
  const { text } = s, a = placeIn(s, p.start), b = placeIn(s, p.end);
  let parts: Span[] = [[a, b]];
  if (b - a > MOST - 50 || b > lineAt(text, a)[1]) {
    parts = [];
    const spots = terms.flatMap((t): Span[] => { const h = nextHit(s.folded, t, p.start); return h && h.end <= p.end ? [[placeIn(s, h.start), placeIn(s, h.end)]] : []; });
    for (const [x, y] of spots.sort((m, n) => m[0] - n[0])) {
      const last = parts.at(-1);
      if (last && x - last[1] <= GAP && !text.slice(last[1], x).includes("\n")) last[1] = Math.max(last[1], y); else parts.push([x, y]);
    }
    parts = parts.slice(0, 3);
  }
  const share = Math.round(MOST / parts.length), out: Piece[] = [];
  let done = -1, cut = false; // where the last part ended, and whether that was in the middle of a sentence
  for (const [x, y] of parts) {
    const [first, last] = lineAt(text, x), start = beginning(text, Math.max(first, done), x, Math.round((share - (y - x)) * 0.55));
    const end = ending(text, last, Math.max(y, start.at), start.at + share);
    if (done < 0) { if (start.cut) out.push({ text: "…", mark: false }); }
    else out.push({ text: text.slice(done, start.at) === " " ? " " : " … ", mark: false });
    out.push(...marked(text.slice(start.at, end.at), terms));
    done = end.at; cut = end.cut;
  }
  if (cut) out.push({ text: "…", mark: false });
  return out;
}

/** The first lines of a text or of a paragraph, for when the words themselves are shown elsewhere (in its heading). */
export function opening(text: string, terms: Term[], at = 0, most = 170): Piece[] {
  const [, last] = lineAt(text, at), end = ending(text, last, at, at + most);
  return end.at > at ? marked(text.slice(at, end.at) + (end.cut ? "…" : ""), terms) : [];
}

/** What a link to a place says besides its number: words from the same paragraph, enough of them to be found again. */
export function wordsAt(text: string, at: number): { at: number; words: string } {
  const [first, last] = lineAt(text, at);
  if (last - at >= 40) return { at, words: text.slice(at, at + 60).split("\n")[0] };
  const from = Math.max(first, last - 60), space = from > first ? text.slice(from, at).search(/\s/) + 1 : 0;
  return { at: from + space, words: text.slice(from + space, last) };
}
