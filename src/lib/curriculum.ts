// Recommendations are derived from the current library snapshot. The sequence can be
// saved on this device, but its reasons and progress always reflect the live sources.
import { conceptKey } from "./concepts";
import { finishedReading, missedRecently, rankReading, usable, type Match, type ReadingContext } from "./readingPlan";
import { PATH_LIMIT } from "./readingPath";
import type { Card, Doc } from "./types";

/** A started goal comes first. Otherwise try a gap, then resume the most recent item. */
export function pathSources(docs: readonly Doc[], cards: readonly Card[], now: number) {
  const gaps = new Set(missedRecently(cards, now).map((c) => c.docId));
  const order = (d: Doc) => d.goal?.trim() && !finishedReading(d) ? 0 : gaps.has(d.id) ? 1 :
    !finishedReading(d) && d.progress > .02 ? 2 : d.goal?.trim() ? 3 : finishedReading(d) ? 5 : 4;
  return docs.filter(usable).sort((a, b) => order(a) - order(b) || (b.openedAt || b.addedAt) - (a.openedAt || a.addedAt));
}

/** Repeated interests need two different reads, never just a pair of saves or repeated tags on a single book. */
export function interestsFrom(docs: readonly Doc[]) {
  const byTag = new Map<string, { tag: string; count: number }>();
  for (const d of docs) {
    if (!usable(d) || (!finishedReading(d) && d.progress <= .02)) continue;
    const counted = new Set<string>();
    for (const tag of d.tags.slice(0, 20)) {
      const key = conceptKey(tag);
      if (!key || counted.has(key) || tag.length > 48) continue;
      counted.add(key);
      const prior = byTag.get(key);
      if (prior) prior.count++;
      else byTag.set(key, { tag, count: 1 });
    }
  }
  return [...byTag.values()].filter((t) => t.count >= 2).sort((a, b) => b.count - a.count).slice(0, 5);
}

/** Prefer covering a new concept to suggesting several near-identical treatments in succession. */
export function nextLessons(matches: readonly Match[]) {
  const pool = matches.filter((m) => !finishedReading(m.doc));
  const lessons: Match[] = [], covered = new Set<string>();
  while (pool.length && lessons.length < PATH_LIMIT - 1) {
    let best = 0, top = -1;
    for (let i = 0; i < pool.length; i++) {
      const m = pool[i];
      const repeated = m.terms.length && m.terms.every((t) => covered.has(conceptKey(t)));
      const score = m.score * (repeated ? .4 : 1);
      if (score > top) { top = score; best = i; }
    }
    const [pick] = pool.splice(best, 1);
    lessons.push(pick);
    for (const t of pick.terms) covered.add(conceptKey(t));
  }
  return lessons;
}

export function curriculum(source: Doc, docs: readonly Doc[], cards: readonly Card[], now: number, context: ReadingContext = {}) {
  const { matches, missed } = rankReading(source, docs, cards, now, context);
  const lessons = nextLessons(matches);
  const ids = usable(source) ? [source.id, ...lessons.map((m) => m.doc.id)] : [];
  const prior = matches.filter((m) => finishedReading(m.doc) || m.doc.progress > .02);
  const next = lessons.find((m) => m.doc.progress <= .02);
  return { ids, matches, prior, next, missed };
}

export function pathProgress(items: readonly Doc[]) {
  const done = items.filter(finishedReading).length;
  const read = items.reduce((s, item) => s + (finishedReading(item) ? 1 : Math.max(0, item.progress)), 0);
  const percent = items.length ? Math.floor(100 * read / items.length) : 0;
  return { done, percent, next: items.find((d) => !finishedReading(d)) };
}
