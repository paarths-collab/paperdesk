// What the AI has said about the people, as far as was read when it said it. Every statement is kept with the place it
// reaches, so one made further on is never shown to someone who has gone back, and one without a quote that is really
// in the text before that place is left out. It is asked in steps: only what was read since last time goes, with the
// names that are known.
import type { AiContext } from "../../lib/ai";
import type { DataOf } from "../../lib/aiTasks";
import { findQuote } from "../../lib/quotes";
import { fold } from "../../lib/search";
import { getKept, keep } from "../../lib/study";

export interface Link { name: string; how: string }
export interface Note { upTo: number; who: string; links: Link[] }
export interface Known { name: string; also: string[]; notes: Note[] }
export interface Characters { reach: number; by: string; people: Known[] }
export const NOBODY: Characters = { reach: 0, by: "", people: [] };
/** So much is sent in one step: the whole of it, or about the two pages someone allows. */
export const STEP = { all: 50_000, part: 5500 } as const;
/** So many steps one press takes at most. */
export const STEPS = 4;

export async function loadCharacters(docId: string): Promise<Characters> {
  const d = (await getKept<Characters>(docId, "characters", "ai"))?.data;
  return d && typeof d.reach === "number" && Array.isArray(d.people) ? d : NOBODY;
}
export const saveCharacters = (docId: string, data: Characters) => keep(docId, "characters", "ai", data, data.by);

/** What may be shown to someone who has read up to `upTo`: the latest thing said at or before there. */
export function asOf(data: Characters, upTo: number): { name: string; also: string[]; who: string; links: Link[] }[] {
  return data.people.flatMap((p) => {
    const note = p.notes.filter((n) => n.upTo <= upTo).sort((a, b) => b.upTo - a.upTo)[0];
    return note ? [{ name: p.name, also: p.also, who: note.who, links: note.links }] : [];
  });
}

const same = (p: { name: string; also: string[] }, names: string[]) => [p.name, ...p.also].some((n) => names.includes(fold(n)));

/** Adds an answer about the text up to `upTo`. What has no quote there is left out. */
export function absorb(data: Characters, answer: DataOf<"characters">, text: string, upTo: number, by: string): Characters {
  const read = text.slice(0, upTo), people = data.people.map((p) => ({ ...p, also: [...p.also], notes: [...p.notes] }));
  const names = new Set([...people.flatMap((p) => [p.name, ...p.also]), ...answer.people.flatMap((p) => [p.name, ...p.also])].map(fold));
  for (const said of answer.people) {
    if (!said.name.trim() || !said.who.trim() || !findQuote(read, said.quote)) continue;
    const mine = [said.name, ...said.also].map(fold);
    let known = people.find((p) => same(p, mine));
    if (!known) people.push((known = { name: said.name, also: [], notes: [] }));
    known.also = [...new Set([...known.also, ...said.also, said.name])].filter((n) => fold(n) !== fold(known!.name));
    const links = said.links.filter((l) => names.has(fold(l.name)) && l.how.trim());
    known.notes = [...known.notes.filter((n) => n.upTo < upTo), { upTo, who: said.who.trim(), links }].slice(-6);
  }
  return { reach: Math.max(data.reach, upTo), by, people };
}

/** Where the next step ends: at the end of a paragraph, so far as that fits. */
export function stepEnd(blocks: readonly { start: number; end: number }[], from: number, upTo: number, size: number): number {
  if (upTo - from <= size) return upTo;
  const fits = blocks.filter((b) => b.end > from && b.end <= from + size).at(-1);
  return fits?.end ?? from + size;
}

export const PROMPT = "List the people in this story or history, from what is quoted. Keep those already known, under the same names, and add what is new.";
export function knownSoFar(data: Characters, upTo: number): AiContext[] {
  const lines = asOf(data, upTo).map((p) => `${p.name}${p.also.length ? ` (also ${p.also.join(", ")})` : ""}: ${p.who}`);
  return lines.length ? [{ label: "Known so far", title: "", text: lines.join("\n").slice(0, 6000) }] : [];
}
