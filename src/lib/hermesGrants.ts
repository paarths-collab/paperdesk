// Permission belongs to one edition of one item in this local library. Never
// sync grants, infer them from reading activity or accept them from a URL.
import { savedGoal } from "./readingGoal";
import { db, type ReaderDB } from "./db";
import { hashes } from "./joinRows";
import { dayKey } from "./recall";
import type { Doc } from "./types";

const PREFIX = "hermes:allow:";
export const grantKey = (id: string) => PREFIX + id;
export const limits = [3, 6, 12, 24] as const;
export type Limit = typeof limits[number];
export interface Grant {
  token: string;
  edition: string;
  limit: Limit;
  day: string;
  used: number;
  // Only offsets of the latest automatic stops. No passage, title or goal.
  stops: number[];
  last: number;
}

export function edition(doc: Doc) {
  return hashes("docs", { edition: [doc.id, doc.addedAt, savedGoal(doc), doc.text, doc.html] }).edition;
}

export async function readGrant(d: ReaderDB, id: string, now = Date.now()): Promise<Grant | null> {
  const g = (await d.meta.get(grantKey(id)))?.value as Grant | undefined;
  if (!g || typeof g.token !== "string" || !g.token || typeof g.edition !== "string" || !g.edition ||
      !limits.includes(g.limit) || !Number.isSafeInteger(g.used) || g.used < 0 || g.used > g.limit ||
      !Number.isFinite(g.last) || !Array.isArray(g.stops) || !g.stops.every(Number.isSafeInteger) ||
      typeof g.day !== "string") return null;
  const day = dayKey(now);
  return day === g.day ? g : { ...g, used: 0, day };
}

export const clearGrants = (d: ReaderDB) => d.meta.where("key").startsWith(PREFIX).delete();
export const revokeGrant = (id: string) => db().meta.delete(grantKey(id));

export async function grantedItems() {
  const d = db();
  const ids = (await d.meta.where("key").startsWith(PREFIX).primaryKeys()).map((key) => key.slice(PREFIX.length));
  const docs = await d.docs.bulkGet(ids);
  return ids.map((id, i) => ({ id, title: docs[i]?.title || "Untitled" }));
}

export interface Booking { token: string; stop?: number }

/** Reserve before dispatch in the same transaction as the privacy check. Two
 * tabs cannot both consume the last attempt or send the same automatic stop. */
export async function reserve(d: ReaderDB, doc: Doc, booking: Booking, now = Date.now()) {
  const g = await readGrant(d, doc.id, now);
  if (!g || g.token !== booking.token || g.edition !== edition(doc)) throw new Error("Coaching permission changed. Review this item again.");
  if (g.used >= g.limit) throw new Error("Daily coaching limit reached for this item.");
  if (booking.stop !== undefined) {
    if (g.stops.includes(booking.stop) || now - g.last < 240_000) throw new Error("Hermes already coached this part or just offered help in another tab.");
    g.stops = [...g.stops.slice(-63), booking.stop];
    g.last = now;
  }
  g.used++;
  await d.meta.put({ key: grantKey(doc.id), value: g });
}
