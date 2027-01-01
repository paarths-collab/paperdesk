// What outlives a page that goes away. Closing a tab leaves no time to write to the database, so what isn't in there yet
// is put where the browser takes it at once, and goes into the database when the reader is next opened. And phones throw
// away pages in the background: when the tab is loaded again, the visit and its short session go on where they were.
import { listSessions, saveSession } from "../../lib/study";
import type { Row, Stay } from "./record";

const ROWS = "reader:unsaved-sessions", VISIT = "reader:visit";
/** Goes up when Stay gets another shape, so that a page never goes on with a visit it doesn't understand. */
const SHAPE = 1;

// Storage can be blocked or full. Then only what was saved in time is kept.
function get<T>(store: () => Storage, key: string): T | null {
  try { return JSON.parse(store().getItem(key) ?? "null") as T | null; } catch { return null; }
}
function put(store: () => Storage, key: string, value: unknown): void {
  try { if (value) store().setItem(key, JSON.stringify(value)); else store().removeItem(key); } catch { /* see above */ }
}
const here = () => localStorage, thisTab = () => sessionStorage;

export interface Unsaved { row: Row; /** An earlier version of it is in the database. */ known: boolean }
const others = (ids: readonly string[]) => (get<Unsaved[]>(here, ROWS) ?? []).filter((u) => !ids.includes(u.row.id));

/** Done at once, before the database is asked: this may be the last thing the page gets to do. */
export function setAside(stay: Stay, rows: Unsaved[]): void {
  put(thisTab, VISIT, { shape: SHAPE, stay });
  if (rows.length) put(here, ROWS, [...others(rows.map((u) => u.row.id)), ...rows]);
}
/** They are in the database now. */
export function forget(ids: readonly string[]): void {
  const left = others(ids);
  put(here, ROWS, left.length ? left : null);
}
/** The visit that was going on in this tab when its page went away. */
export function visitBefore(docId: string): Stay | null {
  const kept = get<{ shape: number; stay: Stay }>(thisTab, VISIT);
  return kept?.shape === SHAPE && kept.stay.docId === docId ? kept.stay : null;
}

/** Saves what an earlier page couldn't any more. */
export async function bringBack(): Promise<void> {
  const left = others([]);
  if (!left.length) return;
  const stored = new Map((await listSessions(Math.min(...left.map((u) => u.row.start)))).map((s) => [s.id, s]));
  for (const { row, known } of left) {
    const now = stored.get(row.id);
    // It was in the database and isn't any more: someone took it out.
    if (now ? now.end <= row.end : !known) await saveSession(row);
  }
  forget(left.map((u) => u.row.id));
}
