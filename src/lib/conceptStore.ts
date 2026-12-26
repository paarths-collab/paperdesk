// What the map of ideas reads and keeps. The words that stand out in each item are worked out on the device, a few
// items at a time, and kept (in pieces, so that a change to one item rewrites a small row). What the AI said is kept
// with its item, and what the person changed in a row of its own for each idea, so that both reach their other devices.
import Dexie from "dexie";
import { articleContext, savedReading } from "./aiContext";
import { buildGraph, resolve, said, wordsOfMark, wordsOfNote, type AiIdeas, type Graph, type IdeaEdit, type Input } from "./concepts";
import { db, type ReaderDB } from "./db";
import { keyTerms } from "./gist";
import { linksInDoc } from "./notesMarkdown";
import { askOnce, textKey } from "./once";
import { allHighlights, docPlaces, getDoc, getSettings, listNotes } from "./repo";
import { keep, keepAll, listKept } from "./study";
import type { Doc, Kept } from "./types";

/** The kind of every kept row of the map. */
const KIND = "concepts";
const BUCKETS = 32;
/** Terms kept for an item, and the most of its text they are picked from (a long book: its start, middle and end). */
const TERMS = 12, SAMPLE = 30_000;

export type MapItem = Pick<Doc, "id" | "title" | "kind" | "lang" | "tags" | "noAi" | "updatedAt" | "addedAt" | "openedAt" | "genre" | "done" | "progress">;
interface Entry { v: number; t: string[] }

let seen: { db: ReaderDB; rev: unknown; all: Promise<MapItem[]> } | null = null;
/** Every item, without its text: read again only when an item has changed, in this tab or another. */
async function mapItems(): Promise<MapItem[]> {
  const d = db(), rev = (await d.meta.get("docsRev"))?.value ?? 0;
  if (!seen || seen.db !== d || seen.rev !== rev) {
    const out: MapItem[] = [];
    const look = { db: d, rev, all: Promise.resolve(d.docs.each((x) => {
      if (!x.deleted) out.push({ id: x.id, title: x.title, kind: x.kind, lang: x.lang, tags: x.tags, noAi: x.noAi, updatedAt: x.updatedAt, addedAt: x.addedAt, openedAt: x.openedAt, genre: x.genre, done: x.done, progress: x.progress });
    })).then(() => out) };
    seen = look;
    look.all.catch(() => { if (seen === look) seen = null; });
  }
  return seen.all;
}

const bucketOf = (id: string) => `index:${[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % BUCKETS}`;
/** The kept rows of the whole library: the index, what the person changed and the links written in highlight notes. */
const libraryRows = () => listKept("", KIND);
function indexOf(rows: Kept[]): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const r of rows) if (r.key.startsWith("index:")) for (const [id, e] of Object.entries(r.data as Record<string, Entry>)) if (Array.isArray(e?.t)) out.set(id, e);
  return out;
}

/** The words that stand out in a text. */
export function termsOf(text: string, lang?: string): string[] {
  const third = SAMPLE / 3, mid = Math.floor(text.length / 2);
  const sample = text.length <= SAMPLE ? text : [text.slice(0, third), text.slice(mid, mid + third), text.slice(-third)].join("\n");
  return keyTerms(sample, TERMS, lang);
}

export interface Progress { done: number; of: number }
let running: Promise<void> | null = null;
const listeners = new Set<(p: Progress) => void>();
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Items that are new or changed since their words were last picked out get them now, in small steps. */
export function updateIndex(onProgress?: (p: Progress) => void): Promise<void> {
  if (onProgress) listeners.add(onProgress);
  running ??= index().finally(() => { running = null; listeners.clear(); });
  return running;
}
async function index() {
  const [items, rows] = [await mapItems(), await libraryRows()];
  const have = indexOf(rows), here = new Set(items.map((i) => i.id));
  const stale = items.filter((i) => have.get(i.id)?.v !== i.updatedAt);
  const gone: string[] = [];
  // Only what this device knows to be removed is dropped: an item it hasn't received yet keeps its entry.
  for (const id of have.keys()) if (!here.has(id) && (await db().docs.get(id))?.deleted) gone.push(id);
  const dirty = new Map<string, Map<string, Entry | null>>();
  const change = (id: string, e: Entry | null) => (dirty.get(bucketOf(id)) ?? dirty.set(bucketOf(id), new Map()).get(bucketOf(id))!).set(id, e);
  const save = async () => {
    const out = [];
    for (const [key, changes] of dirty) {
      const old = (await db().kept.get(`library:${KIND}:${key}`))?.data as Record<string, Entry> | undefined;
      const next = { ...old };
      for (const [id, e] of changes) if (e) next[id] = e; else delete next[id];
      out.push({ docId: "", kind: KIND, key, data: next });
    }
    await keepAll(out);
    dirty.clear();
  };
  gone.forEach((id) => change(id, null));
  let done = 0, since = Date.now();
  for (const item of stale) {
    const doc = await getDoc(item.id);
    if (doc) change(doc.id, { v: item.updatedAt, t: termsOf(doc.text, doc.lang) });
    done++;
    if (Date.now() - since > 40) {
      listeners.forEach((f) => f({ done, of: stale.length }));
      await pause();
      since = Date.now();
    }
    if (done % 500 === 0) await save();
  }
  await save();
  listeners.forEach((f) => f({ done: stale.length, of: stale.length }));
}

/** The kept rows of the map in one look: those of the whole library, and what the AI said, by item. */
async function keptRows(): Promise<{ rows: Kept[]; ai: Map<string, AiIdeas> }> {
  const rows: Kept[] = [], ai = new Map<string, AiIdeas>();
  await db().kept.each((k) => {
    if (k.kind !== KIND || k.deleted) return;
    if (!k.docId) return void rows.push(k);
    const data = k.data as AiIdeas;
    if (!k.key && Array.isArray(data?.concepts) && Array.isArray(data?.links)) ai.set(k.docId, { concepts: data.concepts, links: data.links, by: k.by });
  });
  return { rows, ai };
}
const editsOf = (rows: Kept[]) => new Map(rows.filter((r) => r.key.startsWith("edit:")).map((r) => [r.key.slice(5), r.data as IdeaEdit]));

export interface MapData {
  graph: Graph;
  items: Map<string, MapItem>;
  highlights: Awaited<ReturnType<typeof allHighlights>>;
  notes: Awaited<ReturnType<typeof listNotes>>;
  /** Items the AI has been asked about. */
  asked: Set<string>;
  /** Items whose words aren't picked out yet. */
  waiting: number;
}
/** The map as it can be drawn from what is kept now. */
export async function readMap(): Promise<MapData> {
  const items = await mapItems(), { rows, ai } = await keptRows(), highlights = await allHighlights(), notes = await listNotes();
  // Picking the words out of thousands of passages is done in small steps, so the screen stays awake.
  let since = Date.now();
  for (const text of [...highlights.map(wordsOfMark), ...notes.map(wordsOfNote)]) {
    said(text);
    if (Date.now() - since > 40) { await Dexie.waitFor(pause()); since = Date.now(); }
  }
  const have = indexOf(rows);
  const input: Input = {
    items, ai, highlights, edits: editsOf(rows),
    terms: new Map([...have].map(([id, e]) => [id, e.t])),
    notes: notes.map((n) => ({ id: n.id, title: n.title, text: n.text, tags: n.tags, links: linksInDoc(n.doc) })),
  };
  return {
    graph: buildGraph(input), items: new Map(items.map((i) => [i.id, i])), highlights, notes, asked: new Set(ai.keys()),
    waiting: items.filter((i) => have.get(i.id)?.v !== i.updatedAt).length,
  };
}

/** Renames, joins, separates, hides or shows an idea. Returns how it was, for Undo. */
export async function editIdea(key: string, patch: IdeaEdit): Promise<IdeaEdit> {
  const row = await db().kept.get(`library:${KIND}:edit:${key}`), was: IdeaEdit = row && !row.deleted ? (row.data as IdeaEdit) : {};
  await keep("", KIND, `edit:${key}`, { ...was, ...patch });
  return { name: "", into: "", hidden: false, ...was };
}

// ── Asking the AI ──
export const SELECTION_ONLY = "Your settings send only words you select, so ideas can’t be found. You can change that in Settings → AI and privacy.";

/** Items the AI could still be asked about: newest first, never one kept away from AI. */
export const askable = (items: Iterable<MapItem>, asked: ReadonlySet<string>): MapItem[] =>
  [...items].filter((i) => !i.noAi && !asked.has(i.id)).sort((a, b) => Math.max(b.openedAt, b.addedAt) - Math.max(a.openedAt, a.addedAt));

/** Asks for the ideas in one item, and keeps the answer with it. "skipped": there is nothing of it that may be sent. */
export async function findIdeas(docId: string, signal?: AbortSignal, fresh?: boolean): Promise<"found" | "skipped"> {
  const doc = await getDoc(docId);
  if (!doc || doc.noAi) return "skipped";
  const reading = savedReading(doc), share = (await getSettings()).ai.share;
  if (share === "passage") throw Object.assign(new Error(SELECTION_ONLY), { code: "off" });
  if (reading.upTo === 0 || !doc.text.trim()) return "skipped"; // a story not begun: nothing of it has been read
  await askOnce("concepts", { docId, key: "" }, { prompt: "List the ideas in this text.", context: articleContext(share, reading), signal }, fresh);
  return "found";
}

// ── Links written in highlight notes ──
// A highlight's note is plain words, so `[[Name]]` in it says nothing of which thing is meant. The thing picked is
// kept beside it, with the name it had then: after a rename the old words still lead to it.
export interface Target { kind: "item" | "note" | "idea"; id: string; name: string }
export async function rememberLink(t: Target): Promise<void> {
  await keep("", KIND, `link:${textKey(`${t.kind}:${t.id}:${t.name}`)}`, { kind: t.kind, id: t.id, name: t.name });
}

/** Everything that can be linked to, by the name it has now. */
export async function targets(): Promise<Target[]> {
  const places = (await docPlaces()).filter((d) => !d.deleted), notes = await listNotes(), { graph } = await readMap();
  return [
    ...places.map((d) => ({ kind: "item" as const, id: d.id, name: d.title || "Untitled" })),
    ...notes.filter((n) => !n.docId && n.title).map((n) => ({ kind: "note" as const, id: n.id, name: n.title })),
    ...[...graph.ideas.values()].map((c) => ({ kind: "idea" as const, id: c.key, name: c.name })),
  ];
}

export interface Links {
  /** What a `[[name]]` leads to, with the name it has now; undefined when nothing does. */
  find(name: string): Target | undefined;
}
const same = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
/** How the names written in highlight notes are read. */
export async function readLinks(): Promise<Links> {
  const rows = (await libraryRows()).filter((r) => r.key.startsWith("link:")).sort((a, b) => a.updatedAt - b.updatedAt);
  const picked = new Map(rows.map((r) => [same((r.data as Target).name), r.data as Target]));
  const places = (await docPlaces()).filter((d) => !d.deleted), notes = await listNotes(), edits = editsOf(await libraryRows());
  const titles = new Map<string, string>([...places.map((d) => [`item:${d.id}`, d.title] as const), ...notes.map((n) => [`note:${n.id}`, n.title] as const)]);
  const byName = new Map<string, Target>([
    ...places.map((d) => [same(d.title), { kind: "item" as const, id: d.id, name: d.title }] as const),
    ...notes.map((n) => [same(n.title), { kind: "note" as const, id: n.id, name: n.title }] as const),
  ]);
  return {
    find(name) {
      const t = picked.get(same(name)) ?? byName.get(same(name));
      if (!t) return undefined;
      if (t.kind === "idea") return { ...t, name: edits.get(t.id)?.name || t.name };
      const now = titles.get(`${t.kind}:${t.id}`);
      return now === undefined ? undefined : { ...t, name: now || t.name };
    },
  };
}
/** Whether a `[[name]]` leads to an item that `shut` names, or to the notepad of one. */
export async function linkedTo(shut: (docId: string) => boolean): Promise<(name: string) => boolean> {
  const links = await readLinks(), owners = new Map((await listNotes()).map((n) => [n.id, n.docId]));
  return (name) => {
    const t = links.find(name), id = t?.kind === "item" ? t.id : t?.kind === "note" ? owners.get(t.id) : "";
    return !!id && shut(id);
  };
}
export const WIKI = /\[\[([^[\]\n]{1,120})\]\]/g;

export interface Backlinks { notes: { id: string; title: string }[]; highlights: { id: string; docId: string; text: string }[] }
/** The notes and highlight notes that point to a thing. */
export async function linkedFrom(kind: Target["kind"], id: string): Promise<Backlinks> {
  const notes = await listNotes(), highlights = await allHighlights(), links = await readLinks();
  const edits = editsOf(await libraryRows());
  const is = (l: { kind: string; id: string }) => l.kind === kind && (kind === "idea" ? resolve(l.id, edits) === id : l.id === id);
  return {
    notes: notes.filter((n) => !(kind === "note" && n.id === id) && linksInDoc(n.doc).some(is)).map((n) => ({ id: n.id, title: n.title || "Untitled note" })),
    highlights: highlights.filter((h) => [...h.note.matchAll(WIKI)].some((m) => { const t = links.find(m[1]); return !!t && is(t); })).map((h) => ({ id: h.id, docId: h.docId, text: h.text })),
  };
}
