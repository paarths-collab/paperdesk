// Finding words in every text of the library. All of it happens on this device, offline too.
import { db } from "./db";
import { normalizeDoc } from "./repo";
import { around, findPlaces, fold, itemWords, searchWords } from "./search";
import type { Doc } from "./types";

/** One item found: `places` are in its text (none when only the title or author matched). */
export interface Found {
  /** Without its html and text. */
  doc: Doc;
  inTitle: boolean;
  places: { start: number; end: number; before: string; match: string; after: string }[];
  /** There are more places than were listed. */
  more: boolean;
}

/**
 * Looks for the words in every item, a few at a time: items whose title or author has them come first, then the
 * rest from newest to oldest, each as soon as it is found. Every word must be in the item somewhere.
 */
export async function* searchTexts(q: string, opts: { perItem?: number; only?: (d: Doc) => boolean; signal?: AbortSignal; around?: [before: number, after: number] } = {}): AsyncGenerator<Found> {
  const words = searchWords(q), perItem = opts.perItem ?? 3, d = db();
  if (!words.length) return;
  const rows: { doc: Doc; about: string; inTitle: boolean }[] = [];
  await d.docs.each((row) => {
    if (row.deleted) return;
    const doc = normalizeDoc({ ...row, html: "", text: "" });
    if (opts.only && !opts.only(doc)) return;
    const about = itemWords(doc), head = fold(`${doc.title}\n${doc.author}`);
    rows.push({ doc, about, inTitle: words.every((w) => head.includes(w)) });
  });
  rows.sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || b.doc.addedAt - a.doc.addedAt);
  for (const { doc, about, inTitle } of rows) {
    if (opts.signal?.aborted) return;
    const text = (doc.apart ? (await d.contents.get(doc.id))?.text : (await d.docs.get(doc.id))?.text) || "";
    if (opts.signal?.aborted) return;
    const folded = fold(text), missing = words.filter((w) => !folded.includes(w));
    if (!missing.every((w) => about.includes(w))) continue;
    // Words that are only in the title ("history" of "A History of Tea") don't have to be near the others.
    const list = findPlaces(folded, words.filter((w) => !missing.includes(w)), perItem + 1);
    yield { doc, inTitle, places: list.slice(0, perItem).map((p) => ({ start: p[0], end: p[1], ...around(text, p, ...(opts.around ?? [])) })), more: list.length > perItem };
  }
}

/** The long items among `docs` (their text isn't in lists) that have every word, with the words around the first place. */
export async function longMatches(q: string, docs: Doc[], signal?: AbortSignal): Promise<Map<string, string>> {
  const found = new Map<string, string>(), words = searchWords(q), ids = new Set(docs.filter((d) => d.apart).map((d) => d.id));
  if (!words.length || !ids.size) return found;
  // Little before the find: the list shows two short lines (as for the items whose text is in the list).
  for await (const f of searchTexts(q, { perItem: 1, only: (d) => ids.has(d.id), signal, around: [24, 150] })) {
    const p = f.places[0];
    found.set(f.doc.id, p ? p.before + p.match + p.after : "");
  }
  return found;
}
