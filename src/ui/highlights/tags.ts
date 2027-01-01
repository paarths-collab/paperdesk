// The tags on highlights and on items are one set: "Work" and "work" are one tag. Renaming one to another's name
// joins them. Every change comes with the way back.
import { fold } from "../../lib/search";
import type { Doc, Highlight } from "../../lib/types";
import { allHighlights, listDocs, putBackHighlights, putHighlights, updateDoc } from "../notesDeps";
import type { Told, Undo } from "./changes";

export const TAG_MAX = 40;
/** "#deep  work " as it is kept: "deep work". */
export const cleanTag = (t: string) => t.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, TAG_MAX);
/** The tags after adding what was typed: "memory, #sleep" is two, and nothing is added twice. */
export function withTags(tags: readonly string[] | undefined, typed: string): string[] {
  const out = [...(tags ?? [])];
  for (const t of typed.split(",").map(cleanTag)) if (t && !out.some((x) => fold(x) === fold(t))) out.push(t);
  return out;
}
/** The tags with `from` renamed to `to` (or taken away, when `to` is ""). A tag that is now there twice stays once. */
export function renamed(tags: readonly string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const next = fold(t) === fold(from) ? to : t;
    if (next && !out.some((x) => fold(x) === fold(next))) out.push(next);
  }
  return out;
}

export interface TagCount { name: string; highlights: number; items: number }
/** Every tag in use, the most used first. */
export function countTags(highlights: readonly Pick<Highlight, "tags">[], items: readonly Pick<Doc, "tags">[]): TagCount[] {
  const out = new Map<string, TagCount>();
  const add = (name: string, where: "highlights" | "items") => {
    let c = out.get(fold(name));
    if (!c) out.set(fold(name), (c = { name, highlights: 0, items: 0 }));
    c[where]++;
  };
  for (const h of highlights) for (const t of h.tags ?? []) add(t, "highlights");
  for (const d of items) for (const t of d.tags ?? []) add(t, "items");
  return [...out.values()].sort((a, b) => b.highlights + b.items - a.highlights - a.items || a.name.localeCompare(b.name));
}

const has = (tags: readonly string[] | undefined, tag: string) => !!tags?.some((t) => fold(t) === fold(tag));

/** Renames a tag everywhere, or removes it (`to` = ""). Items keep their own tags from being sorted over again. */
export async function retag(from: string, to: string, told?: Told): Promise<{ changed: number; undo: Undo }> {
  const next = cleanTag(to);
  const highlights = (await allHighlights()).filter((h) => has(h.tags, from)), items = (await listDocs()).filter((d) => has(d.tags, from));
  const counting = (tell?: Told) => { let done = 0; return (n: number) => tell?.((done += n), highlights.length); };
  await putHighlights(highlights.map((h) => ({ ...h, tags: renamed(h.tags!, from, next) })), counting(told));
  for (const d of items) await updateDoc(d.id, { tags: renamed(d.tags, from, next), userSet: { ...d.userSet, tags: true } });
  return {
    changed: highlights.length + items.length,
    undo: async (back) => {
      const gone = await putBackHighlights(highlights, counting(back));
      for (const d of items) await updateDoc(d.id, { tags: d.tags, userSet: d.userSet });
      return gone.size;
    },
  };
}
