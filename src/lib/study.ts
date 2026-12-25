// Everything for learning and habits: flashcards, actions, reading sessions, bookmarks, followed sources,
// reading presets, results worth keeping, and the original files. Local-first like repo.ts: each write is
// stamped and queued for sync, and deletes are soft.
import { db, type ReaderDB, type StudyTable } from "./db";
import { listDocs, queue, stamp, write } from "./repo";
import { firstReview, isDue, nextReview } from "./recall";
import { normalizeStudy, type StudyRows } from "./studyRows";
import type { Bookmark, Card, Feed, Grade, Kept, LocalFile, Preset, Session, Task } from "./types";

type Base = { id: string; updatedAt: number; deleted: boolean };
const table = <T extends StudyTable>(d: ReaderDB, name: T) =>
  d[name] as unknown as { get(id: string): Promise<StudyRows[T] | undefined>; put(row: StudyRows[T]): Promise<unknown>; toArray(): Promise<StudyRows[T][]>; where(k: string): { equals(v: string): { toArray(): Promise<StudyRows[T][]> } } };

/** Rows that belong to items in Trash are hidden with them, and come back when the item does. */
async function goneDocs(d: ReaderDB): Promise<Set<string>> {
  const gone = new Set<string>();
  await d.docs.filter((x) => x.deleted).each((x) => { gone.add(x.id); });
  return gone;
}
async function live<T extends StudyTable>(name: T, docId?: string): Promise<StudyRows[T][]> {
  const d = db();
  const rows = docId === undefined ? await table(d, name).toArray() : await table(d, name).where("docId").equals(docId).toArray();
  const kept = rows.filter((r) => !(r as Base).deleted);
  if (docId !== undefined || !kept.some((r) => (r as { docId?: string }).docId)) return kept;
  const gone = await goneDocs(d);
  return gone.size ? kept.filter((r) => !gone.has((r as { docId?: string }).docId ?? "")) : kept;
}
/** All live cards or actions, in no order, for a screen that shows the library as well: the same rows as `live` gives, without
 *  reading every item once more to find those in Trash (a quarter of a second with 2,000). It starts from the list of live
 *  items, which is at hand then, and looks up only what isn't on it. An item this device doesn't have, because it was too
 *  large to sync, isn't in Trash: its cards stay. */
export async function rowsBesideLibrary<T extends "cards" | "tasks">(name: T): Promise<StudyRows[T][]> {
  const d = db();
  const [rows, docs] = await Promise.all([table(d, name).toArray(), listDocs()]);
  const kept = rows.filter((r) => !(r as Base).deleted), itemOf = (r: StudyRows[T]) => (r as { docId: string }).docId;
  const live = new Set(docs.map((x) => x.id)), others = [...new Set(kept.map(itemOf))].filter((id) => id && !live.has(id));
  if (!others.length) return kept;
  const gone = new Set((await d.docs.bulkGet(others)).filter((x) => x?.deleted).map((x) => x!.id));
  return kept.filter((r) => !gone.has(itemOf(r)));
}

/** Adds or changes rows by id: each is laid over what is stored, so a patch with an id is enough. */
function save<T extends StudyTable>(name: T, patches: (Partial<StudyRows[T]> & { id: string })[]): Promise<StudyRows[T][]> {
  return write((d) =>
    d.transaction("rw", d[name], d.outbox, async () => {
      const out: StudyRows[T][] = [];
      for (const patch of patches) {
        const old = await table(d, name).get(patch.id) as (StudyRows[T] & Base & { created?: number }) | undefined;
        const row = normalizeStudy(name, { ...old, deleted: false, ...patch, created: (patch as { created?: number }).created || old?.created || Date.now(), updatedAt: stamp(old?.updatedAt) });
        await table(d, name).put(row);
        await queue(d, name, patch.id);
        out.push(row);
      }
      return out;
    }),
  );
}
const remove = (name: StudyTable) => async (id: string): Promise<void> => {
  if (await db()[name].get(id)) await save(name, [{ id, deleted: true } as { id: string }]);
};
/** A new row: an id is made unless one is given. */
const withId = <R extends { id?: string }>(r: R): R & { id: string } => ({ ...r, id: r.id || crypto.randomUUID() });

// ── Flashcards ──
/** Live cards, soonest due first. */
export const listCards = async (docId?: string): Promise<Card[]> => (await live("cards", docId)).sort((a, b) => a.due - b.due || a.created - b.created);
export const cardsFor = async (highlightId: string): Promise<Card[]> => (await db().cards.where("highlightId").equals(highlightId).toArray()).filter((c) => !c.deleted);
/** Cards to ask now, soonest due first. */
export const dueCards = async (now = Date.now(), docId?: string): Promise<Card[]> => (await listCards(docId)).filter((c) => isDue(c, now));

export type NewCard = Pick<Card, "front" | "back"> & Partial<Card>;
/** Adds cards; they are asked for the first time tomorrow unless they come with a time of their own. */
export const addCards = (cards: NewCard[], now = Date.now()): Promise<Card[]> => save("cards", cards.map((c) => withId({ ...firstReview(now), ...c })));
export const addCard = async (card: NewCard): Promise<Card> => (await addCards([card]))[0];
export const updateCard = async (id: string, patch: Partial<Card>): Promise<Card> => (await save("cards", [{ ...patch, id }]))[0];
export const removeCard = remove("cards");
/** Saves an answer and works out when to ask again. Returns the card before and after, so it can be undone. */
export async function gradeCard(id: string, grade: Grade, now = Date.now(), plan: "fixed" | "adaptive" = "fixed"): Promise<{ before: Card; after: Card } | undefined> {
  const before = await db().cards.get(id);
  if (!before || before.deleted) return undefined;
  return { before, after: (await save("cards", [nextReview(before, grade, now, plan)]))[0] };
}
/** Puts a card back as it was before an answer. */
export const undoGrade = (before: Card) => save("cards", [before]);

// ── Actions and habits ──
/** Live actions: open ones first (by date, then newest), then what is done. */
export const listTasks = async (docId?: string): Promise<Task[]> =>
  (await live("tasks", docId)).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || Infinity) - (b.due || Infinity) || b.created - a.created);
export const addTask = async (t: Pick<Task, "text"> & Partial<Task>): Promise<Task> => (await save("tasks", [withId(t)]))[0];
export const updateTask = async (id: string, patch: Partial<Task>): Promise<Task> => (await save("tasks", [{ ...patch, id }]))[0];
export const removeTask = remove("tasks");

// ── Reading sessions ──
/** Live sessions since a moment, oldest first. */
export const listSessions = async (since = 0): Promise<Session[]> => (await db().sessions.where("start").aboveOrEqual(since).sortBy("start")).filter((s) => !s.deleted);
export const saveSession = async (s: Partial<Session> & { id: string }): Promise<Session> => (await save("sessions", [s]))[0];
export const removeSession = remove("sessions");

// ── Bookmarks ──
export const listBookmarks = async (docId?: string): Promise<Bookmark[]> => (await live("bookmarks", docId)).sort((a, b) => a.offset - b.offset);
export const addBookmark = async (b: Pick<Bookmark, "docId" | "offset" | "snippet"> & Partial<Bookmark>): Promise<Bookmark> => (await save("bookmarks", [withId(b)]))[0];
export const updateBookmark = async (id: string, patch: Partial<Bookmark>): Promise<Bookmark> => (await save("bookmarks", [{ ...patch, id }]))[0];
export const removeBookmark = remove("bookmarks");

// ── Followed sources ──
export const listFeeds = async (): Promise<Feed[]> => (await live("feeds")).sort((a, b) => a.title.localeCompare(b.title));
/** Follows a source; the same address is never followed twice. */
export async function addFeed(f: Pick<Feed, "url" | "kind"> & Partial<Feed>): Promise<Feed> {
  const same = (await db().feeds.where("url").equals(f.url).toArray())[0];
  return (await save("feeds", [withId({ ...f, id: f.id ?? same?.id })]))[0];
}
export const removeFeed = remove("feeds");

// ── Reading presets (the person's own; the built-in ones are in presets.ts) ──
export const listPresets = async (): Promise<Preset[]> => (await live("presets")).sort((a, b) => a.created - b.created);
export const savePreset = async (p: Pick<Preset, "name"> & Partial<Preset>): Promise<Preset> => (await save("presets", [withId(p)]))[0];
export const removePreset = remove("presets");

// ── Results worth keeping ──
/** The id for one kept result. The same question on two devices gives the same id. */
export const keptId = (docId: string, kind: string, key = "") => `${docId || "library"}:${kind}:${key}`;
export async function getKept<T = unknown>(docId: string, kind: string, key = ""): Promise<(Omit<Kept, "data"> & { data: T }) | undefined> {
  const k = await db().kept.get(keptId(docId, kind, key));
  return k && !k.deleted ? (k as Omit<Kept, "data"> & { data: T }) : undefined;
}
export const listKept = async (docId: string, kind?: string): Promise<Kept[]> =>
  (await db().kept.where("docId").equals(docId).toArray()).filter((k) => !k.deleted && (!kind || k.kind === kind));
export const keep = async (docId: string, kind: string, key: string, data: unknown, by = ""): Promise<Kept> =>
  (await save("kept", [{ id: keptId(docId, kind, key), docId, kind, key, data, by }]))[0];
export const removeKept = remove("kept");

// ── Original files (this device only: never synced or put in backups) ──
export const putFile = (f: Omit<LocalFile, "size" | "addedAt">): Promise<void> =>
  write(async (d) => { await d.files.put({ ...f, size: f.blob.size, addedAt: Date.now() }); });
export const getFile = (docId: string): Promise<LocalFile | undefined> => db().files.get(docId);
export const removeFile = (docId: string): Promise<void> => write((d) => d.files.delete(docId));
/** How much room the original files take. */
export async function filesSize(): Promise<{ files: number; bytes: number }> {
  let files = 0, bytes = 0;
  await db().files.each((f) => { files++; bytes += f.size; });
  return { files, bytes };
}
