import type { SyncTable } from "./db";
import type { PackedRow } from "./wire";

// Keep appearance, AI preferences, backups, original files and raw dictations on each device.
/** What every version of Paperdesk syncs. A request or reply that doesn't list its tables means exactly these. */
export const BASE_COLLECTIONS = ["folders", "docs", "notes", "highlights", "positions"] as const satisfies readonly SyncTable[];
/** Everything this version syncs. An older server or device never sees the ones added later. */
export const COLLECTIONS = [...BASE_COLLECTIONS, "cards", "tasks", "sessions", "bookmarks", "feeds", "presets", "kept"] as const satisfies readonly SyncTable[];
export type Collection = typeof COLLECTIONS[number];
/** The known tables in a list from the other side; without a list, the ones every version syncs. */
export const tablesIn = (list: unknown): Collection[] => (Array.isArray(list) ? COLLECTIONS.filter((c) => list.includes(c)) : [...BASE_COLLECTIONS]);
export const MAX_PAYLOAD = 4_000_000;
export const MAX_BATCH = 64;
export interface Item extends PackedRow {
  table: Collection;
  id: string;
  v: string;
}
export type Change = Item & { rev: number };
export type Write = Item & { base: number };
export type SyncRequest =
  | { action: "pull"; library: string; after: number; collections?: Collection[] }
  | { action: "push"; library: string; writes: Write[] };
/** `collections` is everything the server keeps, whatever was asked for. */
export type Page = { library: string; changes: Change[]; more: boolean; collections?: Collection[] };
export type Receipt = { library: string; revisions: number[] };
export const validNumber = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
export function validItem(x: Item): boolean {
  return !!x && COLLECTIONS.includes(x.table) && typeof x.id === "string" && x.id.length > 0 && x.id.length <= 512 &&
    !/[\u0000-\u001f]/.test(x.id) && typeof x.v === "string" && /^[\w-]{1,128}$/.test(x.v) &&
    typeof x.checksum === "string" && /^[a-f0-9]{64}$/.test(x.checksum) &&
    typeof x.payload === "string" && x.payload.length > 0 && x.payload.length <= MAX_PAYLOAD;
}
