// The list of highlights, cut up the ways people look for things: by what the colour stands for, by tag, by section.
// Plain functions; HighlightsTab.tsx draws them.
import { labelOf, meaningOf } from "../../lib/meanings";
import { canonColor } from "../../lib/palette";
import { fold } from "../../lib/search";
import type { Card, Highlight, MeaningId, Settings, Task } from "../../lib/types";
import type { Section } from "../kit";
import { makesCards } from "./made";

type Meanings = Settings["meanings"];

/** One thing the colours in use stand for. Two colours with the same name and the same effect are one. */
export interface Kind { key: string; label: string; colors: string[]; does?: MeaningId; count: number }
const kindKey = (color: string, meanings: Meanings) => `${meaningOf(color, meanings) ?? ""}:${labelOf(color, meanings)}`;
export const isKind = (h: Highlight, k: Kind, meanings: Meanings) => kindKey(h.color, meanings) === k.key;
export function kindsOf(list: Highlight[], { meanings, colors }: Pick<Settings, "meanings" | "colors">): Kind[] {
  const out = new Map<string, Kind>(), place = new Map(colors.map((c, i) => [canonColor(c), i]));
  for (const h of list) {
    const color = canonColor(h.color), key = kindKey(color, meanings);
    const k = out.get(key) ?? { key, label: labelOf(color, meanings), colors: [], does: meaningOf(color, meanings), count: 0 };
    k.count++;
    if (!k.colors.includes(color)) k.colors.push(color);
    out.set(key, k);
  }
  // As in the menu; colours that are no longer in it come last.
  const at = (k: Kind) => Math.min(...k.colors.map((c) => place.get(c) ?? 99));
  return [...out.values()].sort((a, b) => at(a) - at(b) || b.count - a.count);
}

export interface Tag { name: string; count: number }
/** The tags in use, most used first. "Work" and "work" are one. */
export function tagsOf(list: Highlight[]): Tag[] {
  const out = new Map<string, Tag>();
  for (const h of list) for (const name of h.tags ?? []) {
    const t = out.get(fold(name)) ?? { name, count: 0 };
    t.count++;
    out.set(fold(name), t);
  }
  return [...out.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
export const hasTag = (h: Highlight, name: string) => !!h.tags?.some((t) => fold(t) === fold(name));
const TAG_MAX = 40;
/** The tags after adding what was typed: "memory, #sleep" is two, and nothing is added twice. */
export function addTags(tags: string[] | undefined, typed: string): string[] {
  const out = [...(tags ?? [])];
  for (const raw of typed.split(",")) {
    const t = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, TAG_MAX);
    if (t && !out.some((x) => fold(x) === fold(t))) out.push(t);
  }
  return out;
}

export interface Part { section: Section; items: Highlight[] }
/** The highlights under the headings they stand under now, in reading order. `at` tells where one is in the text. */
export function bySection(list: Highlight[], sections: Section[], at: (h: Highlight) => number): Part[] {
  const out: Part[] = [];
  let i = 0;
  for (const h of list) {
    while (i < sections.length - 1 && sections[i].end <= at(h)) i++;
    const last = out[out.length - 1];
    if (last?.section === sections[i]) last.items.push(h); else out.push({ section: sections[i], items: [h] });
  }
  return out;
}

/** The ones whose colour makes a card and that have none: from before the colours did anything, or from another device. */
export function withoutCard(list: Highlight[], cards: Card[], meanings: Meanings): Highlight[] {
  const have = new Set(cards.map((c) => c.highlightId)), words = new Set(cards.filter((c) => c.kind === "word").map((c) => fold(c.front)));
  return list.filter((h) => {
    const does = meaningOf(h.color, meanings);
    return makesCards(does) && !have.has(h.id) && !(does === "word" && words.has(fold(h.text.trim())));
  });
}

/** What came of a highlight. */
export interface Came { cards: Card[]; tasks: Task[] }
/** The same for all of them, by the highlight's id. */
export function cameOf({ cards, tasks }: Came): Map<string, Came> {
  const out = new Map<string, Came>();
  const at = (id: string) => { const c = out.get(id) ?? { cards: [], tasks: [] }; out.set(id, c); return c; };
  for (const c of cards) if (c.highlightId) at(c.highlightId).cards.push(c);
  for (const t of tasks) if (t.highlightId) at(t.highlightId).tasks.push(t);
  return out;
}
