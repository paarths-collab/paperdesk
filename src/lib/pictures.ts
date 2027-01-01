// The pictures of saved articles, kept on this device so they are there without a connection and their sites don't
// see when you read. The article itself never changes: a copy is stored under the picture's own address, and the
// service worker (public/sw.js) answers with it. Which pictures belong to which item is written down in `meta`,
// which stays on this device. Fetching them is pictureKeeper.ts.
import { db } from "./db";
import type { Doc } from "./types";

/** Also named in public/sw.js. Not "reader-…": workers from before this one remove every such cache they don't know. */
export const PICTURES = "paperdesk-pictures";
const KEY = "pictures:";

export interface ItemPictures {
  /** When the item was last opened, or else saved. The pictures of the one opened longest ago make room first. */
  at: number;
  /** The pictures that are here: address and bytes. */
  here: [address: string, bytes: number][];
  /** Addresses that can't be kept: gone, too large, not a picture, or the site doesn't hand it out. */
  not: string[];
  /** Still to be looked at: by itself, or because the person asked for it. */
  todo?: "auto" | "asked";
  /** Not before this time, after a site didn't answer, and how many times that was. */
  wait?: number;
  tries?: number;
}

/** The address a browser asks another site for, or "" when it asks nobody or the app has the picture itself. */
function address(src: string): string {
  try {
    const url = new URL(src.replace(/&amp;/g, "&")), app = typeof location === "undefined" ? null : location;
    // The article asks for https, whatever it was saved with (extract/sanitize.ts).
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:" || url.origin === app?.origin) return "";
    url.hash = "";
    return url.href;
  } catch { return ""; }
}

/** The addresses of an item's pictures, each once. Those that are part of the text itself (data:) need no copy. */
export function picturesOf({ html, leadImage }: Pick<Doc, "html" | "leadImage">): string[] {
  const out = new Set([address(leadImage)]);
  // Read as text, tag by tag: making a page of a long book just to find its pictures takes too long.
  for (const [tag] of html.matchAll(/<img\s(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    for (const [, name, a, b, c] of tag.slice(4).matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
      if (name.toLowerCase() === "src") { out.add(address(a ?? b ?? c ?? "")); break; }
    }
  }
  out.delete("");
  return [...out];
}

// ── What is written down ──
export async function itemPictures(): Promise<Map<string, ItemPictures>> {
  const rows = await db().meta.where("key").startsWith(KEY).toArray();
  return new Map(rows.map((r) => [r.key.slice(KEY.length), r.value as ItemPictures]));
}

/** The new state of an item, null to forget it, or undefined to leave it as it is. */
type Change = (now: ItemPictures | undefined, id: string) => ItemPictures | null | undefined;

/** Changes what is written down about items, all in one go: other tabs may be at it too. Gives the new states of those that have one. */
export function changeItems(ids: string[], change: Change): Promise<ItemPictures[]> {
  const d = db();
  return d.transaction("rw", d.meta, async () => {
    const out: ItemPictures[] = [];
    for (const id of ids) {
      const key = KEY + id, now = (await d.meta.get(key))?.value as ItemPictures | undefined, next = change(now, id);
      if (next) await d.meta.put({ key, value: next });
      else if (next === null) await d.meta.delete(key);
      const is = next === undefined ? now : next;
      if (is) out.push(is);
    }
    return out;
  });
}
export const changeItem = async (id: string, change: Change): Promise<ItemPictures | undefined> => (await changeItems([id], change))[0];

/** An item there is nothing more to do for. */
export const done = ({ at, here, not }: ItemPictures): ItemPictures => ({ at, here, not });

/** `todo`: items whose pictures are still to come, `asked`: those of them that the person asked for. `later` and
 *  `laterAsked`: how many of each aren't looked at before a while, because a site didn't answer. */
export interface Kept { items: number; pictures: number; bytes: number; todo: number; asked: number; later: number; laterAsked: number }

/** Not to be looked at before a while: a site didn't answer. */
const waits = (r?: ItemPictures) => (r?.wait ?? 0) > Date.now();

/** What is here in all. A picture that several items show is counted once. */
export function sumUp(all: Iterable<ItemPictures>): Kept {
  const sizes = new Map<string, number>();
  let items = 0, todo = 0, asked = 0, later = 0, laterAsked = 0, bytes = 0;
  for (const r of all) {
    if (r.here.length) items++;
    if (r.todo) todo++;
    if (r.todo === "asked") asked++;
    if (r.todo && waits(r)) later++;
    if (r.todo === "asked" && waits(r)) laterAsked++;
    for (const [url, size] of r.here) sizes.set(url, size);
  }
  for (const size of sizes.values()) bytes += size;
  return { items, pictures: sizes.size, bytes, todo, asked, later, laterAsked };
}
export const keptPictures = async (): Promise<Kept> => sumUp((await itemPictures()).values());

/** How many of an item's pictures are here, how many can't be, and whether more are coming: `later` when not before a while. */
export async function itemOffline(id: string, all: string[]): Promise<{ here: number; not: number; todo?: "auto" | "asked"; later?: boolean }> {
  const r = (await db().meta.get(KEY + id))?.value as ItemPictures | undefined;
  const here = new Set(r?.here.map(([url]) => url)), not = new Set(r?.not);
  return { here: all.filter((url) => here.has(url)).length, not: all.filter((url) => not.has(url)).length, todo: r?.todo, ...(waits(r) && { later: true }) };
}

// ── Telling the service worker and other tabs ──
let line: BroadcastChannel | undefined;
const channel = () => (line ??= typeof BroadcastChannel === "function" ? new BroadcastChannel(PICTURES) : undefined);

/** Says that a picture came (its address), or that some went. */
export const tell = (kept?: string) => channel()?.postMessage(kept ? { kept } : {});

/** Runs when another tab removed pictures. */
export function onRemoved(f: () => void): void {
  channel()?.addEventListener("message", (e: MessageEvent<{ kept?: string }>) => { if (!e.data.kept) f(); });
}

// ── Removing ──
/**
 * Removes the pictures of some items, except those that another item shows too, and gives the addresses that went.
 * With `forget` nothing is written down about them any more (the items are gone for good); without it they aren't
 * fetched again by themselves.
 */
export async function removePictures(ids: string[], forget = false): Promise<string[]> {
  if (!ids.length) return [];
  const all = await itemPictures(), going = new Set(ids), gone = new Set<string>();
  for (const id of ids) for (const [url] of all.get(id)?.here ?? []) gone.add(url);
  for (const [id, r] of all) if (!going.has(id)) for (const [url] of r.here) gone.delete(url);
  await changeItems(ids, (r) => (forget ? null : r && { at: r.at, here: [], not: r.not }));
  if (gone.size) {
    const cache = await caches.open(PICTURES);
    for (const url of gone) await cache.delete(url);
    tell();
  }
  return [...gone];
}

/** Removes every picture and what was written down. The articles stay as they are. */
export async function removeAllPictures(): Promise<void> {
  await db().meta.where("key").startsWith(KEY).delete();
  await caches.delete(PICTURES);
  tell();
}

/** Removes the pictures of items that are gone for good. Those in the Trash keep theirs: they can come back. */
export async function tidyPictures(): Promise<void> {
  const known = new Set(await db().docs.toCollection().primaryKeys());
  await removePictures([...(await itemPictures()).keys()].filter((id) => !known.has(id)), true);
}
