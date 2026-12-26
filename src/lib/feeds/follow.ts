// Following and unfollowing, and the lists brought in and taken out.
import { db } from "../db";
import { addFeed, listFeeds, removeFeed } from "../study";
import { findFeeds, type Found, type FindOptions } from "./find";
import { dropLoose } from "./loose";
import { parseOpml, writeOpml } from "./opml";
import { parseFeed } from "./parse";
import { HOUR, mergeItems } from "./poll";
import { getFeed } from "./server";
import { changeState, forgetSource, getState, type Following } from "./store";

export const sources = async (): Promise<Following[]> => (await listFeeds()).filter((f) => f.kind === "rss");

/** Follows one of the things that were found, with the items it has now. */
export async function follow(found: Found, { get = getFeed, signal }: FindOptions = {}): Promise<Following> {
  let feed = found.feed, url = found.url;
  if (!feed) {
    const answer = await get(url, {}, signal);
    if (answer.status !== 200) throw new Error(`That feed answered with error ${answer.status}.`);
    feed = parseFeed(answer.text, answer.url);
    if (answer.moved) url = answer.url;
  }
  const source = await addFeed({ url, kind: "rss", title: feed.title || found.title || new URL(url).host, siteUrl: feed.siteUrl });
  const read = feed, now = Date.now();
  await changeState(source.id, (s, html) => ({ ...s, checkedAt: now, nextAt: now + HOUR, errors: 0, failingSince: 0, error: "", stopped: false, items: mergeItems(s.items, read, source.id, now, html) }));
  return source;
}

export { findFeeds };

export async function unfollow(source: Following): Promise<void> {
  await dropLoose((await getState(source.id)).items.map((i) => i.docId));
  await removeFeed(source.id);
  await forgetSource(source.id);
}

/** Adds everything in an OPML file that isn't followed yet. The items arrive with the next look. */
export async function importOpml(text: string): Promise<{ added: number; known: number } | null> {
  const list = parseOpml(text);
  if (!list) return null;
  const have = new Set((await listFeeds()).map((f) => f.url));
  let added = 0;
  for (const o of list) {
    if (have.has(o.url)) continue;
    await addFeed({ url: o.url, kind: "rss", title: o.title || new URL(o.url).host, ...(o.tag ? { tag: o.tag } : {}) } as Partial<Following> & Pick<Following, "url" | "kind">);
    added++;
  }
  return { added, known: list.length - added };
}

export const exportOpml = async (): Promise<string> => writeOpml(await sources());

const LOOKED = "following:looked";
/** When the list was looked at before this time, and notes that it is being looked at now. */
export async function lookedAt(now = Date.now()): Promise<number> {
  const before = Number((await db().meta.get(LOOKED))?.value) || 0;
  // A reload a minute later doesn't move everything from "New" to "Earlier".
  if (now - before > HOUR) await db().meta.put({ key: LOOKED, value: now });
  return before;
}
