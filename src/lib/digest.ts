// Main points and what goes with them, without a screen: where the digests an AI wrote are kept and how they are read
// back, what can be said about a text before it is read, a contents list for a text without headings, and the few
// words added to a notepad. Used by the reader and by an item's own page.
import { DATA_TASKS, type DataOf } from "./aiTasks";
import { keySentences, keyTerms } from "./gist";
import type { Place } from "./search";
import { sentences, words } from "./sentences";
import { readShape } from "./shape";
import type { Kept, Note } from "./types";

// ── Kept digests ──
/** The kind they are kept as, the same as the check's main points, so each can use what the other had written. */
export const DIGEST = "digest";
export type DigestData = DataOf<"digest">;
export interface Digest extends DigestData {
  /** The part of the item it is about, as text offsets, and its heading ("" when it has none). */
  start: number;
  end: number;
  title: string;
  by: string;
}
/** `words` is textKey of what was summed up. */
export const digestKey = (start: number, end: number, words: string, title: string) => `${start}-${words}#${end}~${title}`;
const KEY = /^(\d+)-\w+#(\d+)~([\s\S]*)$/;

/** The digests of parts, in the order of the text. Of two for the same part, the one that goes further, then the newer. */
export function digestsOf(rows: readonly Kept[]): Digest[] {
  const best = new Map<number, Digest & { at: number }>();
  for (const row of rows) {
    const m = KEY.exec(row.key), data = m && readShape(DATA_TASKS.digest, row.data);
    if (!m || !data?.summary) continue;
    const start = +m[1], end = +m[2], old = best.get(start);
    if (!old || end > old.end || (end === old.end && row.updatedAt > old.at)) best.set(start, { ...data, start, end, title: m[3], by: row.by, at: row.updatedAt });
  }
  return [...best.values()].sort((a, b) => a.start - b.start).map(({ at: _, ...d }) => d);
}

/** A digest in one line: its first sentence. */
export function gistOf(summary: string, lang?: string): string {
  const [first] = sentences(summary, lang);
  return first ? summary.slice(...first).replace(/\s+/g, " ") : "";
}

/** One part's main points as Markdown. */
export function pointsMarkdown(title: string, d: { summary?: string; points: string[]; terms?: DigestData["terms"]; by?: string }): string {
  const out = [`**${title}**`, ""];
  if (d.summary) out.push(d.summary, "");
  out.push(...d.points.map((p) => `- ${p.replace(/\s+/g, " ")}`));
  if (d.terms?.length) out.push("", ...d.terms.map((t) => `- *${t.term}*: ${t.meaning}`));
  if (d.by) out.push("", `*Written by AI (${d.by}).*`);
  return out.join("\n");
}
/** The summary of an item that grows as it is read, as Markdown. */
export const digestsMarkdown = (title: string, list: readonly Digest[]): string =>
  [`# ${title}`, ...list.map((d, i) => pointsMarkdown(d.title || `Part ${i + 1}`, { summary: d.summary, points: d.points.map((p) => p.text), terms: d.terms, by: d.by }))].join("\n\n");

// ── Before reading ──
/** Much of a story should not be picked out before it is read. */
export const isStory = (genre: string, text: string): boolean =>
  genre === "Fiction" || (text.slice(0, 30_000).match(/[”"’],?\s+(?:he|she|they|I|\p{Lu}\p{Ll}+)\s+(?:said|asked|replied)\b/gu)?.length ?? 0) > 5;

export interface Before {
  /** The first sentences. */
  first: Place[];
  /** Sentences further on that say the most (none for a story). */
  key: Place[];
  terms: string[];
}
/** What can be said of a text before reading it, without any AI. `text` has a paragraph to a line. */
export function beforeReading(text: string, story: boolean, lang?: string): Before {
  const first: Place[] = [];
  for (const line of text.matchAll(/[^\n]+/g)) {
    for (const [a, b] of sentences(line[0], lang)) {
      if (first.length < 2 && words(line[0].slice(a, b), lang).length >= 6) first.push([line.index + a, line.index + b]);
    }
    if (first.length === 2) break;
  }
  const after = first.length ? first[first.length - 1][1] : 0;
  const key = story ? [] : keySentences(text.slice(after), 3, lang).map(([a, b]): Place => [a + after, b + after]);
  return { first, key, terms: keyTerms(text, 8, lang) };
}

// ── A contents list for a text without headings ──
export const CONTENTS = "contents";
export interface ContentsPart {
  /** Where it starts, the name it has, and its exact first words, which find it again. */
  at: number;
  title: string;
  first: string;
}
/** Shorter texts than this need no list. */
export const LIST_WORDS = 1200;
/** About five minutes of reading a stretch, and never more than a list that can be taken in. */
const STRETCH_WORDS = 1100, MOST_PARTS = 30;
const NAME_WORDS = 7;

/** "Attention works like a spotlight. It…" */
export function firstWords(text: string, n = NAME_WORDS): string {
  const all = text.trim().split(/\s+/), some = all.slice(0, n).join(" ");
  const sentence = /^.*?[.!?…।](?=\s|$)/.exec(some)?.[0];
  if (sentence && sentence.split(" ").length >= 3) return sentence.replace(/[.।]$/, "");
  return all.length > n ? `${some.replace(/[\s,;:.–—-]+$/, "")}…` : some;
}

/** Cuts a text without headings into stretches that begin with a paragraph, each a few minutes long. */
export function stretches(text: string, blocks: readonly { start: number; end: number }[], totalWords: number): ContentsPart[] {
  const size = (Math.max(STRETCH_WORDS, Math.ceil(totalWords / MOST_PARTS)) / Math.max(1, totalWords)) * text.length;
  const starts: number[] = [];
  for (const b of blocks) if (b.end > b.start && (!starts.length || b.start - starts[starts.length - 1] >= size)) starts.push(b.start);
  // A short tail belongs to the stretch before it.
  if (starts.length > 1 && text.length - starts[starts.length - 1] < size / 3) starts.pop();
  return starts.map((at) => {
    const first = text.slice(at, at + 200).split("\n")[0].trim();
    return { at: text.indexOf(first, at), title: firstWords(first), first: first.slice(0, 60) };
  }).filter((p) => p.first);
}

/** A kept list, checked against the text as it is now. Parts whose words are gone are left out. */
export function readContents(data: unknown, text: string): ContentsPart[] {
  const parts = (data as { parts?: unknown } | null)?.parts;
  if (!Array.isArray(parts)) return [];
  const out: ContentsPart[] = [];
  for (const p of parts as Partial<ContentsPart>[]) {
    if (typeof p?.title !== "string" || typeof p.first !== "string" || typeof p.at !== "number" || !p.title.trim()) continue;
    const at = text.startsWith(p.first, p.at) ? p.at : text.indexOf(p.first);
    if (at >= 0 && !out.some((x) => x.at === at)) out.push({ at, title: p.title, first: p.first });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ── Words added to a notepad ──
type Block = { type: string; content?: { type: string; text: string; marks?: { type: string }[] }[] };
/** A note with a heading line and some words added at its end. */
export function addToNote<T extends Pick<Note, "doc" | "text">>(note: T, heading: string, said: string): T {
  const old = ((note.doc as { content?: Block[] } | null)?.content ?? []).filter((b, i, all) => !(all.length === 1 && b.type === "paragraph" && !b.content?.length));
  const content = [...old, { type: "paragraph", content: [{ type: "text", text: heading, marks: [{ type: "bold" }] }] }, { type: "paragraph", content: [{ type: "text", text: said }] }];
  return { ...note, doc: { type: "doc", content }, text: [note.text.trim(), heading, said].filter(Boolean).join("\n") };
}

// ── Once a card ──
/** The kind of kept row that says the card for a finished item has been shown. */
export const FINISHED = "finished-card";
/** `at`: they answered or closed it, and it doesn't come again. Without it the card still waits, with what they had typed. */
export interface Finished { at?: number; said?: string }
export const cardWaits = (row: Pick<Kept, "data"> | undefined): boolean => {
  const data = row?.data as Finished | undefined;
  return !data?.at && typeof data?.said === "string";
};
export const TAKEAWAY = "What I take from it";
