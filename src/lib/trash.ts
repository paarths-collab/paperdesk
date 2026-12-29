import { assertCurrentVersion, db, mapStorageError, notifyLocalWrite, withRoom } from "./db";
import { bumpDocsRev, queue } from "./repo";
import { isGone } from "./gone";
import { hideGap } from "./recall";

export type TrashTable = "docs" | "notes" | "highlights" | "cards" | "tasks";
export interface TrashItem { table: TrashTable; id: string; title: string; deletedAt: number; canRestore: boolean; /** A saved word, which is kept as a highlight. */ word?: boolean; }
/** An item from a version that didn't keep the text in Trash can only come back by adding it again. */
const restorable = (table: TrashTable, r: any) => table !== "docs" || !!(r.apart || r.html || r.text);

/** What a highlight's colour made of it: these ids go and come with the highlight. */
const MADE = [["cards", "card"], ["cards", "word"], ["tasks", "task"]] as const;
/** Removed within this time of its highlight: it went with it, not on its own, earlier. */
const TOGETHER_MS = 5000;
const wentWith = (row: any, highlight: any) => !!row?.deleted && !!highlight?.deleted && Math.abs(row.updatedAt - highlight.updatedAt) <= TOGETHER_MS;

export async function listTrash(): Promise<TrashItem[]> {
  const d = db(); const result: TrashItem[] = [];
  const along = new Set<string>();
  for (const table of ["docs", "notes", "highlights", "cards", "tasks"] as const) {
    for (const row of await (d[table] as any).toArray()) {
      if (!row.deleted || isGone(row)) continue;
      // It comes back with its highlight, so it isn't listed a second time.
      if (along.has(`${table}:${row.id}`)) continue;
      // Highlights that went with their item when an import was undone come back with it.
      if (table === "docs") for (const h of await d.highlights.where("docId").equals(row.id).toArray()) if (h.deleted && (h as any).wentWithImport) along.add(`highlights:${h.id}`);
      if (table === "highlights") {
        for (const [t, kind] of MADE) if (wentWith(await (d[t] as any).get(`${row.id}:${kind}`), row)) along.add(`${t}:${row.id}:${kind}`);
      }
      result.push({ table, id: row.id, title: row.title || hideGap(row.front || "") || row.text?.slice(0, 100) || "Untitled", deletedAt: row.updatedAt, canRestore: restorable(table, row), ...(table === "highlights" && row.lookup ? { word: true } : {}) });
    }
  }
  return result.sort((a, b) => b.deletedAt - a.deletedAt);
}

/** Whether an item's page can offer to bring it back: it is in Trash, with its text. */
export async function inTrash(docId: string): Promise<boolean> {
  const row = await db().docs.get(docId);
  return !!row?.deleted && restorable("docs", row);
}

export async function restoreFromTrash(table: TrashTable, id: string): Promise<void> {
  const d = db(); assertCurrentVersion(d);
  const tables = [d.docs, d.notes, d.highlights, d.cards, d.tasks, d.outbox, d.meta];
  try {
    await withRoom(d, () => d.transaction("rw", tables, async () => {
      const target = d[table] as any;
      const row = await target.get(id);
      if (!row?.deleted || isGone(row)) return;
      const back = async (t: TrashTable, r: any) => {
        await (d[t] as any).put({ ...r, deleted: false, updatedAt: Math.max(Date.now(), r.updatedAt + 1) });
        await queue(d, t, r.id);
      };
      if (table === "highlights") {
        for (const [t, kind] of MADE) {
          const made = await (d[t] as any).get(`${id}:${kind}`);
          if (!isGone(made) && wentWith(made, row)) await back(t, made);
        }
      }
      if (table === "docs") {
        for (const { wentWithImport, ...h } of (await d.highlights.where("docId").equals(id).toArray()) as any[]) if (h.deleted && wentWithImport) await back("highlights", h);
      }
      await back(table, row);
      if (table === "docs") await bumpDocsRev(d);
    }));
  } catch (e) { throw mapStorageError(e); }
  notifyLocalWrite();
}
