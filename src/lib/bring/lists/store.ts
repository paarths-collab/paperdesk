// Saving a reading list: links as light items (mark.ts), saved pages as whole ones, books as a list of what was read.
// Only new things are added; nothing that is here already is touched. The last import can be taken back as one step.
import { putDoc } from "../../content";
import { db } from "../../db";
import { setHeart } from "../../hearts";
import { sourceKeyForUrl } from "../../extract/url";
import { bumpDocsRev, createFolder, listFolders, listNotes, newArticleNote, normalizeDoc, putHighlights, queue, saveNote, stamp, write } from "../../repo";
import { keepAll, listKept, removeKept } from "../../study";
import { fold } from "../../search";
import type { Doc } from "../../types";
import { LATER, isLater } from "./mark";
import { highlightsFor } from "./place";
import { LIST_NAMES, type ListItem, type ListRead, type ReadBook } from "./types";

export const BOOK_KIND = "readbook", WAITING = "waiting", PAPER = "paper";
const UNDO = "listsUndo", AT_ONCE = 200;

export function keyOfItem(item: Pick<ListItem, "url" | "title" | "paper" | "author">): string {
  if (item.url) { try { return sourceKeyForUrl(item.url); } catch { /* by its name, then */ } }
  if (item.paper?.doi) return `paper:${item.paper.doi}`;
  // Many papers share a title ("Introduction"): who wrote it and when tell them apart.
  const who = item.author || item.paper?.year ? `|${fold(item.author)}|${item.paper?.year ?? ""}` : "";
  return `paper:${fold(item.title)}${who}`;
}
export const bookKey = (b: Pick<ReadBook, "title" | "author">) => fold(`${b.title}|${b.author}`).slice(0, 300);

export interface Plan {
  read: ListRead;
  /** One of each link that isn't here yet. */
  fresh: { key: string; item: ListItem }[];
  books: ReadBook[];
  here: number;
  trashed: number;
  twice: number;
  /** The old folders among the new links, and how many each holds ("" = in none). */
  folders: Map<string, number>;
  tags: number;
  marks: number;
}

export const folderName = (item: ListItem) => item.folder.join(" / ");

export async function planList(read: ListRead): Promise<Plan> {
  const byKey = new Map<string, ListItem>();
  let twice = 0;
  for (const item of read.items) {
    const key = keyOfItem(item), has = byKey.get(key);
    if (!has) { byKey.set(key, { ...item, tags: [...item.tags], marks: [...item.marks] }); continue; }
    twice++;
    has.tags = [...new Set([...has.tags, ...item.tags])];
    has.marks.push(...item.marks.filter((m) => !has.marks.some((o) => o.text === m.text)));
    has.read ||= item.read;
    has.favourite ||= item.favourite;
    if (item.note && !has.note.includes(item.note)) has.note = has.note ? `${has.note}\n${item.note}` : item.note;
    has.html ??= item.html;
  }
  // One pass over the library: asking for thousands of keys one by one is far slower.
  const rows: Pick<Doc, "sourceKey" | "deleted" | "extractor">[] = [];
  await db().docs.each(({ sourceKey, deleted, extractor }) => { if (byKey.has(sourceKey)) rows.push({ sourceKey, deleted, extractor }); });
  const live = new Set(rows.filter((d) => !d.deleted).map((d) => d.sourceKey));
  // Saving the same key again would bring a removed item back over its text: it stays in Trash. An item that never
  // had its text loses nothing by coming again.
  const trashed = new Set(rows.filter((d) => d.deleted && !live.has(d.sourceKey) && !isLater(d)).map((d) => d.sourceKey));
  const fresh = [...byKey].flatMap(([key, item]) => (live.has(key) || trashed.has(key) ? [] : [{ key, item }]));
  const had = new Set((await listKept("", BOOK_KIND)).map((k) => k.key));
  const books = [...new Map(read.books.map((b) => [bookKey(b), b])).values()].filter((b) => !had.has(bookKey(b)));
  const folders = new Map<string, number>(), tags = new Set<string>();
  for (const { item } of fresh) {
    folders.set(folderName(item), (folders.get(folderName(item)) ?? 0) + 1);
    item.tags.forEach((t) => tags.add(t.toLowerCase()));
  }
  return { read, fresh, books, here: byKey.size - fresh.length - trashed.size + (new Set(read.books.map(bookKey)).size - books.length), trashed: trashed.size, twice, folders, tags: tags.size, marks: fresh.reduce((n, f) => n + f.item.marks.length, 0) };
}

export interface Choice {
  /** "one" = a folder named after the service; "keep" = the folders they were in. */
  mode: "one" | "keep";
  /** The old folders wanted (by folderName). */
  wanted: Set<string>;
}

interface Undo { /** When each item was last written by the import: a later time means the person changed it. */ stamps?: Record<string, number>; docs: string[]; books: string[]; folders: string[]; hearts: string[]; highlights: string[]; notes: string[]; when: number; name: string }

/** The folder of this path, made where it isn't there yet. A name that can't be used leaves the item one level up. */
async function folderAt(path: string[], made: string[], cache: Map<string, string>): Promise<string> {
  let parent = "";
  for (const raw of path) {
    const name = raw.trim().slice(0, 80), key = `${parent}/${name.toLowerCase()}`;
    let id = cache.get(key) ?? (await listFolders()).find((f) => f.parentId === parent && f.name.toLowerCase() === name.toLowerCase())?.id;
    if (!id) {
      try { id = (await createFolder(name, parent)).id; made.push(id); } catch { return parent; }
    }
    cache.set(key, id);
    parent = id;
  }
  return parent;
}

/** A light item, or a whole one where the file holds the page itself. */
async function docFor(item: ListItem, key: string, folderId: string, extra: string[]): Promise<Doc> {
  const whole = item.html ? await (await import("../../extract")).extractArticle(item.html, item.url).catch(() => null) : null;
  const tags = [...new Set([...item.tags, ...extra])];
  const title = item.title || whole?.title || item.url.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 200);
  let host = "";
  try { host = new URL(item.url).hostname.replace(/^www\./, ""); } catch { /* a paper with no address */ }
  return normalizeDoc({
    ...(whole?.text ? whole : { extractor: LATER, siteName: item.paper?.journal || host, summary: item.paper?.abstract.slice(0, 300) ?? "" }),
    id: crypto.randomUUID(), kind: "article", title, author: item.author || whole?.author || "", url: item.url, sourceKey: key, folderId,
    published: item.paper?.year || whole?.published || "", tags, userSet: { ...(tags.length ? { tags: true } : {}), ...(item.title ? { title: true } : {}), ...(item.author ? { author: true } : {}) },
    addedAt: item.added || Date.now(), openedAt: 0, progress: 0, done: item.read, updatedAt: stamp(), deleted: false,
  });
}

export interface Added { links: number; pages: number; books: number; highlights: number; waiting: number }

export async function saveList(plan: Plan, choice: Choice, onProgress?: (done: number, of: number) => void, signal?: AbortSignal, join = false): Promise<Added> {
  const source = plan.read.source, name = LIST_NAMES[source];
  // Several lists saved in one press are one import, and are taken back together.
  const before = join ? await lastUndo() : undefined;
  const undo: Undo = before ? { ...before, when: Date.now(), name: `${before.name} and ${name}` } : { docs: [], books: [], folders: [], hearts: [], highlights: [], notes: [], when: Date.now(), name };
  const out: Added = { links: 0, pages: 0, books: 0, highlights: 0, waiting: 0 }, cache = new Map<string, string>();
  const chosen = plan.fresh.filter((f) => choice.wanted.has(folderName(f.item)));
  // Written down as it goes, so that a stopped import can still be taken back.
  const remember = () => write((d) => d.meta.put({ key: UNDO, value: undo }));
  for (let from = 0; from < chosen.length; from += AT_ONCE) {
    if (signal?.aborted) break;
    onProgress?.(from, chosen.length);
    const some: { doc: Doc; item: ListItem }[] = [];
    for (const { key, item } of chosen.slice(from, from + AT_ONCE)) {
      const folderId = await folderAt(choice.mode === "one" ? [name] : item.folder, undo.folders, cache);
      some.push({ doc: await docFor(item, key, folderId, choice.mode === "one" ? item.folder.slice(-1) : []), item });
    }
    await write((d) => d.transaction("rw", [d.docs, d.contents, d.outbox, d.meta], async () => {
      for (const { doc } of some) { await putDoc(d, doc); await queue(d, "docs", doc.id); (undo.stamps ??= {})[doc.id] = doc.updatedAt; }
      await bumpDocsRev(d);
    }));
    const kept: { docId: string; kind: string; key: string; data: unknown }[] = [], highlights = [];
    for (const { doc, item } of some) {
      undo.docs.push(doc.id);
      if (isLater(doc)) out.links++; else out.pages++;
      if (item.paper) kept.push({ docId: doc.id, kind: PAPER, key: "", data: item.paper });
      if (item.favourite) { kept.push({ docId: "", kind: "heart", key: `doc:${doc.id}`, data: true }); undo.hearts.push(`doc:${doc.id}`); }
      if (item.marks.length) {
        const placed = isLater(doc) ? { found: [], left: item.marks } : highlightsFor(doc, item.marks);
        highlights.push(...placed.found);
        if (placed.left.length) { kept.push({ docId: doc.id, kind: WAITING, key: "", data: placed.left }); out.waiting += placed.left.length; }
      }
      if (item.note) {
        const note = newArticleNote(doc.id);
        const saved = await saveNote({ ...note, title: doc.title, text: item.note, doc: { type: "doc", content: item.note.split(/\n+/).filter(Boolean).map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) } });
        if (saved) undo.notes.push(saved.id);
      }
    }
    await keepAll(kept);
    if (highlights.length) await putHighlights(highlights);
    undo.highlights.push(...highlights.map((h) => h.id));
    out.highlights += highlights.length;
    await remember();
  }
  const books = signal?.aborted ? [] : plan.books;
  if (books.length) {
    await keepAll(books.map((b) => ({ docId: "", kind: BOOK_KIND, key: bookKey(b), data: b })));
    undo.books.push(...books.map(bookKey));
    out.books = books.length;
  }
  if (undo.docs.length || undo.books.length) await remember();
  return out;
}

const lastUndo = async (): Promise<Undo | undefined> => (await db().meta.get(UNDO))?.value as Undo | undefined;

/** What "Undo this import" would take away, or null. */
export async function lastListImport(): Promise<{ name: string; items: number; books: number; when: number } | null> {
  const u = await lastUndo();
  return u && (u.docs.length || u.books.length) ? { name: u.name, items: u.docs.length, books: u.books.length, when: u.when } : null;
}

/** Takes the last import back. What has been opened, highlighted or written about since stays. */
export async function undoListImport(): Promise<{ removed: number; stayed: number }> {
  const u = await lastUndo();
  if (!u) return { removed: 0, stayed: 0 };
  const ours = new Set([...u.highlights, ...u.notes]);
  const used = new Set([
    ...(await db().highlights.where("docId").anyOf(u.docs).toArray()).filter((h) => !h.deleted && !ours.has(h.id) && h.updatedAt > u.when + 1000).map((h) => h.docId),
    ...(await listNotes()).filter((n) => n.docId && !ours.has(n.id)).map((n) => n.docId),
  ]);
  for (const table of ["cards", "tasks", "bookmarks"] as const) for (const row of await db()[table].where("docId").anyOf(u.docs).toArray()) if (!row.deleted) used.add(row.docId);
  let removed = 0, stayed = 0;
  await write((d) => d.transaction("rw", [d.docs, d.outbox, d.meta], async () => {
    for (const old of await d.docs.bulkGet(u.docs)) {
      if (!old || old.deleted) continue;
      const changed = u.stamps?.[old.id] !== undefined && u.stamps[old.id] !== old.updatedAt;
      if (old.openedAt || old.progress || changed || used.has(old.id)) { stayed++; continue; }
      await d.docs.put({ ...old, deleted: true, updatedAt: stamp(old.updatedAt) });
      await queue(d, "docs", old.id);
      removed++;
    }
    await bumpDocsRev(d);
  }));
  for (const key of u.books) await removeKept(`library:${BOOK_KIND}:${key}`);
  for (const key of u.hearts) await setHeart(key, false);
  // A folder made for the import goes only if nothing is left in it.
  const { removeFolder } = await import("../../repo");
  const inUse = new Set((await db().docs.toArray()).filter((x) => !x.deleted).map((x) => x.folderId));
  for (const id of [...u.folders].reverse()) {
    if (!inUse.has(id) && !(await listFolders()).some((f) => f.parentId === id)) await removeFolder(id);
  }
  await write((d) => d.meta.delete(UNDO));
  return { removed, stayed };
}
