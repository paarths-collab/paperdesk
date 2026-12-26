// What the Highlights page shows: each highlight with its item, the filters (kept in the address, so Back and a
// bookmark bring them back), and the order and headings of the list. No screen here, so it can be tested.
import { DEFAULT_MEANINGS, MEANING_IDS, colorName, meaningOf, type Meanings } from "../../lib/meanings";
import { canonColor } from "../../lib/palette";
import { dayKey, dayStart, daysLater } from "../../lib/recall";
import { fold, searchWords } from "../../lib/search";
import type { Doc, Highlight, MeaningId } from "../../lib/types";

export interface HlRow {
  h: Highlight;
  title: string;
  docGone: boolean;
  folderId?: string;
  /** The item's own tags: a tag means the same on an item and on a highlight in it. */
  docTags?: string[];
}
export type ItemPlace = Pick<Doc, "id" | "title"> & Partial<Pick<Doc, "folderId" | "tags">>;

export function rowsOf(list: Highlight[], items: ItemPlace[]): HlRow[] {
  const by = new Map(items.map((d) => [d.id, d]));
  return list.map((h) => {
    const d = by.get(h.docId);
    return { h, title: d ? d.title || "Untitled" : "Removed article", docGone: !d, folderId: d?.folderId ?? "", docTags: d?.tags ?? [] };
  });
}

/** The words for each meaning here. A name the person gave the colour in Settings comes first. */
export const WORDS: Record<MeaningId, string> = { important: "Important", new: "New knowledge", confusing: "To clear up", idea: "Ideas", word: "Words", action: "To do" };
const ORDER: MeaningId[] = ["important", "new", "confusing", "idea", "word", "action"];

export interface Kind { key: string; label: string; does?: MeaningId; color: string }
/** What a highlight of this colour is. Two colours with the same name and the same effect are one. */
export function kindOf(color: string, meanings: Meanings): Kind {
  const c = canonColor(color), does = meaningOf(c, meanings), own = meanings[c]?.label;
  return { key: own ? `${does ?? c}:${own}` : does ?? c, label: own || (does ? WORDS[does] : colorName(c)), does, color: c };
}
/** The kinds in use, in the order of the filters. */
export function kindsIn(rows: HlRow[], meanings: Meanings): Kind[] {
  const out = new Map<string, Kind>(), seen = new Set<string>();
  for (const { h } of rows) {
    if (seen.has(h.color)) continue;
    seen.add(h.color);
    const k = kindOf(h.color, meanings);
    if (!out.has(k.key)) out.set(k.key, k);
  }
  const at = (k: Kind) => (k.does ? ORDER.indexOf(k.does) : MEANING_IDS.length);
  return [...out.values()].sort((a, b) => at(a) - at(b) || a.label.localeCompare(b.label));
}

export type When = "" | "week" | "month" | "range";
export type GroupBy = "date" | "item" | "tag";
export interface Filters {
  q: string; kind: string; doc: string; folder: string; tag: string;
  when: When; from: string; to: string;
  note: boolean; nocard: boolean;
  by: GroupBy;
}
export const NO_FILTERS: Filters = { q: "", kind: "", doc: "", folder: "", tag: "", when: "", from: "", to: "", note: false, nocard: false, by: "date" };

const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "");
export function filtersFrom(p: URLSearchParams): Filters {
  const when = p.get("when"), by = p.get("by");
  return {
    q: p.get("q") ?? "", kind: p.get("kind") ?? "", doc: p.get("doc") ?? "", folder: p.get("folder") ?? "", tag: p.get("tag") ?? "",
    when: when === "week" || when === "month" || when === "range" ? when : "", from: day(p.get("from")), to: day(p.get("to")),
    note: p.get("note") === "1", nocard: p.get("nocard") === "1", by: by === "item" || by === "tag" ? by : "date",
  };
}
export function addressOf(f: Filters): string {
  const p = new URLSearchParams({ view: "highlights" });
  for (const k of ["q", "kind", "doc", "folder", "tag", "when"] as const) if (f[k]) p.set(k, f[k]);
  if (f.when === "range") { if (f.from) p.set("from", f.from); if (f.to) p.set("to", f.to); }
  if (f.note) p.set("note", "1");
  if (f.nocard) p.set("nocard", "1");
  if (f.by !== "date") p.set("by", f.by);
  return `#/notes?${p}`;
}
/** How many of the filters behind "More filters" are on. */
export const moreOn = (f: Filters) => [f.doc, f.folder, f.tag, f.when, f.note, f.nocard].filter(Boolean).length;

/** The first day of this week (Monday) or month, as the reading day it starts. */
function since(when: "week" | "month", now: number): number {
  const d = new Date(dayStart(now));
  return daysLater(now, when === "week" ? -((d.getDay() + 6) % 7) : 1 - d.getDate());
}
const fromDay = (key: string) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d, 12).getTime(); };

const hays = new WeakMap<HlRow, string>();
const hay = (r: HlRow) => {
  let t = hays.get(r);
  if (t === undefined) hays.set(r, (t = fold(`${r.h.text}\n${r.h.note}\n${r.title}\n${(r.h.tags ?? []).join("\n")}`)));
  return t;
};
export const tagsOfRow = (r: HlRow): string[] => (r.docTags?.length ? [...(r.h.tags ?? []), ...r.docTags] : r.h.tags ?? []);

/** The rows that pass every filter, newest first; in reading order when they are of one item. */
export function filterHighlights(rows: HlRow[], filters: Partial<Filters>, meanings: Meanings = DEFAULT_MEANINGS, withCard: ReadonlySet<string> = new Set(), now = Date.now()): HlRow[] {
  const f = { ...NO_FILTERS, ...filters }, words = searchWords(f.q), tag = fold(f.tag);
  const from = f.when === "week" || f.when === "month" ? since(f.when, now) : f.when === "range" && f.from ? dayStart(fromDay(f.from)) : 0;
  const to = f.when === "range" && f.to ? daysLater(fromDay(f.to), 1) : Infinity;
  const kinds = new Map<string, string>();
  const kind = (c: string) => { let k = kinds.get(c); if (k === undefined) kinds.set(c, (k = kindOf(c, meanings).key)); return k; };
  const out = rows.filter((r) =>
    (!f.kind || kind(r.h.color) === f.kind) &&
    (!f.doc || r.h.docId === f.doc) &&
    (!f.folder || r.folderId === f.folder) &&
    (!tag || tagsOfRow(r).some((t) => fold(t) === tag)) &&
    r.h.created >= from && r.h.created < to &&
    (!f.note || !!r.h.note.trim()) &&
    (!f.nocard || !withCard.has(r.h.id)) &&
    words.every((w) => hay(r).includes(w)));
  return f.doc ? out.sort((a, b) => a.h.start - b.h.start) : out.sort((a, b) => b.h.created - a.h.created);
}

export type Entry = { head: string; key: string } | { row: HlRow; key: string };

/** "Today", "Yesterday", "This week", "This month", then "November 2026". */
function dateHeads(now: number) {
  const today = dayKey(now), yesterday = dayKey(daysLater(now, -1)), week = since("week", now), month = since("month", now);
  const names = new Map<string, string>();
  return (at: number): string => {
    if (at >= week) { const k = dayKey(at); return k >= today ? "Today" : k === yesterday ? "Yesterday" : "Earlier this week"; }
    if (at >= month) return "Earlier this month";
    const d = new Date(dayStart(at)), k = `${d.getFullYear()}-${d.getMonth()}`;
    let name = names.get(k);
    if (!name) names.set(k, (name = d.toLocaleDateString("en-GB", { month: "long", year: "numeric" })));
    return name;
  };
}

/** The rows with their headings. `rows` come newest first from filterHighlights; one item's passages are read in order. */
export function grouped(rows: HlRow[], by: GroupBy, now = Date.now()): Entry[] {
  const groups = new Map<string, { head: string; rows: HlRow[] }>();
  const put = (key: string, head: string, row: HlRow) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { head, rows: [] }));
    g.rows.push(row);
  };
  const date = dateHeads(now);
  for (const r of rows) {
    if (by === "item") put(r.h.docId, r.title, r);
    else if (by === "tag") {
      const tags = tagsOfRow(r);
      if (!tags.length) put("", "No tag", r);
      else for (const t of new Map(tags.map((x) => [fold(x), x])).values()) put(`#${fold(t)}`, t, r);
    } else { const head = date(r.h.created); put(head, head, r); }
  }
  const list = [...groups];
  if (by === "tag") list.sort(([a, x], [b, y]) => Number(!a) - Number(!b) || x.head.localeCompare(y.head));
  if (by === "item") list.forEach(([, g]) => g.rows.sort((a, b) => a.h.start - b.h.start));
  return list.flatMap(([k, g]): Entry[] => [{ head: g.head, key: `head:${k}` }, ...g.rows.map((row) => ({ row, key: `${k}:${row.h.id}` }))]);
}
