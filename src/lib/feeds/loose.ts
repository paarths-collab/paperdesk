// Reading something from a followed source without filling the library. The text waits in the local table; it
// becomes an item of the library with "Save", with the first highlight (or card, note, bookmark), or once reading
// has gone past the start. The id stays the same, so the place and the highlights are already in the right spot.
import { db } from "../db";
import { findBySource, findRemoved, getDoc, getPosition, saveDoc, updateDoc } from "../repo";
import type { Doc } from "../types";
import { changeState } from "./store";

export interface Loose {
  doc: Doc;
  /** The source and item it came from. */
  feedId: string;
  key: string;
}

const row = (docId: string) => `loose:${docId}`;
export const isLooseId = (docId: string) => docId.startsWith("feed-");
const getLoose = async (docId: string): Promise<Loose | undefined> => (await db().meta.get(row(docId)))?.value as Loose | undefined;

export const putLoose = (loose: Loose) => db().meta.put({ key: row(loose.doc.id), value: loose });
export const dropLoose = (ids: string[]) => db().meta.bulkDelete(ids.map(row));

/** The text to read when it isn't in the library (and isn't in Trash either). */
export async function looseDoc(docId: string): Promise<Doc | undefined> {
  if (!isLooseId(docId) || (await db().docs.get(docId))) return undefined;
  return (await getLoose(docId))?.doc;
}

/** Has something been made of it that must not be left without its item? */
export async function hasTraces(docId: string): Promise<boolean> {
  const d = db();
  const counts = await Promise.all([d.highlights, d.cards, d.tasks, d.bookmarks, d.notes].map((t) => t.where("docId").equals(docId).count()));
  return counts.some((n) => n > 0);
}

/** Into the library, for good. Does nothing when it is there already. */
export async function keepLoose(docId: string): Promise<void> {
  const loose = await getLoose(docId);
  if (!loose) return;
  if (!(await getDoc(docId))) {
    const { doc } = loose;
    // Never bring back another, removed item in its place: what was done here belongs to this id.
    const taken = doc.sourceKey && ((await findRemoved(doc.sourceKey)) || (await findBySource(doc.sourceKey)));
    await saveDoc({ ...doc, sourceKey: taken ? `feed:${docId}` : doc.sourceKey });
    const place = await getPosition(docId);
    if (place?.progress) await updateDoc(docId, { progress: place.progress, openedAt: place.openedAt ?? Date.now() });
  }
  await dropLoose([docId]);
  await changeState(loose.feedId, (s) => { s.items = s.items.map((i) => (i.docId === docId ? { ...i, saved: true } : i)); });
}
