// The rows of the library as a search needs them, safe to use whatever version of the app wrote them. (repo.ts reads
// them in full, but it brings backups and every importer with it: far too much to load for a search.)
import { passageWords } from "../highlightWords";
import { canonColor } from "../palette";
import type { Doc, Folder, Highlight, Note } from "../types";
import { between, bool, num, oneOf, str } from "../values";

const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);

/** An item without its html and text. */
export const itemRow = (d: Doc): Doc => ({
  ...d, html: "", text: "", kind: oneOf(d.kind, ["article", "pdf", "book", "web-summary"] as const, "article"),
  title: str(d.title), author: str(d.author), siteName: str(d.siteName), leadImage: str(d.leadImage), summary: str(d.summary), genre: str(d.genre), tags: words(d.tags), folderId: str(d.folderId),
  words: num(d.words), addedAt: num(d.addedAt), openedAt: num(d.openedAt), progress: between(d.progress, 0, 1, 0), done: bool(d.done),
});
export const folderRow = (f: Folder): Folder => ({ ...f, name: str(f.name), parentId: str(f.parentId), deleted: bool(f.deleted) });

export type HighlightRow = Pick<Highlight, "id" | "docId" | "color" | "text" | "note" | "start" | "created" | "deleted"> & { tags: string[] };
export const highlightRow = (h: Highlight): HighlightRow =>
  ({ id: h.id, docId: str(h.docId), color: canonColor(str(h.color)), text: passageWords({ text: str(h.text), words: str(h.words), wordsFor: str(h.wordsFor) }), note: str(h.note), tags: words(h.tags), start: num(h.start), created: num(h.created), deleted: bool(h.deleted) });

export type NoteRow = Pick<Note, "id" | "title" | "text" | "docId" | "tags" | "updatedAt" | "deleted">;
export const noteRow = (n: Note): NoteRow =>
  ({ id: n.id, title: str(n.title), text: str(n.text), docId: str(n.docId), tags: words(n.tags), updatedAt: num(n.updatedAt), deleted: bool(n.deleted) });
