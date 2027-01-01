// "Five things you marked": a few passages a day to meet again. The pick follows from the day and what has been
// shown before, so two devices that have synced show the same ones. Passages never shown come first, older ones
// more often than new ones, Important and Ideas before the rest, and not two from one item when there are others.
import { meaningOf, type Meanings } from "./meanings";
import { dayKey, dayStart, daysLater } from "./recall";
import { allHighlights, docTitles, getSettings } from "./repo";
import { getKept, keep, listKept } from "./study";
import type { Highlight, Settings } from "./types";

export const DAILY_CHOICES = [0, 3, 5, 10];
export const dailyCount = (s: Pick<Settings, "daily">) => s.daily ?? 5;

/** Days before a passage may come back; one marked "less often" waits much longer. */
const AGAIN = 7;
const AGAIN_LESS = 45;
const DAY = 86_400_000;

/** A steady number between 0 and 1 for a passage on a day (FNV-1a): the same on every device. */
function chance(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return ((h >>> 0) + 1) / 0x1_0000_0001;
}
/** Worth meeting again: more than a stray word, unless it is a word that was marked to learn. */
const worth = (h: Highlight, meanings?: Meanings) => h.text.trim().length > 12 || meaningOf(h.color, meanings) === "word";

export interface Past {
  /** When each passage was last shown (the start of that day). */
  last: ReadonlyMap<string, number>;
  /** The ones to show less often. */
  less: ReadonlySet<string>;
}

/** The passages for the day `now` falls in: at most `n`. Highlights made today wait until tomorrow. */
export function pickDaily(highlights: readonly Highlight[], past: Past, meanings: Meanings | undefined, now: number, n: number): string[] {
  if (n <= 0) return [];
  const today = dayStart(now), key = dayKey(now);
  const ranked = highlights.flatMap((h) => {
    if (h.created >= today || !worth(h, meanings)) return [];
    const shown = past.last.get(h.id), less = past.less.has(h.id);
    if (shown !== undefined && shown < today && shown >= daysLater(now, -(less ? AGAIN_LESS : AGAIN) + 1)) return [];
    const does = meaningOf(h.color, meanings);
    const weight = (does === "important" || does === "idea" ? 2 : 1) * (1 + Math.min(365, (today - h.created) / DAY) / 90) * (less ? 0.25 : 1);
    // A weighted draw: the smallest comes first. Ones shown before stand behind all that never were.
    return [{ h, seen: shown !== undefined && shown < today ? 1 : 0, at: -Math.log(chance(`${key} ${h.id}`)) / weight }];
  }).sort((a, b) => a.seen - b.seen || a.at - b.at || a.h.id.localeCompare(b.h.id));
  const out: string[] = [], from = new Map<string, number>();
  // One of each item first, then a second one, then whatever is left.
  for (const most of [1, 2, Infinity]) {
    for (const { h } of ranked) {
      if (out.length >= n) return out;
      const have = from.get(h.docId) ?? 0;
      if (have >= most || out.includes(h.id)) continue;
      out.push(h.id);
      from.set(h.docId, have + 1);
    }
  }
  return out;
}

/** What is kept: one row for each month, and one for what is to come less often. */
interface Month { days: Record<string, { ids: string[]; seen: string[] }> }
const KIND = "daily";
const LESS = "less";
const monthOf = (day: string) => day.slice(0, 7);

async function history(): Promise<Past & { months: Map<string, Month> }> {
  const last = new Map<string, number>(), months = new Map<string, Month>();
  let less = new Set<string>();
  for (const row of await listKept("", KIND)) {
    if (row.key === LESS) { less = new Set((row.data as { ids?: string[] })?.ids ?? []); continue; }
    const month = row.data as Month | null;
    if (!month?.days) continue;
    months.set(row.key, month);
    for (const [day, { seen }] of Object.entries(month.days)) {
      const [y, m, d] = day.split("-").map(Number), at = dayStart(new Date(y, m - 1, d, 12).getTime());
      for (const id of seen ?? []) if (at > (last.get(id) ?? 0)) last.set(id, at);
    }
  }
  return { last, less, months };
}

export interface Today {
  day: string;
  /** The day's passages that are still there, in the order they are shown. */
  list: Highlight[];
  seen: Set<string>;
  less: ReadonlySet<string>;
}

/** Today's passages. Nothing is written by looking: the day is kept once one has been shown. */
export async function todaysPick(now = Date.now()): Promise<Today> {
  const settings = await getSettings(), n = dailyCount(settings), day = dayKey(now);
  if (!n) return { day, list: [], seen: new Set(), less: new Set() };
  const [{ months, less, last }, all, items] = await Promise.all([history(), allHighlights(), docTitles()]);
  const here = new Set(items.map((d) => d.id)), live = all.filter((h) => here.has(h.docId)), byId = new Map(live.map((h) => [h.id, h]));
  const kept = months.get(monthOf(day))?.days[day];
  // The number may have been changed since the day was kept, and some may be gone.
  let ids = (kept?.ids ?? []).filter((id) => byId.has(id)).slice(0, n);
  if (ids.length < n) ids = [...ids, ...pickDaily(live.filter((h) => !ids.includes(h.id)), { last, less }, settings.meanings, now, n - ids.length)];
  return { day, list: ids.map((id) => byId.get(id)!), seen: new Set(kept?.seen ?? []), less };
}

/** Notes that a passage of the day has been shown. */
export async function markShown(day: string, ids: string[], id: string): Promise<void> {
  const month = (await getKept<Month>("", KIND, monthOf(day)))?.data ?? { days: {} };
  const was = month.days[day], seen = was?.seen ?? [];
  if (seen.includes(id) && was?.ids.join() === ids.join()) return;
  await keep("", KIND, monthOf(day), { days: { ...month.days, [day]: { ids, seen: seen.includes(id) ? seen : [...seen, id] } } });
}

/** "Less often", or "keep showing" after all. */
export async function showLess(id: string, less: boolean): Promise<void> {
  const ids = (await getKept<{ ids: string[] }>("", KIND, LESS))?.data.ids ?? [];
  if (ids.includes(id) === less) return;
  await keep("", KIND, LESS, { ids: less ? [...ids, id] : ids.filter((x) => x !== id) });
}
