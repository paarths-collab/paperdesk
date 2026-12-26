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
/** A heading in a key: the key is part of the row's id, which a sync server refuses with a line break or past 512 letters. */
const TITLE_MOST = 120;
/**
 * `words` is textKey of what was summed up. `partStart` is where the part itself begins: further back than `start` when
 * only its last pages were summed up. (Written among the words, so the key reads as it always did.)
 */
export const digestKey = (start: number, end: number, words: string, title: string, partStart = start) =>
  `${start}-${words}${partStart < start ? `_in${partStart}` : ""}#${end}~${[...title.replace(/[\s\u0000-\u001f]+/g, " ").trim()].slice(0, TITLE_MOST).join("")}`;
const KEY = /^(\d+)-\w+?(?:_in(\d+))?#(\d+)~([\s\S]*)$/;

/**
 * The digests of parts, in the order of the text. Of two for the same part, the one that goes further, then the newer.
 * Those of a part's last pages begin wherever the reader then was, so they are told apart by where the part begins:
 * one is shown for it, and none when a summary of the whole part reaches as far. No row is touched.
 */
export function digestsOf(rows: readonly Kept[]): Digest[] {
  const whole = new Map<number, Digest & { at: number }>(), last = new Map<number, Digest & { at: number }>();
  for (const row of rows) {
    const m = KEY.exec(row.key), data = m && readShape(DATA_TASKS.digest, row.data);
    if (!m || !data?.summary) continue;
    const start = +m[1], end = +m[3], best = m[2] === undefined ? whole : last, part = m[2] === undefined ? start : +m[2], old = best.get(part);
    if (!old || end > old.end || (end === old.end && row.updatedAt > old.at)) best.set(part, { ...data, start, end, title: m[4], by: row.by, at: row.updatedAt });
  }
  const tails = [...last].filter(([part, d]) => !((whole.get(part)?.end ?? -1) >= d.end)).map(([, d]) => d);
  return [...whole.values(), ...tails].sort((a, b) => a.start - b.start).map(({ at: _, ...d }) => d);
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
/** Words between quotation marks, in the ways different languages write them. */
const QUOTED = /“([^“”\n]+)”|„([^“”\n]+)[“”]|«([^«»\n]+)»|»([^«»\n]+)«|「([^」\n]+)」|『([^』\n]+)』|"([^"\n]+)"|(?<![\p{L}\p{N}])‘([^‘\n]+?)’(?![\p{L}\p{N}])/gu;
/** A line of talk that opens with a dash. */
const DASHED = /^[ \t]*[—–―][ \t]*\p{L}/gmu;
/** Ways of speaking that a report seldom uses. */
const VIVID = /[”’'"»][^\n]{0,20}?\b(?:cried|whispered|shouted|muttered|exclaimed|murmured|sighed|thought)\b/u;
/** Who is said to have spoken, after the words or before the verb: "said his brother", "Tom said". */
const WHO = "(he|she|they|I|(?:the|a|an|his|her|their|my|our|one)\\s+\\p{Ll}+|\\p{Lu}\\p{Ll}+(?:\\s+\\p{Lu}\\p{Ll}+)?)";
const SPOKE = "(?:said|says|asked|replied|cried|answered|added|told|explained|warned)";
const SPEAKERS = new RegExp(`[”’"'»],?\\s+(?:${SPOKE}\\s+${WHO}|${WHO}\\s+${SPOKE}(?![\\p{L}]))`, "gu");
/** Words said to somebody's face. */
const TO_SOMEONE = /(?<![\p{L}])(?:you|your|yours)(?![\p{L}])/iu;

/**
 * Talk with figures in it reads as a report only when that is clear: many figures for the talk there is, or speakers
 * who are named, none of them coming back and none speaking to anybody. A story has its dates and hours too.
 */
function reports(text: string, quotes: readonly string[]): boolean {
  const figures = text.match(/\d+/g)?.length ?? 0;
  if (figures < 2) return false;
  if (figures >= quotes.length * 2) return true;
  const who = [...text.matchAll(SPEAKERS)].map((m) => (m[1] ?? m[2]).toLowerCase());
  return who.length > 0 && new Set(who).size === who.length && !quotes.some((q) => TO_SOMEONE.test(q));
}

/** Is there much talk in it, told the way a story tells it? A report quotes people too. */
function talks(text: string): boolean {
  const quotes: string[] = [];
  let lively = VIVID.test(text);
  for (const m of text.matchAll(QUOTED)) {
    const words = m.slice(1).find(Boolean)!.trim();
    // A word or two marked out ("so-called") inside a line is not someone speaking.
    const opens = !m.index || text[m.index - 1] === "\n";
    if (!opens && !/[,.!?…。！？،؟]$/.test(words) && text[m.index + m[0].length] !== "," && words.split(/\s+/).length < 4 && !m[5] && !m[6]) continue;
    quotes.push(words);
    lively ||= /[!?！？؟]$/.test(words);
  }
  const dashed = text.match(DASHED)?.length ?? 0;
  return quotes.length + dashed >= Math.max(3, Math.ceil(text.length / 3000)) && (lively || dashed > 2 || !reports(text, quotes));
}

/** Much of a story should not be picked out before it is read. When it can't be told, it is taken for one. */
export function isStory(genre: string, text: string): boolean {
  const some = text.slice(0, 30_000);
  return genre === "Fiction" || talks(some) || (some.match(/[”"’],?\s+(?:he|she|they|I|\p{Lu}\p{Ll}+)\s+(?:said|asked|replied)\b/gu)?.length ?? 0) > 5;
}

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
/** The kind of kept row about the card for a finished item. */
export const FINISHED = "finished-card";
/**
 * `at`: they answered or closed it, and it doesn't come again. Without it the card still waits, with what they had typed.
 * `back`: the item was marked as not finished meanwhile, so the card waits until it is finished again.
 */
export interface Finished { at?: number; said?: string; back?: boolean }
export const cardWaits = (row: Pick<Kept, "data"> | undefined): boolean => {
  const data = row?.data as Finished | undefined;
  return !data?.at && typeof data?.said === "string";
};
/** Is the card to be there by itself? However far up in the text they are now: only marking it as not finished takes it away. */
export const cardShows = (row: Pick<Kept, "data"> | undefined): boolean => cardWaits(row) && !(row!.data as Finished).back;
export const TAKEAWAY = "What I take from it";
