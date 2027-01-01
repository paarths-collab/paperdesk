// Changing the text of an item that has highlights, a reading place and bookmarks on it: they are moved with their
// words, so what the person marked stays where they marked it.
import { putDoc, wholeDoc } from "../content";
import type { ReaderDB } from "../db";
import { countWords } from "../extract/text";
import { keepRevision } from "../recovery";
import { bumpDocsRev, normalizeHighlight, queue, stamp } from "../repo";
import type { Doc, Highlight } from "../types";

/** The top-level blocks of a page: their words and where each starts in the whole text. */
function blocks(html: string): { words: string[]; starts: number[]; all: string } {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const words: string[] = [], starts: number[] = [];
  let at = 0;
  for (const node of body.childNodes) {
    const t = node.textContent ?? "";
    words.push(t);
    starts.push(at);
    at += t.length;
  }
  return { words, starts, all: body.textContent ?? "" };
}

/** Where a place in the old text is in the new one: the blocks both have are paired in order. */
function movedPlaces(oldHtml: string, newHtml: string): (offset: number) => number | null {
  const old = blocks(oldHtml), neu = blocks(newHtml);
  const at = new Map<string, number[]>();
  neu.words.forEach((w, i) => { const l = at.get(w); if (l) l.push(i); else at.set(w, [i]); });
  const used = new Map<string, number>();
  let after = -1;
  const pair = old.words.map((w) => {
    const list = at.get(w);
    if (!list) return -1;
    let n = used.get(w) ?? 0;
    while (n < list.length && list[n] <= after) n++;
    if (n === list.length) return -1;
    used.set(w, n + 1);
    return (after = list[n]);
  });
  return (offset) => {
    let lo = 0, hi = old.starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (old.starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return pair[lo] >= 0 ? neu.starts[pair[lo]] + (offset - old.starts[lo]) : null;
  };
}

/** The occurrence of `words` whose surroundings fit best. */
function find(text: string, words: string, prefix = "", suffix = ""): number | null {
  let best: number | null = null, score = -1;
  for (let i = text.indexOf(words), n = 0; i >= 0 && n < 50; i = text.indexOf(words, i + 1), n++) {
    const s = (text.slice(Math.max(0, i - prefix.length), i) === prefix ? 1 : 0) + (text.slice(i + words.length, i + words.length + suffix.length) === suffix ? 1 : 0);
    if (s > score) { best = i; score = s; }
  }
  return best;
}

export const PAGE_TABLES = (d: ReaderDB) => [d.docs, d.contents, d.highlights, d.positions, d.bookmarks, d.revisions, d.outbox, d.meta];

/** Writes an item's new text and moves everything pinned to the old one. Call inside a transaction over PAGE_TABLES. */
export async function rewritePage(d: ReaderDB, row: Doc, html: string, text: string, patch: Partial<Doc> = {}): Promise<void> {
  const whole = await wholeDoc(d, row);
  await keepRevision(d, "docs", whole, "restore");
  const move = movedPlaces(whole.html, html);
  const next = blocks(html).all;
  await putDoc(d, { ...whole, ...patch, html, text, words: countWords(text), deleted: false, updatedAt: stamp(row.updatedAt) });
  await queue(d, "docs", row.id);
  await bumpDocsRev(d);

  for (const h of await d.highlights.where("docId").equals(row.id).toArray()) {
    if (h.deleted) continue;
    const s = move(h.start), e = move(Math.max(h.start, h.end - 1));
    const start = s !== null && e !== null && next.slice(s, e + 1) === h.text ? s : find(next, h.text, h.prefix, h.suffix);
    // Words that are gone keep their old numbers: the reader looks for them and lists what it can't place.
    if (start === null) continue;
    const end = start + h.text.length;
    const moved: Highlight = { ...h, start, end, prefix: next.slice(Math.max(0, start - 32), start), suffix: next.slice(end, end + 32) };
    if (start === h.start && moved.prefix === h.prefix && moved.suffix === h.suffix) continue;
    await d.highlights.put(normalizeHighlight({ ...moved, updatedAt: stamp(h.updatedAt) }));
    await queue(d, "highlights", h.id);
  }
  const place = await d.positions.get(row.id);
  const to = place && (move(place.offset) ?? find(next, place.snippet));
  if (place && to !== null && to !== undefined && to !== place.offset) {
    await d.positions.put({ ...place, offset: to, updatedAt: stamp(place.updatedAt) });
    await queue(d, "positions", row.id);
  }
  for (const b of await d.bookmarks.where("docId").equals(row.id).toArray()) {
    const at = b.deleted ? null : move(b.offset) ?? find(next, b.snippet);
    if (at === null || at === b.offset) continue;
    await d.bookmarks.put({ ...b, offset: at, updatedAt: stamp(b.updatedAt) });
    await queue(d, "bookmarks", b.id);
  }
}
