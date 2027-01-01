// A private feed of the highlights the person chose: RSS 2.0, the newest 100. The long random address is the secret;
// only its SHA-256 is kept, and a new one kills the old at once. The app sends the highlights here.
import { fail } from "../inbox/request";
import { doors, findDoor, openDoor, removeDoor, changeDoor, sha256, type Door } from "../inbox/store";
import type { Env } from "../index";
import { random } from "./keys";

export const MAX_ITEMS = 100;
export interface FeedItem { id: string; text: string; note: string; title: string; author: string; url: string; tags: string[]; at: number }
export interface Choice { by: "all" | "meaning" | "tag"; value: string }

const str = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "").slice(0, most) : "");
export function items(input: unknown): FeedItem[] {
  return (Array.isArray(input) ? input : []).flatMap((x: Record<string, unknown>) => {
    if (!x || typeof x !== "object" || !str(x.id, 80) || !str(x.text, 4000)) return [];
    const url = str(x.url, 2000);
    return [{ id: str(x.id, 80), text: str(x.text, 4000), note: str(x.note, 4000), title: str(x.title, 300), author: str(x.author, 200), url: /^https?:\/\//i.test(url) ? url : "", tags: (Array.isArray(x.tags) ? x.tags : []).map((t) => str(t, 60)).filter(Boolean).slice(0, 20), at: Number(x.at) || 0 }];
  }).sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);
}
export const choiceOf = (v: unknown): Choice => {
  const c = (v ?? {}) as Partial<Choice>;
  return { by: c.by === "meaning" || c.by === "tag" ? c.by : "all", value: str(c.value, 60) };
};

export const theFeed = async (connection: string): Promise<Door | undefined> => (await doors(connection, "feed"))[0];

/** A new address; the old one and what it held are gone. The key is given out this once. */
export async function makeFeed(connection: string, choice: Choice, home: string): Promise<string> {
  const old = await theFeed(connection);
  if (old) await removeDoor(connection, old.id);
  const key = random(32);
  await openDoor(connection, { kind: "feed", lookup: sha256(key), label: "Highlights", data: { choice, home, items: old?.data.items ?? [] } });
  return key;
}
export async function fillFeed(connection: string, input: unknown, choice?: Choice): Promise<boolean> {
  const feed = await theFeed(connection);
  if (!feed) return false;
  await changeDoor(connection, feed.id, { data: { ...feed.data, ...(choice && { choice }), items: items(input) } });
  return true;
}
export async function removeFeed(connection: string): Promise<void> {
  const feed = await theFeed(connection);
  if (feed) await removeDoor(connection, feed.id);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function rss(list: FeedItem[], home: string): string {
  const one = (i: FeedItem) => {
    const body = `<blockquote>${esc(i.text).replace(/\n/g, "<br>")}</blockquote>` + (i.note ? `<p>${esc(i.note)}</p>` : "") + (i.author ? `<p>${esc(i.author)}</p>` : "");
    return `<item><title>${esc(i.title ? "Highlight from " + i.title : "Highlight")}</title>${i.url ? `<link>${esc(i.url)}</link>` : ""}<guid isPermaLink="false">${esc(i.id)}</guid>`
      + `${i.at ? `<pubDate>${new Date(i.at).toUTCString()}</pubDate>` : ""}${i.tags.map((t) => `<category>${esc(t)}</category>`).join("")}<description>${esc(body)}</description></item>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>My highlights</title><link>${esc(home)}</link><description>Highlights from Paperdesk</description><ttl>60</ttl>${list.map(one).join("")}</channel></rss>\n`;
}

export async function handleFeed(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return fail("That method isn't supported here.", 405);
  const key = /^\/api\/out\/([\w-]{40,64})\.xml$/.exec(new URL(request.url).pathname)?.[1];
  try {
    const feed = key && env.NEON_DATABASE_URL ? await findDoor(env.NEON_DATABASE_URL, "feed", sha256(key)) : null;
    if (!feed) return fail("Not found.", 404);
    return new Response(rss(feed.data.items as FeedItem[], String(feed.data.home ?? "")), { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
  } catch {
    console.error("connect: the feed couldn't be read");
    return fail("Try again later.", 503);
  }
}
