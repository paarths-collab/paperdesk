// Asking everything one has read. The passages that fit a question are found here on the device, in highlights, notes
// and the items' own words; only those few are ever sent to the AI, and without AI they are the answer.
import { askAi, type AiResult } from "./ai";
import { savedReading } from "./aiContext";
import { numbered, type Source } from "./cited";
import { db } from "./db";
import { readPage, sectionAt } from "./find/page";
import { bare, full, keyTerms } from "./gist";
import { passageWords } from "./highlightWords";
import { docToText, type PMNode } from "./notesMarkdown";
import { allHighlights, listNotes, normalizeDoc } from "./repo";
import { look, question, rank, spread, type Looked, type Passage, type Question } from "./retrieve";
import { fold } from "./search";
import { words } from "./sentences";
import { stem } from "./stem";
import type { AiModel, Doc, Note } from "./types";

export type FoundKind = "text" | "highlight" | "note";
/** A passage that fits: where it is from and what it says. */
export interface Found {
  kind: FoundKind;
  /** "" for a note that belongs to no item. */
  docId: string;
  /** The highlight's or note's id ("" for the item's own words). */
  id: string;
  /** The title of the item, or of a note on its own. */
  item: string;
  section: string;
  text: string;
  /** Where it starts in the item's text. */
  start: number;
  /** A note's passage that takes in quotes from items: those quote cards, and the words around them. A saved answer
   * keeps them apart, so that each quote still says whose it is and can be kept from the AI with its item. */
  quoted?: PMNode["attrs"][];
  own?: string;
}

export interface Finding {
  passages: Found[];
  /** False when nothing is really about the question: the passages are only the nearest things. */
  strong: boolean;
  /** Items looked through. */
  items: number;
  /** Items left out because they are kept away from AI. */
  away: number;
  /** An unfinished book or story was looked at only as far as it has been read. */
  held: boolean;
}

export interface FindOptions {
  /** The passages will be sent: leave out what is kept away. */
  forAi: boolean;
  /** Only highlights and notes, never an item's own words (Settings → Privacy: only what I select). */
  marksOnly?: boolean;
  away?(docId: string): boolean;
  /** A note as it may be sent (without quotes from items that are kept away). */
  clean?(note: Note): { title: string; text: string; doc?: unknown };
  /** A highlight's note as it may be sent (without the names of items that are kept away). */
  fit?(note: string): string;
  signal?: AbortSignal;
  onProgress?(done: number, of: number): void;
}

/** At most this many passages go along, from this many items, and no more than this many from one. */
const MOST = 12, MOST_ITEMS = 8, PER_ITEM = 3;
/** A highlight or a note is the person's own choice: it counts for more. */
const MINE = 2;

/** What `rank` hands back with a passage. `at`: where a highlight is in its item. `text`: the words of a highlight or a note. */
interface From { kind: FoundKind; docId: string; id: string; item: string; section: string; at?: number; text?: string; quotes?: Quoted[] }

/** A quote card of a note, and where its lines stand in the note's text. */
interface Quoted { from: number; to: number; attrs: PMNode["attrs"] }
function quotedIn(doc: unknown, text: string): Quoted[] {
  const out: Quoted[] = [];
  let after = 0;
  const walk = (n: PMNode) => {
    if (n?.type !== "quoteCard") return n?.content?.forEach(walk);
    const lines = docToText({ type: "doc", content: [n] }), from = lines && n.attrs?.docId ? text.indexOf(lines, after) : -1;
    if (from >= 0) out.push({ from, to: (after = from + lines.length), attrs: n.attrs });
  };
  walk(doc as PMNode);
  return out;
}
/** A stretch of a note's text, with what of it is quoted from items. */
function fromNote(of: From, start: number, end: number): Found {
  const text = of.text!.slice(start, end), quotes = (of.quotes ?? []).filter((q) => q.from < end && q.to > start);
  if (!quotes.length) return found(of, text, -1);
  let own = "", at = start;
  for (const q of quotes) { own += of.text!.slice(at, Math.max(at, q.from)); at = q.to; }
  return { ...found(of, text, -1), quoted: quotes.map((q) => q.attrs), own: (own + of.text!.slice(at, Math.max(at, end))).trim() };
}

const itemKey = (f: Pick<From, "docId" | "id">) => f.docId || `note:${f.id}`;

/** The items in the library, without their words. */
async function items(): Promise<Doc[]> {
  const out: Doc[] = [];
  await db().docs.each((row) => { if (!row.deleted) out.push(normalizeDoc({ ...row, html: "", text: "" })); });
  return out;
}
async function wordsOf(doc: Doc): Promise<{ text: string; html: string }> {
  const row = doc.apart ? await db().contents.get(doc.id) : await db().docs.get(doc.id);
  return { text: row?.text ?? "", html: row?.html ?? "" };
}

/** Everything that may be looked through, as `rank` wants it. */
async function lookThrough(q: Question, opts: FindOptions, only?: string[]) {
  const { forAi, signal } = opts, shut = (id: string) => forAi && !!id && !!opts.away?.(id);
  const all = (await items()).filter((d) => !only || only.includes(d.id));
  const open = all.filter((d) => !shut(d.id)), byId = new Map(open.map((d) => [d.id, d]));
  const looked: Looked<From>[] = [];
  let held = false, done = 0;
  for (const h of await allHighlights()) {
    const d = byId.get(h.docId);
    if (!d || h.deleted) continue;
    const said = passageWords(h), mine = h.note?.trim() ?? "", note = opts.fit ? opts.fit(mine) : mine, text = note ? `${said}\nMy note: ${note}` : said;
    const of: From = { kind: "highlight", docId: d.id, id: h.id, item: d.title, section: h.section ?? "", at: h.start, text };
    looked.push(await look(text, q, of, { weight: MINE, signal }));
  }
  for (const n of await listNotes()) {
    const d = byId.get(n.docId);
    if (only ? !d : n.docId && !d) continue; // of an item that is in Trash, or kept away
    const clean: { title: string; text: string; doc?: unknown } = forAi && opts.clean ? opts.clean(n) : n, { text } = clean;
    if (!text.trim()) continue;
    looked.push(await look(text, q, { kind: "note", docId: n.docId, id: n.id, item: d?.title || clean.title, section: "", text, quotes: quotedIn(clean.doc, text) }, { weight: MINE, signal }));
  }
  if (!opts.marksOnly) for (const d of open) {
    signal?.throwIfAborted();
    const { text } = await wordsOf(d);
    const { upTo } = savedReading({ ...d, html: "", text });
    if (upTo !== undefined && upTo < text.length) held = true;
    looked.push(await look(text, q, { kind: "text", docId: d.id, id: "", item: d.title, section: "" }, { upTo, titles: [{ at: 0, text: d.title }], signal }));
    opts.onProgress?.(++done, open.length);
  }
  return { looked, held, items: open.length, away: all.length - open.length };
}

/** Is this passage really about the question, or does it only share a word with it? */
function about(p: Passage<From>, q: Question): boolean {
  const own = q.words.filter((w) => w.weight === 1), has = new Set(p.has);
  return own.filter((w) => has.has(w.said)).length >= Math.ceil(own.length / 2) || q.words.some((w) => w.weight < 1 && has.has(w.said));
}

/** The best passages spread over items: each further one of the same item counts for less. */
function spreadOut(list: Passage<From>[]): Passage<From>[] {
  const out: Passage<From>[] = [], used = new Map<string, number>(), pool = list.slice();
  while (out.length < MOST && pool.length) {
    let best = -1, top = 0;
    pool.forEach((p, i) => {
      const n = used.get(itemKey(p.of)) ?? 0;
      if (n >= PER_ITEM || (!n && used.size >= MOST_ITEMS)) return;
      const score = p.score * 0.7 ** n;
      if (score > top) { top = score; best = i; }
    });
    if (best < 0) break;
    const [p] = pool.splice(best, 1);
    // The item's own words around a highlight already chosen would say the same twice.
    if (p.of.kind === "text" && out.some((o) => o.of.kind === "highlight" && o.of.docId === p.of.docId && o.of.at! >= p.start && o.of.at! < p.end && p.has.every((w) => o.has.includes(w)))) continue;
    used.set(itemKey(p.of), (used.get(itemKey(p.of)) ?? 0) + 1);
    out.push(p);
  }
  return out;
}
/** The words and section of each chosen passage, read again only for the items that have one. */
async function filled(chosen: Passage<From>[]): Promise<Found[]> {
  const pages = new Map<string, Promise<{ text: string; page: ReturnType<typeof readPage> } | null>>();
  const pageOf = (id: string) => {
    let p = pages.get(id);
    if (!p) pages.set(id, (p = db().docs.get(id).then(async (row) => {
      if (!row) return null;
      const { text, html } = await wordsOf(normalizeDoc(row));
      return { text, page: readPage(html, text) };
    })));
    return p;
  };
  return Promise.all(chosen.map(async ({ of, start, end }) => {
    if (of.kind === "highlight") return found(of, of.text!, of.at!);
    if (of.kind === "note") return fromNote(of, start, end);
    const read = await pageOf(of.docId), text = read?.text ?? "";
    const section = (read && sectionAt(read.page, start)?.title) || "";
    // A passage that opens with its own heading would say it twice: it is named above the passage already.
    let from = start;
    if (section && text.startsWith(`${section}\n`, from)) for (from += section.length; /\s/.test(text[from] ?? "");) from++;
    return found({ ...of, section }, text.slice(from, end), from);
  }));
}
const found = ({ kind, docId, id, item, section }: From, text: string, start: number): Found => ({ kind, docId, id, item, section, text, start });

/** The passages of the whole library that fit a question. */
export async function findPassages(q: Question, opts: FindOptions): Promise<Finding> {
  const { looked, held, items: count, away } = await lookThrough(q, opts);
  const list = rank(looked, q, { max: 400 }), top = list[0]?.score ?? 0;
  const strong = list.filter((p) => about(p, q));
  const chosen = spreadOut((strong.length ? strong : list).filter((p) => p.score >= top * 0.15));
  opts.signal?.throwIfAborted();
  return { passages: await filled(chosen), strong: !!strong.length, items: count, away, held };
}

// ── Comparing two items ──

/** The words an item is about, each as it is compared and as it is said. */
function terms(text: string, lang?: string): Map<string, string> {
  return new Map(keyTerms(text.slice(0, 80_000), 20, lang).map((t) => [stem(fold(t)), t]));
}
/** Which words both texts use a lot, for two texts that have few of the listed terms in common. */
function sharedTerms(a: string, b: string, langA?: string, langB?: string): string[] {
  const ta = terms(a, langA), tb = terms(b, langB);
  const inText = (text: string, lang?: string) => new Set(words(text.slice(0, 80_000), lang).map(([x, y]) => bare(text.slice(x, y))).filter(full).map((w) => stem(fold(w))));
  const sa = inText(a, langA), sb = inText(b, langB);
  return [...new Set([...[...ta].filter(([k]) => sb.has(k)), ...[...tb].filter(([k]) => sa.has(k))].map(([, said]) => said.toLowerCase()))].slice(0, 8);
}

export interface Comparing extends Finding {
  /** Words both of them use. */
  shared: string[];
  /** Items of the two that are kept away, or have nothing that may be sent. */
  missing: string[];
}

/** A few passages from each of two items, about what they have in common. */
export async function comparePassages(ids: [string, string], opts: FindOptions): Promise<Comparing> {
  const both = (await items()).filter((d) => ids.includes(d.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const read = await Promise.all(both.map(async (d) => ({ d, ...(await wordsOf(d)) })));
  const open = read.filter(({ d }) => !(opts.forAi && opts.away?.(d.id)));
  const shared = open.length === 2 ? sharedTerms(open[0].text, open[1].text, open[0].d.lang, open[1].d.lang) : [];
  const q = question(shared.join(" "));
  const { looked, held, away } = await lookThrough(q, opts, ids);
  const list = rank(looked, q, { max: 400 }), passages: Found[] = [];
  for (const { d, text, html } of open) {
    const chosen = spreadOut(list.filter((p) => p.of.docId === d.id)).slice(0, 3);
    // Highlights say what mattered to the person, also when they share no word with the other item.
    const marks = looked.filter((l) => l.of.docId === d.id && l.of.kind !== "text" && !chosen.some((p) => p.of.id === l.of.id)).slice(0, 2);
    const mine = [...(await filled(chosen)), ...marks.map((l) => (l.of.kind === "note" ? fromNote(l.of, 0, 1500) : found(l.of, l.of.text!.slice(0, 1500), l.of.at ?? -1)))];
    if (!opts.marksOnly && chosen.filter((p) => p.of.kind === "text").length < 2) {
      const { upTo } = savedReading({ ...d, html: "", text }), page = readPage(html, text);
      for (const [a, b] of spread(text, { upTo, budget: 3300, starts: page.starts })) {
        if (!mine.some((f) => f.kind === "text" && f.start === a)) mine.push({ kind: "text", docId: d.id, id: "", item: d.title, section: sectionAt(page, a)?.title ?? "", text: text.slice(a, b), start: a });
      }
    }
    passages.push(...mine.slice(0, 6));
  }
  const missing = both.filter((d) => !passages.some((p) => p.docId === d.id)).map((d) => d.title);
  return { passages, shared, missing, strong: !!passages.length, items: both.length, away, held };
}

// ── Asking ──

/** How a passage is named above itself, for the person and for the AI. */
export const nameOf = (p: Found): string =>
  `${p.item || "Untitled"}${p.section ? `, ${p.section}` : ""}${p.kind === "highlight" ? " (your highlight)" : p.kind === "note" ? " (your note)" : ""}`;
export const sourcesOf = (passages: Found[]): Source[] => passages.map((p) => ({ text: p.text, title: nameOf(p) }));

export const COMPARE = "Compare the two items these passages are from. Where do they agree, and where do they differ?";

/** The answer, from the passages only. */
export function askLibrary(prompt: string, passages: Found[], opts: { model?: AiModel; signal?: AbortSignal }, onText?: (soFar: string) => void): Promise<AiResult> {
  return askAi({ task: "library", prompt, context: [{ label: "Passages from my library", title: "", text: numbered(sourcesOf(passages)) }], ...opts }, onText);
}

/** Other words for what a question is about ("delay, putting off"). Only the question is sent; none when it fails. */
export async function otherWords(prompt: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const out = await askAi({ task: "library", prompt: `Other words to look for: ${prompt}`, model: "quick", signal });
    return out.text.split(/[,;\n]+/).map((w) => w.replace(/^[\s\-•*\d.]+|[\s."“”]+$/g, "")).filter((w) => w && w.length <= 30 && w.split(" ").length <= 3).slice(0, 6);
  } catch (e) {
    if (signal?.aborted) throw e;
    return [];
  }
}

/** Is what was typed in the search field a question rather than words to find? */
export function isQuestion(text: string): boolean {
  const t = text.trim();
  if (t.split(/\s+/).length < 3) return false;
  return /[?？؟]$/.test(t) || /^(what|why|how|where|who|when|which|does|do|is|are|can|did|have|has|should|क्या|क्यों|कैसे|कहाँ|कहां|कौन|कब|मैंने)\s/i.test(t);
}
