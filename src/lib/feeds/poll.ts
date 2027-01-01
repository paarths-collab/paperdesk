// Polite checking. Only while the app is open and online: at most once an hour for each source and longer when it
// says so, one request at a time, a pause between two to the same site, waits that double after trouble.
//
// Each device looks for itself, and nothing about checking is synced: the items are kept on the device, so a
// shared "somebody looked" would leave the other devices with nothing to show.
import { isOnline } from "../online";
import { addFeed } from "../study";
import { NotAFeed, parseFeed, type ParsedFeed } from "./parse";
import { AskError, getFeed, said, type FeedAnswer, type GetFeed } from "./server";
import { changeState, getState, type Following, type ListItem, type SourceState } from "./store";

export const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Asked for by hand, a source can be looked at again this soon. */
export const AGAIN = 5 * 60_000;
/** An item nobody opened for this long leaves the list. */
export const KEPT_FOR = 30 * DAY;
/** A source that fails for this long says so. */
export const SAYS_AFTER = 3 * DAY;
const MOST_HELD = 200;

export function due(s: SourceState, now: number, asked = false): boolean {
  if (s.stopped || now < s.retryAt) return false;
  return asked ? now - s.checkedAt >= AGAIN : now >= s.nextAt;
}

const clamp = (n: number) => Math.min(DAY, Math.max(HOUR, n));
/** 1, 2, 4 … 24 hours. */
export const backoff = (errors: number) => Math.min(DAY, HOUR * 2 ** Math.min(Math.max(errors - 1, 0), 5));

/** The same answer on every device for the same source and item. */
export function itemId(feedId: string, key: string): string {
  const fnv = (text: string, seed: number) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16).padStart(8, "0");
  };
  const s = `${feedId}\n${key}`;
  return `feed-${fnv(s, 2166136261)}${fnv(s, 84696351)}`;
}

/** New items are added, edited ones updated (what the person did with them stays), and old unopened ones leave. */
export function mergeItems(old: ListItem[], feed: ParsedFeed, feedId: string, now: number, html: Record<string, string>): ListItem[] {
  const held = new Map(old.map((i) => [i.key, i]));
  const present = new Set<string>();
  for (const { html: text, ...item } of feed.items) {
    present.add(item.key);
    const was = held.get(item.key);
    // (A full article that was fetched for it is not put back to the teaser.)
    if (was?.full && !item.full) continue;
    held.set(item.key, {
      ...item, published: item.published || was?.published || now,
      docId: was?.docId ?? itemId(feedId, item.key), firstSeen: was?.firstSeen ?? now,
      ...(was?.openedAt ? { openedAt: was.openedAt } : {}), ...(was?.hidden ? { hidden: true } : {}), ...(was?.saved ? { saved: true } : {}),
    });
    html[item.key] = text;
  }
  return expire([...held.values()], now)
    // Once it has also left the feed, an item that was put aside can be forgotten.
    .filter((i) => !i.hidden || present.has(i.key) || now - i.firstSeen < KEPT_FOR)
    .sort((a, b) => b.published - a.published)
    .slice(0, MOST_HELD);
}

export const expire = (items: ListItem[], now: number): ListItem[] =>
  items.map((i) => (!i.hidden && now - Math.max(i.firstSeen, i.openedAt ?? 0) > KEPT_FOR ? { ...i, hidden: true } : i));

export interface Outcome { answer?: FeedAnswer; feed?: ParsedFeed; error?: string }

/** The state after one look. */
export function after(s: SourceState, { answer, feed, error }: Outcome, feedId: string, now: number, html: Record<string, string>): SourceState {
  const status = answer?.status ?? 0;
  const next: SourceState = { ...s, checkedAt: now, retryAt: answer?.retryAfter ? now + answer.retryAfter * 1000 : 0 };
  if (status === 304 || feed) {
    const wait = clamp(Math.max((feed?.ttl ?? 0) * 60_000, (answer?.maxAge ?? 0) * 1000));
    return {
      ...next, errors: 0, failingSince: 0, error: "", nextAt: now + wait,
      etag: answer?.etag || (status === 304 ? s.etag : ""), modified: answer?.modified || (status === 304 ? s.modified : ""),
      items: feed ? mergeItems(s.items, feed, feedId, now, html) : expire(s.items, now),
    };
  }
  if (status === 410) return { ...next, stopped: true, error: "This source says it is gone for good." };
  const errors = s.errors + 1;
  return {
    ...next, errors, failingSince: s.failingSince || now, items: expire(s.items, now),
    error: error || (status === 404 ? "The feed wasn’t found." : status === 429 ? "The source asked to be left alone for a while." : `The source answered with error ${status}.`),
    nextAt: Math.max(now + backoff(errors), next.retryAt),
  };
}

export interface CheckOptions { get?: GetFeed; now?: () => number; asked?: boolean; pause?: number; signal?: AbortSignal }

export async function checkSource(source: Following, { get = getFeed, now = Date.now, signal }: CheckOptions = {}): Promise<void> {
  const was = await getState(source.id);
  let outcome: Outcome;
  try {
    const answer = await get(source.url, was, signal);
    outcome = { answer };
    if (answer.status === 200) outcome.feed = parseFeed(answer.text, answer.url, now());
  } catch (e) {
    // No server or no connection is nothing the source did.
    if (e instanceof AskError && e.code === "no-server") throw e;
    if ((e as Error)?.name === "AbortError") throw e;
    outcome = { error: e instanceof NotAFeed ? "What it sends now isn’t a feed." : said(e) };
  }
  const { answer, feed } = outcome;
  // A move for good changes the address, but only once the new one has been read; to another site, the person says.
  let movedTo = "";
  if (feed && answer?.moved && answer.url !== source.url) {
    if (new URL(answer.url).host === new URL(source.url).host) await addFeed({ ...source, url: answer.url });
    else movedTo = answer.url;
  }
  await changeState(source.id, (s, html) => ({ ...after(s, outcome, source.id, now(), html), movedTo }));
}

let running: Promise<void> | null = null;

/** Looks at whatever is due, one after another. Only one round runs at a time. */
export function checkDue(sources: Following[], options: CheckOptions = {}): Promise<void> {
  running ??= round(sources, options).finally(() => { running = null; });
  return running;
}

async function round(sources: Following[], options: CheckOptions) {
  const { now = Date.now, asked, pause = 1500, signal } = options;
  const visited = new Set<string>();
  for (const source of sources) {
    if (!isOnline() || signal?.aborted) return;
    if (source.paused || !due(await getState(source.id), now(), asked)) continue;
    const host = new URL(source.url).host;
    if (visited.has(host)) await new Promise((done) => setTimeout(done, pause));
    visited.add(host);
    await checkSource(source, options);
  }
}
