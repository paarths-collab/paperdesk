// What the AI has said about the people, as far as was read when it said it. Every statement, the other names too, is
// kept with the place it reaches, so one made further on is never shown to someone who has gone back. One is kept only
// if the text before that place bears it out: the names are written there, a quote of a few words stands in or beside a
// sentence that names the person, two who are linked come together in some paragraph, and another name is taken only
// if it shares a word with the first or the quote says they are one. It is asked in
// steps, and what was really sent is remembered.
import type { AiContext } from "../../lib/ai";
import type { DataOf } from "../../lib/aiTasks";
import { formsOf, mentionsOf, nameKey, ownWords, partsOf, standsFor, type Span } from "../../lib/people";
import { quotePlaces } from "../../lib/quotes";
import type { Place } from "../../lib/search";
import { sentences, words } from "../../lib/sentences";
import { getKept, keep } from "../../lib/study";

export interface Link { name: string; how: string }
/** `quote`: the words of the text the statement rests on (not kept by earlier versions). */
export interface Note { upTo: number; name: string; also: string[]; who: string; links: Link[]; quote?: string }
export interface Known { name: string; notes: Note[] }
export interface Characters { sent: Place[]; by: string; people: Known[] }
export const NOBODY: Characters = { sent: [], by: "", people: [] };
/** So much is sent in one step: the whole of it, or about the two pages someone allows. */
export const STEP = { all: 50_000, part: 5500 } as const;
/** So many steps one press takes at most. */
export const STEPS = 4;
/** So much of the earlier list goes along. */
const KNOWN_MOST = 6000;
const NOTES_MOST = 12;

export async function loadCharacters(docId: string): Promise<Characters> {
  const d = (await getKept<Characters>(docId, "characters", "ai"))?.data;
  if (!d || !Array.isArray(d.people)) return NOBODY;
  // What was kept before other names had a place of their own: those are left out, and it can all be asked again.
  return { by: d.by, sent: Array.isArray(d.sent) ? d.sent : [], people: d.people.map((p) => ({ name: p.name, notes: p.notes.map((n) => ({ ...n, name: n.name ?? p.name, also: n.also ?? [] })) })) };
}
export const saveCharacters = (docId: string, data: Characters) => keep(docId, "characters", "ai", data, data.by);

const unique = (names: readonly string[], but: string) => [...new Map(names.map((n) => [nameKey(n), n])).values()].filter((n) => nameKey(n) !== nameKey(but));
export interface Said { name: string; also: string[]; who: string; links: Link[]; quote?: string }

/** What may be shown to someone who has read up to `upTo`: the latest thing said at or before there. */
export function asOf(data: Characters, upTo: number): Said[] {
  const latest = data.people.flatMap((p) => {
    const seen = p.notes.filter((n) => n.upTo <= upTo).sort((a, b) => b.upTo - a.upTo);
    if (!seen.length) return [];
    const { name, who, links, quote } = seen[0];
    return [{ at: seen[0].upTo, name, also: unique(seen.flatMap((n) => [n.name, ...n.also]), name), who, links, quote }];
  }).sort((a, b) => b.at - a.at);
  const out: Said[] = [];
  for (const { at: _at, ...p } of latest) {
    // Two who have since turned out to be one are one, from where that was said.
    const into = out.find((o) => [o.name, ...o.also].some((n) => nameKey(n) === nameKey(p.name)));
    if (into) into.also = unique([...into.also, p.name, ...p.also], into.name);
    else out.push(p);
  }
  return out;
}

/** The lines of a text, where its paragraphs aren't given. */
const linesIn = (text: string): Span[] => Array.from(text.matchAll(/[^\n]+/g), (m) => ({ start: m.index, end: m.index + m[0].length }));

/** What the text before `upTo` bears out. */
function evidence(text: string, upTo: number, blocks: readonly Span[]) {
  const read = text.slice(0, upTo);
  /** The paragraph around a place (or what lies between two, a table say). */
  const paragraph = (at: number): Span => {
    let lo = 0, hi = blocks.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (blocks[mid].end > at) hi = mid; else lo = mid + 1; }
    const b = blocks[lo];
    return b && b.start <= at ? { start: b.start, end: Math.min(b.end, upTo) } : { start: blocks[lo - 1]?.end ?? 0, end: Math.min(b?.start ?? upTo, upTo) };
  };
  const where = (names: readonly string[]) => new Set(mentionsOf(read, names.flatMap((n) => (mentionsOf(read, [n], upTo).length ? [n] : standsFor(read, n, upTo))), upTo).map((m) => paragraph(m.start).start));
  /** Do these words name one of them, in full, in part or with another ending? */
  const naming = (words: string, names: readonly string[]) => {
    const parts = names.flatMap(ownWords);
    return mentionsOf(words, [...names, ...parts], words.length).length > 0 || parts.some((p) => formsOf(words, p, words.length).length > 0);
  };
  return {
    /** Every word of the name is written there. */
    written: (name: string) => partsOf(name).length > 0 && partsOf(name).every((w) => mentionsOf(read, [w], upTo).length > 0 || formsOf(read, w, upTo).length > 0),
    /** Some paragraph names both. */
    meet: (a: readonly string[], b: readonly string[]) => { const mine = where(a); return [...where(b)].some((p) => mine.has(p)); },
    /** Where the quote, of a few words, is found there. */
    places: (quote: string) => (words(quote).length >= 3 ? quotePlaces(read, quote) : []),
    /** Is one of them named in the sentences of that place, or in the one before or after in the same paragraph ("She was…")? */
    about: ([from, to]: Place, names: readonly string[]) => {
      const start = paragraph(from).start, line = text.slice(start, paragraph(to - 1).end), all = sentences(line);
      const inIt = all.flatMap(([a, b], i) => (start + a < to && start + b > from ? [i] : []));
      if (!inIt.length) return false;
      return all.slice(Math.max(0, inIt[0] - 1), inIt[inIt.length - 1] + 2).some(([a, b]) => naming(line.slice(a, b), names));
    },
    /** The words at that place themselves say the two are one: "Scabbers was Peter". */
    same: ([from, to]: Place, a: string, b: string) => {
      const line = read.slice(from, to), one = mentionsOf(line, [a], line.length), two = mentionsOf(line, [b], line.length);
      return one.some((x) => two.some((y) => SAME.test(x.start < y.start ? line.slice(x.end, y.start) : line.slice(y.end, x.start))));
    },
    at: ([from, to]: Place) => read.slice(from, to).replace(/\s+/g, " "),
  };
}
/** What can stand between two names of one person, and nothing else. */
const SAME = /^\s*[,(—–-]?\s*(?:who\s+)?(?:(?:is|was)(?:\s+(?:really|in fact|actually|none other than|also))?(?:\s+(?:called|named|known as))?|(?:also\s+)?(?:called|named|known as|nicknamed)|or(?:\s+rather)?|alias|that is)\s*[“"‘']?\s*$/i;

const sharesAWord = (a: string, b: string) => { const mine = ownWords(a).map(nameKey); return ownWords(b).some((w) => mine.includes(nameKey(w))); };

/** Adds an answer about the text from `from` to `upTo`. What the text there doesn't bear out is left out; when nothing
 *  of it is borne out, `data` comes back as it was, so that the part can be asked about again. */
export function absorb(data: Characters, answer: DataOf<"characters">, text: string, upTo: number, by: string, { from = 0, blocks = linesIn(text) }: { from?: number; blocks?: readonly Span[] } = {}): Characters {
  const seen = evidence(text, upTo, blocks), people = data.people.map((p) => ({ ...p, notes: [...p.notes] }));
  const accepted = answer.people.flatMap((said) => {
    const name = said.name.trim(), who = said.who.trim();
    if (!name || !who || !seen.written(name)) return [];
    const places = seen.places(said.quote);
    const also = unique(said.also.map((a) => a.trim()).filter((a) => seen.written(a) && (sharesAWord(name, a) || places.some((p) => seen.same(p, name, a)))), name);
    const at = places.find((p) => seen.about(p, [name, ...also]));
    return at ? [{ name, also, who, links: said.links, quote: seen.at(at) }] : [];
  });
  if (!accepted.length) return data;
  /** Those who may be linked to: told before this place, or accepted now. */
  const others = [...accepted, ...asOf(data, upTo)].map((p) => [p.name, ...p.also]);
  const namesBy = (p: Known, to: number) => p.notes.filter((n) => n.upTo <= to).flatMap((n) => [n.name, ...n.also]).map(nameKey);
  const used = new Set<Known>();
  for (const said of accepted) {
    const mine = [said.name, ...said.also], folded = mine.map(nameKey), free = people.filter((p) => !used.has(p));
    let known = free.find((p) => namesBy(p, upTo).includes(folded[0])) ?? free.find((p) => namesBy(p, upTo).some((n) => folded.includes(n)))
      ?? free.find((p) => !namesBy(p, upTo).length && namesBy(p, Infinity).includes(folded[0]));
    if (!known) people.push((known = { name: said.name, notes: [] }));
    used.add(known);
    const links = said.links.filter((l) => {
      const theirs = others.find((names) => names.some((n) => nameKey(n) === nameKey(l.name)));
      return !!l.how.trim() && !!theirs && !theirs.some((n) => folded.includes(nameKey(n))) && seen.meet(mine, theirs);
    });
    known.notes = [...known.notes.filter((n) => n.upTo !== upTo), { upTo, name: said.name, also: said.also, who: said.who, links, quote: said.quote }].sort((a, b) => a.upTo - b.upTo).slice(-NOTES_MOST);
  }
  return { sent: [...data.sent.filter(([a, b]) => b !== upTo || a < from), [from, upTo]], by, people };
}

/**
 * What has been read and not been asked about, as far as may be shown here: something sent from further on says nothing
 * to someone who has gone back. With "the part around it", only what is in those last pages, in one go.
 */
export function toAsk(data: Characters, text: string, upTo: number, size: number, part: boolean): Place[] {
  const gaps: Place[] = [];
  let at = 0;
  for (const [a, b] of data.sent.filter(([, b]) => b <= upTo).sort((x, y) => x[0] - y[0])) {
    if (a > at) gaps.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < upTo) gaps.push([at, upTo]);
  const real = gaps.filter(([a, b]) => text.slice(a, b).trim());
  if (!part) return real;
  const near = real.filter(([, b]) => b > upTo - size);
  return near.length ? [[Math.max(near[0][0], upTo - size), near[near.length - 1][1]]] : [];
}

/** How much text, and how much of the earlier list, goes in a step. `limit` is what the AI service keeps of a request. */
export function sizes(part: boolean, limit = Infinity): { text: number; known: number } {
  const known = Math.min(KNOWN_MOST, Math.round(limit / 3));
  // What is left after the question and the labels, with room for the spaces put between cells and lines.
  return { known, text: Math.min(part ? STEP.part : STEP.all, Math.max(500, Math.floor((limit - known - PROMPT.length - 200) * 0.9))) };
}

/** Where the next step ends: at the end of a paragraph, so far as that fits. */
export function stepEnd(blocks: readonly Span[], from: number, upTo: number, size: number): number {
  if (upTo - from <= size) return upTo;
  const fits = blocks.filter((b) => b.end > from && b.end <= from + size).at(-1);
  return fits?.end ?? from + size;
}

export const PROMPT = "List the people in this story or history, from what is quoted. Keep those already known, under the same names, and add what is new.";
export function knownSoFar(data: Characters, upTo: number, most = KNOWN_MOST): AiContext[] {
  const lines = asOf(data, upTo).map((p) => `${p.name}${p.also.length ? ` (also ${p.also.join(", ")})` : ""}: ${p.who}`);
  return lines.length ? [{ label: "Known so far", title: "", text: lines.join("\n").slice(0, most) }] : [];
}
