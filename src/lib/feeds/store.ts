// What this device knows about each source: the last items, what was opened or put aside, and when to look again.
// It lives in the database's small local table, which is never synced or put in backups: every device checks for
// itself. What a person decides about a source (its name, folder, pause) is on the synced Feed row.
import { db } from "../db";
import type { Feed } from "../types";
import type { FeedItem } from "./parse";

/** A followed source, with what the person set for it. */
export type Following = Feed & { paused?: boolean; folderId?: string; tag?: string };

export type ListItem = Omit<FeedItem, "html"> & {
  /** The id the item has as something to read: the same on every device that follows the source. */
  docId: string;
  firstSeen: number;
  openedAt?: number;
  /** Put aside by the person, or left unopened for a month. */
  hidden?: boolean;
  /** In the library. */
  saved?: boolean;
};

export interface SourceState {
  checkedAt: number;
  /** Not to be looked at on its own before this. */
  nextAt: number;
  /** The source said to wait (Retry-After): not even on request before this. */
  retryAt: number;
  errors: number;
  failingSince: number;
  error: string;
  /** The source said it is gone for good. */
  stopped: boolean;
  etag: string;
  modified: string;
  /** A new address on another host, for the person to accept. */
  movedTo: string;
  items: ListItem[];
}

export const newState = (): SourceState => ({ checkedAt: 0, nextAt: 0, retryAt: 0, errors: 0, failingSince: 0, error: "", stopped: false, etag: "", modified: "", movedTo: "", items: [] });

const key = (feedId: string) => `feed:${feedId}`, texts = (feedId: string) => `feedhtml:${feedId}`;

export async function getState(feedId: string): Promise<SourceState> {
  return { ...newState(), ...((await db().meta.get(key(feedId)))?.value as Partial<SourceState> | undefined) };
}

export async function getStates(): Promise<Map<string, SourceState>> {
  const rows = await db().meta.where("key").startsWith("feed:").toArray();
  return new Map(rows.map((r) => [r.key.slice(5), { ...newState(), ...(r.value as Partial<SourceState>) }]));
}

export const getTexts = async (feedId: string): Promise<Record<string, string>> => ((await db().meta.get(texts(feedId)))?.value as Record<string, string> | undefined) ?? {};

/** Reads, changes and writes a source's state as one step, so that two checks can't undo each other. */
export async function changeState(feedId: string, change: (s: SourceState, html: Record<string, string>) => SourceState | void): Promise<SourceState> {
  const d = db();
  return d.transaction("rw", d.meta, async () => {
    const state = await getState(feedId), html = await getTexts(feedId);
    const next = change(state, html) ?? state;
    const held = new Set(next.items.filter((i) => !i.hidden).map((i) => i.key));
    await d.meta.put({ key: key(feedId), value: next });
    await d.meta.put({ key: texts(feedId), value: Object.fromEntries(Object.entries(html).filter(([k]) => held.has(k))) });
    return next;
  });
}

export async function forgetSource(feedId: string): Promise<void> {
  await db().meta.bulkDelete([key(feedId), texts(feedId)]);
}
