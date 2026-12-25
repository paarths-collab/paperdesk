import { around, fold, findPlaces, itemWords, searchWords } from "../lib/search";
import type { Doc, Highlight, Note } from "../lib/types";

export type Status = "unread" | "reading" | "finished";
export const statusOf = (d: Pick<Doc, "done" | "progress">): Status =>
  d.done || d.progress > 0.97 ? "finished" : d.progress > 0.02 ? "reading" : "unread";

export const kindLabel = (k: Doc["kind"]) =>
  k === "book" ? "Book" : k === "pdf" ? "PDF" : k === "web-summary" ? "Web summary (AI)" : "Article";

export const minutes = (words: number) => Math.max(1, Math.round((words || 0) / 230));

export function lengthLabel(d: Pick<Doc, "kind" | "words">) {
  const m = minutes(d.words);
  if (d.kind === "article" || d.kind === "web-summary") return `${m} min`;
  return m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`;
}

/** A piece of snippet text, marked or not. Rendered as React text, so nothing is ever parsed as HTML. */
export type Piece = { text: string; mark: boolean };

/** Split plain text into marked and unmarked pieces, whatever the case or accents of the words (which come from
 *  searchWords). Each piece is escaped on its own when rendered, so a mark can never land inside an entity such
 *  as &amp; (the prototype's audited bug). */
export function markPieces(text: string, words: string[]): Piece[] {
  const folded = fold(text), spots: [number, number][] = [];
  for (const w of words.filter(Boolean)) for (let i = folded.indexOf(w); i !== -1; i = folded.indexOf(w, i + w.length)) spots.push([i, i + w.length]);
  const out: Piece[] = [];
  let last = 0;
  for (const [a, b] of spots.sort((x, y) => x[0] - y[0] || y[1] - x[1])) {
    if (a < last) continue; // inside the one before
    if (a > last) out.push({ text: text.slice(last, a), mark: false });
    out.push({ text: text.slice(a, b), mark: true });
    last = b;
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false });
  return out;
}

export interface Filters {
  type: "all" | "article" | "book" | "pdf";
  status: "any" | Status;
  genre: string; // "all" or a genre
  q: string;
  sort: "recent" | "opened" | "title" | "progress" | "length";
}

export interface Match {
  /** Pieces to show under the title: the summary, or where the search words appear in the text. */
  snippet: Piece[];
}

/**
 * Does this item pass the filters? Returns what to show for it, or null. The text of a long item isn't in the
 * list: `inside` is the passage found in it (longMatches in lib/librarySearch.ts), undefined when there is none.
 */
export function matchDoc(d: Doc, f: Filters, inside?: string): Match | null {
  if (f.type !== "all" && d.kind !== f.type) return null;
  if (f.status !== "any" && statusOf(d) !== f.status) return null;
  if (f.genre !== "all" && d.genre !== f.genre) return null;
  const words = searchWords(f.q);
  const summary = d.summary ? [{ text: d.summary, mark: false }] : [];
  if (!words.length) return { snippet: summary };
  const about = itemWords(d);
  const body = (d.text || "").replace(/\s+/g, " "), folded = fold(body);
  if (!words.every((w) => about.includes(w) || folded.includes(w))) return inside === undefined ? null : { snippet: markPieces(inside, words) };
  // Show where the words appear in the text.
  const here = words.filter((w) => folded.includes(w) && !about.includes(w));
  const [at] = here.length ? findPlaces(folded, here, 1) : [];
  if (at) { const x = around(body, at, 70, 140); return { snippet: markPieces(x.before + x.match + x.after, words) }; }
  return { snippet: summary.length ? markPieces(d.summary, words) : [] };
}

export function sortDocs(rows: Doc[], sort: Filters["sort"]): Doc[] {
  const by: Record<Filters["sort"], (a: Doc, b: Doc) => number> = {
    recent: (a, b) => b.addedAt - a.addedAt,
    opened: (a, b) => (b.openedAt || 0) - (a.openedAt || 0),
    title: (a, b) => a.title.localeCompare(b.title),
    progress: (a, b) => b.progress - a.progress,
    length: (a, b) => b.words - a.words,
  };
  return [...rows].sort(by[sort]);
}

/** A short window of `text` around the first matching term (for note and highlight results). */
export function aroundMatch(text: string, terms: string[], width = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = fold(flat);
  const at = Math.min(...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0), Infinity);
  if (!Number.isFinite(at) || flat.length <= width) return flat.slice(0, width) + (flat.length > width ? "…" : "");
  const from = Math.max(0, at - Math.floor(width / 3));
  return (from > 0 ? "…" : "") + flat.slice(from, from + width) + (from + width < flat.length ? "…" : "");
}

/** Notes and highlights matching every search word (case-insensitive), newest first, at most `max` each. */
export function matchExtras(q: string, notes: Note[], highlights: Highlight[], max = 5) {
  const terms = searchWords(q);
  if (!terms.length) return { terms, notes: [] as Note[], highlights: [] as Highlight[] };
  const has = (s: string) => { const l = fold(s); return terms.every((t) => l.includes(t)); };
  return {
    terms,
    notes: notes.filter((n) => has(`${n.title}\n${n.text}\n${n.tags.join(" ")}`)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max),
    highlights: highlights.filter((h) => !h.deleted && has(`${h.text}\n${h.note}`)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max),
  };
}

export interface HlCount { highlights: number; notes: number }
export function countHighlights(list: Highlight[]): Map<string, HlCount> {
  const m = new Map<string, HlCount>();
  for (const h of list) {
    if (h.deleted) continue;
    const c = m.get(h.docId) || { highlights: 0, notes: 0 };
    c.highlights++;
    if (h.note) c.notes++;
    m.set(h.docId, c);
  }
  return m;
}

/** Only a link to the article itself (a web address with a path) says which article it is. A homepage or a
 *  site name ("nytimes.com", "Substack") only says where it came from. Same rule as the prototype. */
export function articleLink(s: string): boolean {
  s = String(s || "").trim();
  if (!s || /\s/.test(s)) return false;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : "https://" + s);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") && /[^/]/.test(u.pathname);
  } catch {
    return false;
  }
}

/** Removing keeps highlights and notes: adding the same link or PDF again brings them back. */
export function removeQuestion(d: Doc, highlights: number): string {
  const q = `Remove “${d.title}” from your library?`;
  if (!highlights) return q;
  if (d.sourceKey.startsWith("url:")) return `${q} Your highlights and notes are kept: add the same link again and they come back.`;
  if (d.sourceKey.startsWith("pdf:")) return `${q} Your highlights and notes are kept: upload the same PDF again and they come back.`;
  return `${q} Its highlights and notes won’t come back if you add it again later.`;
}

export function countLine(docs: Doc[]): string {
  const n = docs.length;
  const books = docs.filter((d) => d.kind === "book" || d.kind === "pdf").length;
  const articles = n - books;
  const reading = docs.filter((d) => statusOf(d) === "reading").length;
  const s = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  return `${s(n, "item")} · ${s(articles, "article")}, ${books} book${books === 1 ? "" : "s"} or PDF${books === 1 ? "" : "s"} · ${reading} in progress`;
}

/** Other items close to this one: filed together, the same genre, or sharing tags. Closest first, then newest. */
export function relatedDocs(d: Doc, docs: Doc[], max = 3): Doc[] {
  const tags = new Set((d.tags || []).map((t) => t.toLowerCase()));
  const score = (x: Doc) =>
    (d.folderId && x.folderId === d.folderId ? 3 : 0)
    + (d.genre && x.genre === d.genre && d.genre !== "General" ? 2 : 0)
    + (x.tags || []).filter((t) => tags.has(t.toLowerCase())).length;
  return docs.filter((x) => x.id !== d.id).map((x) => ({ x, s: score(x) })).filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || b.x.addedAt - a.x.addedAt).slice(0, max).map((r) => r.x);
}

/** Minutes of reading left, by how far the reader got. */
export const minutesLeft = (d: Pick<Doc, "words" | "progress">) => Math.max(1, Math.round((minutes(d.words) * (1 - Math.min(1, d.progress || 0)))));
