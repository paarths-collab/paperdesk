import { assertCurrentVersion, db, mapStorageError, notifyLocalWrite } from "./db";
import { bumpDocsRev, queue } from "./repo";

export type TrashTable = "docs" | "notes" | "highlights";
export interface TrashItem { table: TrashTable; id: string; title: string; deletedAt: number; canRestore: boolean; }
export async function listTrash(): Promise<TrashItem[]> {
  const d = db(); const result: TrashItem[] = [];
  for (const table of ["docs", "notes", "highlights"] as const) {
    for (const row of await d[table].toArray()) {
      if (!row.deleted) continue;
      const r = row as any;
      result.push({ table, id: r.id, title: r.title || r.text?.slice(0, 100) || "Untitled", deletedAt: r.updatedAt, canRestore: table !== "docs" || !!(r.apart || r.html || r.text) });
    }
  }
  return result.sort((a, b) => b.deletedAt - a.deletedAt);
}
export async function restoreFromTrash(table: TrashTable, id: string): Promise<void> {
  const d = db(); assertCurrentVersion(d); const target = d[table] as any;
  try {
    await d.transaction("rw", [target, d.outbox, d.meta], async () => {
      const row = await target.get(id);
      if (!row?.deleted) return;
      await target.put({ ...row, deleted: false, updatedAt: Math.max(Date.now(), row.updatedAt + 1) });
      await queue(d, table, id);
      if (table === "docs") await bumpDocsRev(d);
    });
  } catch (e) { throw mapStorageError(e); }
  notifyLocalWrite();
}
