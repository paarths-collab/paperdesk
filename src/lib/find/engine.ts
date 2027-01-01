// Answers what the app asks about the whole library. It runs in a worker, or in the page where there are none.
import type { Doc } from "../types";
import { flatten, pathLabel } from "../folders";
import { hints } from "./hints";
import { searchable } from "./match";
import { search } from "./search";
import { inTurns, Shelf } from "./shelf";
import type { Found, Hint, Names, Overview, Question, Shelfmark } from "./types";

export interface Answers { search: Found; hints: Hint[]; overview: Overview; names: Names; /** Reads everything ahead. */ warm: null }
/** What is asked. A search and its hints are about a question. */
export interface Ask { to: keyof Answers; question?: Question }

let shelf = new Shelf();
/** Lets go of everything that was read. */
export const forget = () => { shelf = new Shelf(); };

/** Tells its answer once, or (a search) again and again as more is found. */
export async function answer({ to, question }: Ask, tell: (value: Answers[keyof Answers]) => void, signal: AbortSignal): Promise<void> {
  if (question) return to === "search" ? search(shelf, question, tell, signal) : tell(await hints(shelf, question, signal));
  if (to === "warm") return warm(shelf, signal);
  tell(await (to === "names" ? names : overview)(shelf));
}

/** Reads the texts ahead, so that the first search has them at hand. */
async function warm(shelf: Shelf, signal: AbortSignal): Promise<void> {
  const turn = inTurns();
  for await (const batch of shelf.read()) for (const item of batch) {
    if (signal.aborted) return;
    await shelf.ahead(item);
    await turn();
  }
}

/** The names with the number of items that have them, the most common first. "essay" and "Essay" are the same. */
function counted(names: string[]): Shelfmark[] {
  const all = new Map<string, Shelfmark>();
  for (const name of names) {
    const key = searchable(name).folded.trim(), mark = all.get(key);
    if (mark) mark.n++; else if (key) all.set(key, { name: name.trim(), n: 1 });
  }
  return [...all.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
async function docsOf(shelf: Shelf): Promise<Doc[]> {
  const docs: Doc[] = [];
  for await (const batch of shelf.read()) for (const item of batch) docs.push(shelf.doc(item));
  return docs;
}
async function overview(shelf: Shelf): Promise<Overview> {
  const docs = await docsOf(shelf);
  return {
    items: docs.length,
    reading: docs.filter((d) => d.openedAt && !d.done && d.progress > 0).sort((a, b) => b.openedAt - a.openedAt).slice(0, 12),
    genres: counted(docs.map((d) => d.genre)), tags: counted(docs.flatMap((d) => [...new Set(d.tags)])), authors: counted(docs.map((d) => d.author)),
  };
}
async function names(shelf: Shelf): Promise<Names> {
  const docs = await docsOf(shelf);
  return {
    items: docs.map(({ id, title, author, kind, openedAt }) => ({ id, title, author, kind, openedAt })),
    notes: shelf.notes.map(({ row }) => ({ id: row.id, title: row.title, about: row.docId ? shelf.title(row.docId) : "" })),
    folders: flatten(shelf.tree).map(({ folder }) => ({ id: folder.id, name: folder.name, path: pathLabel(shelf.tree, folder.id) })),
  };
}
