// What the AI has said about the people, as far as was read when it said it. Every statement, the other names too, is
// kept with the place it reaches, so one made further on is never shown to someone who has gone back. One is kept only
// if the text before that place bears it out: the names are written there, a quote of a few words stands in a sentence
// that names the person, and two who are linked (or said to be one) come together in some paragraph. It is asked in
// steps, and what was really sent is remembered.
import type { AiContext } from "../../lib/ai";
import type { DataOf } from "../../lib/aiTasks";
import { mentionsOf, partsOf, type Span } from "../../lib/people";
import { quotePlaces } from "../../lib/quotes";
import { fold, type Place } from "../../lib/search";
import { sentences, words } from "../../lib/sentences";
import { getKept, keep } from "../../lib/study";

export interface Link { name: string; how: string }
export interface Note { upTo: number; name: string; also: string[]; who: string; links: Link[] }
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

const unique = (names: readonly string[], but: string) => [...new Map(names.map((n) => [fold(n), n])).values()].filter((n) => fold(n) !== fold(but));
export interface Said { name: string; also: string[]; who: string; links: Link[] }

/** What may be shown to someone who has read up to `upTo`: the latest thing said at or before there. */
export function asOf(data: Characters, upTo: number): Said[] {
  const latest = data.people.flatMap((p) => {
    const seen = p.notes.filter((n) => n.upTo <= upTo).sort((a, b) => b.upTo - a.upTo);
    if (!seen.length) return [];
    const { name, who, links } = seen[0];
    return [{ at: seen[0].upTo, name, also: unique(seen.flatMap((n) => [n.name, ...n.also]), name), who, links }];
  }).sort((a, b) => b.at - a.at);
  const out: Said[] = [];
  for (const { at: _at, ...p } of latest) {
    // Two who have since turned out to be one are one, from where that was said.
    const into = out.find((o) => [o.name, ...o.also].some((n) => fold(n) === fold(p.name)));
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
  const where = (names: readonly string[]) => new Set(mentionsOf(read, names, upTo).map((m) => paragraph(m.start).start));
  return {
    /** Every word of the name is written there. */
    written: (name: string) => partsOf(name).length > 0 && partsOf(name).every((w) => mentionsOf(read, [w], upTo).length > 0),
    /** Some paragraph names both. */
    meet: (a: readonly string[], b: readonly string[]) => { const mine = where(a); return [...where(b)].some((p) => mine.has(p)); },
    /** A few words, found there, in a sentence that names them. */
    quoted: (quote: string, names: readonly string[]) => words(quote).length >= 3 && quotePlaces(read, quote).some(([from, to]) => {
      const start = paragraph(from).start, line = text.slice(start, paragraph(to - 1).end);
      const around = sentences(line).filter(([a, b]) => start + a < to && start + b > from).map(([a, b]) => line.slice(a, b)).join(" ");
      return mentionsOf(around, names, around.length).length > 0;
    }),
  };
}

const sharesAWord = (a: string, b: string) => { const mine = partsOf(a).map(fold); return partsOf(b).some((w) => mine.includes(fold(w))); };
/** The first name and surname of a full name that has no title. */
const shortFor = (name: string) => { const all = name.split(/\s+/); return all.length > 1 && partsOf(name).length === all.length ? [all[0], all[all.length - 1]] : []; };

/** Adds an answer about the text from `from` to `upTo`. What the text there doesn't bear out is left out. */
export function absorb(data: Characters, answer: DataOf<"characters">, text: string, upTo: number, by: string, { from = 0, blocks = linesIn(text) }: { from?: number; blocks?: readonly Span[] } = {}): Characters {
  const seen = evidence(text, upTo, blocks), people = data.people.map((p) => ({ ...p, notes: [...p.notes] }));
  const accepted = answer.people.flatMap((said) => {
    const name = said.name.trim(), who = said.who.trim();
    if (!name || !who || !seen.written(name)) return [];
    const also = unique(said.also.map((a) => a.trim()).filter((a) => seen.written(a) && (sharesAWord(name, a) || seen.meet([name], [a]))), name);
    return seen.quoted(said.quote, [name, ...also, ...shortFor(name)]) ? [{ name, also, who, links: said.links }] : [];
  });
  /** Those who may be linked to: told before this place, or accepted now. */
  const others = [...accepted, ...asOf(data, upTo)].map((p) => [p.name, ...p.also]);
  const namesBy = (p: Known, to: number) => p.notes.filter((n) => n.upTo <= to).flatMap((n) => [n.name, ...n.also]).map(fold);
  const used = new Set<Known>();
  for (const said of accepted) {
    const mine = [said.name, ...said.also], folded = mine.map(fold), free = people.filter((p) => !used.has(p));
    let known = free.find((p) => namesBy(p, upTo).includes(folded[0])) ?? free.find((p) => namesBy(p, upTo).some((n) => folded.includes(n)))
      ?? free.find((p) => !namesBy(p, upTo).length && namesBy(p, Infinity).includes(folded[0]));
    if (!known) people.push((known = { name: said.name, notes: [] }));
    used.add(known);
    const links = said.links.filter((l) => {
      const theirs = others.find((names) => names.some((n) => fold(n) === fold(l.name)));
      return !!l.how.trim() && !!theirs && !theirs.some((n) => folded.includes(fold(n))) && seen.meet(mine, theirs);
    });
    known.notes = [...known.notes.filter((n) => n.upTo !== upTo), { upTo, name: said.name, also: said.also, who: said.who, links }].sort((a, b) => a.upTo - b.upTo).slice(-NOTES_MOST);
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
