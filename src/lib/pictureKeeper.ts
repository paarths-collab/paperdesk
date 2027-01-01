// Fetches the pictures of saved articles for reading without a connection (pictures.ts says what is kept). It works
// in the background, a few at a time: for items that are saved or opened from now on, and for items the person asks
// for. They come through Paperdesk's own server (worker/picture.ts), because a page can't keep another site's
// pictures itself. Without that server, on a slow line or when the device saves data, everything goes on as before.
import { useSyncExternalStore } from "react";
import { liveQuery } from "dexie";
import { db, isQuotaError, onStorageFull } from "./db";
import { isOnline } from "./online";
import { changeItem, changeItems, done, itemPictures, onRemoved, PICTURES, picturesOf, removeAllPictures, removePictures, sumUp, tell, tidyPictures, type ItemPictures } from "./pictures";
import { getDoc } from "./repo";
import { apiFetch, canOpenWorkspace, subscribeApi } from "./workspace";

const MB = 1024 * 1024, MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The most that pictures may take, and what they leave free for the library itself. */
export const MOST = 500 * MB;
const SPARE = 50 * MB;
const AT_ONCE = 3;
/** When to ask again after a site didn't answer. After the last time the picture is left alone. */
const AGAIN = [10 * MINUTE, HOUR, DAY, DAY];
const SWITCH = "reader:keep-pictures"; // for each device, like sync
const SINCE = "pictures-since";

// ── Whether it may work now ──
/** Why no pictures are fetched now, or "" when they may be. */
export type Pause = "" | "unsupported" | "no-server" | "signed-out" | "offline" | "off" | "saving";
type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;
let supported = typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof caches !== "undefined";
let noServer = false;

export function keepsPictures(): boolean {
  try { return localStorage.getItem(SWITCH) !== "off"; } catch { return true; }
}

/** What someone asks for themselves is also fetched when the switch is off or the device saves data. */
export function pausedBy(asked = false): Pause {
  if (!supported) return "unsupported";
  if (noServer) return "no-server";
  if (!canOpenWorkspace()) return "signed-out";
  if (!isOnline()) return "offline";
  if (asked) return "";
  if (!keepsPictures()) return "off";
  return connection()?.saveData || /2g/.test(connection()?.effectiveType ?? "") ? "saving" : "";
}

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const usePicturePause = (asked = false): Pause => useSyncExternalStore(subscribe, () => pausedBy(asked), () => "");
export const useKeepsPictures = (): boolean => useSyncExternalStore(subscribe, keepsPictures, () => true);

export function setKeepsPictures(on: boolean): void {
  try { if (on) localStorage.removeItem(SWITCH); else localStorage.setItem(SWITCH, "off"); } catch { /* no storage: it stays on */ }
  changed();
  soon();
}

// ── The list of what is to be done ──
/** Items that were saved or opened: they count as read now, also when their pictures aren't kept. */
function noticed(ids: string[]): Promise<unknown> {
  const at = Date.now(), keeps = keepsPictures();
  return changeItems(ids, (r) => (keeps ? { here: [], not: [], ...r, at, todo: r?.todo ?? "auto" } : r && { ...r, at }));
}
/** Items the person asks for, also the pictures that couldn't be kept before. */
const asked = (at: number, r?: ItemPictures): ItemPictures => ({ at: Math.max(at, r?.at ?? 0), here: r?.here ?? [], not: [], todo: "asked" });

export async function keepOffline(id: string): Promise<void> {
  await changeItem(id, (r) => asked(Date.now(), r));
  await work();
}

/** Keeps the pictures of the whole library: of the items read last first, as far as there is room. */
export async function keepWholeLibrary(): Promise<void> {
  const read = new Map<string, number>();
  await db().docs.each((d) => { if (!d.deleted) read.set(d.id, Math.max(d.addedAt, d.openedAt)); });
  await changeItems([...read.keys()], (r, id) => asked(read.get(id)!, r));
  await work();
}

/** Leaves what is still to come. What is here stays, and an item's pictures come when it is opened again. */
export async function stopPictures(): Promise<void> {
  startOver();
  await leaveOlder(Infinity);
}

/** Removes every picture. An item's pictures come back when it is opened again. */
export async function forgetPictures(): Promise<void> {
  startOver();
  await db().meta.put({ key: SINCE, value: Date.now() });
  await removeAllPictures();
}

/** Items at which the server or the connection gave out. Others come first, should it be the item. */
const hard = new Set<string>();

async function nextItem(): Promise<[id: string, item: ItemPictures] | undefined> {
  const now = Date.now();
  return [...await itemPictures()].filter(([, r]) => r.todo && (r.wait ?? 0) <= now && !pausedBy(r.todo === "asked"))
    .sort(([x, a], [y, b]) => +hard.has(x) - +hard.has(y) || +(b.todo === "asked") - +(a.todo === "asked") || b.at - a.at)[0];
}

// ── Doing it ──
/** One go at the list. */
interface Run {
  /** The addresses there is a copy of with their bytes, and the most they may take together. */
  here: Map<string, number>;
  most: number;
  trash?: Set<string>;
  /** Pictures are stored one after the other, so that what is written down and the room that is left are right. */
  turn: Promise<unknown>;
  /** Pictures were removed meanwhile: what is still coming in isn't kept, and the next go starts with what is there then. */
  over: boolean;
}
/** Ends a go: the server or the connection isn't there, so the next picture wouldn't come either. */
class Stop extends Error {}

let run: Run | null = null, working: Promise<void> | null = null, failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const startOver = () => { if (run) run.over = true; };

/** Works through the list, in one tab at a time. What can't be done now is planned for later. */
export function work(): Promise<void> {
  clearTimeout(timer);
  working ??= go().catch(() => { failures++; }).then(() => { run = working = null; return planNext(); }).catch(() => {});
  return working;
}

async function go(): Promise<void> {
  if (!await nextItem()) return;
  await alone(async () => {
    const job = run = await start();
    for (let next = await nextItem(); next && !job.over; next = await nextItem()) {
      hard.add(next[0]);
      await keepItem(job, ...next);
      hard.delete(next[0]);
      failures = 0;
    }
  });
}

/** Another tab that is at it does the whole list. If that takes long, this one looks again later. */
async function alone(fn: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return fn();
  await navigator.locks.request(PICTURES, { signal: AbortSignal.timeout(MINUTE) }, fn);
}

let started = false;
function soon(wait = 1500): void {
  clearTimeout(timer);
  if (started) timer = setTimeout(() => void work(), wait);
}

/** The next look at the list: when a site may be asked again or, after the connection was lost, in a while. */
async function planNext(): Promise<void> {
  const due = [...(await itemPictures()).values()].filter((r) => r.todo && !pausedBy(r.todo === "asked")).map((r) => r.wait ?? 0);
  if (due.length) soon(Math.min(HOUR, failures ? MINUTE * 2 ** failures : Math.max(1000, Math.min(...due) - Date.now())));
}

async function start(): Promise<Run> {
  const cache = await caches.open(PICTURES).catch(() => { supported = false; changed(); throw new Stop(); });
  const written = new Map([...(await itemPictures()).values()].flatMap((r) => r.here)), here = new Map<string, number>();
  for (const { url } of await cache.keys()) {
    // One that was stored just before the page was closed, or that its article no longer shows, isn't written down.
    if (written.has(url)) here.set(url, written.get(url)!); else await cache.delete(url);
  }
  const { quota = Infinity, usage = 0 }: StorageEstimate = await navigator.storage?.estimate?.().catch(() => ({})) ?? {};
  const free = quota - usage, more = free < 2 * SPARE ? free - SPARE : free / 2;
  return { here, most: Math.min(MOST, quota / 4, total(here) + more), turn: Promise.resolve(), over: false };
}
const total = (here: Map<string, number>) => [...here.values()].reduce((sum, bytes) => sum + bytes, 0);

async function keepItem(job: Run, id: string, was: ItemPictures): Promise<void> {
  const doc = await getDoc(id);
  if (!doc) { await changeItem(id, (r) => (r?.here.length ? done(r) : null)); return; } // in the Trash, or gone
  const all = picturesOf(doc), shown = new Set(all), refused = new Set(was.not);
  // The article may have changed, and the browser may have cleared its caches.
  const now = await changeItem(id, (r) => r && { ...r, here: r.here.filter(([url]) => shown.has(url) && job.here.has(url)) });
  const here = new Set(now?.here.map(([url]) => url)), stopped = () => job.over || !!pausedBy(was.todo === "asked");
  let late = false, full = "" as Full;
  await fewAtATime(all.filter((url) => !here.has(url) && !refused.has(url)), async (url) => {
    if (full || stopped()) return;
    const got = job.here.get(url) ?? await bring(job, url); // another item may show it too
    if (got === "later") late = true;
    else if (got === "never") refused.add(url);
    else {
      const stored = job.turn.then(() => store(job, id, url, got));
      job.turn = stored.catch(() => {});
      full ||= await stored;
    }
  });
  if (stopped()) return;
  const tries = (was.tries ?? 0) + 1;
  await changeItem(id, (r) => {
    if (!r || r.todo !== was.todo) return undefined; // the person asked for it meanwhile: once more
    if (late && !full && tries <= AGAIN.length) return { ...r, not: [...refused], tries, wait: Date.now() + AGAIN[tries - 1] };
    const has = new Set(r.here.map(([url]) => url));
    return { ...done(r), not: late && !full ? all.filter((url) => !has.has(url)) : [...refused] };
  });
  if (full === "all") await leaveOlder(was.at);
}

async function fewAtATime(list: string[], fn: (url: string) => Promise<void>): Promise<void> {
  const left = [...list];
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, async () => { for (let url = left.shift(); url; url = left.shift()) await fn(url); }));
}

const PICTURE = /^image\/(jpeg|png|gif|webp|avif)$/;
/** One picture from our own server. "never": it can't be kept. "later": its site didn't answer now. */
async function bring(job: Run, url: string): Promise<Blob | "never" | "later"> {
  const stop = () => { throw new Stop(); };
  for (let i = 0; i < 10 && !job.over; i++) {
    const res = await apiFetch(`/api/picture?url=${encodeURIComponent(url)}`, { headers: { "x-paperdesk": "1" }, priority: "low", signal: AbortSignal.timeout(MINUTE) }).catch(stop);
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), says = type === "application/json";
    if (res.ok && PICTURE.test(type)) return res.blob().catch(stop);
    void res.body?.cancel().catch(() => {});
    if (res.status === 429) { // too many for now
      await new Promise((ok) => setTimeout(ok, Math.min(120, Number(res.headers.get("retry-after")) || 5) * 1000));
      continue;
    }
    // A host without Paperdesk's server says there is no such page, or answers with the app itself.
    if (says ? res.status === 403 || res.status === 404 : res.status < 500) { noServer = true; changed(); stop(); }
    if (!says || res.status === 401) stop();
    return res.status >= 500 ? "later" : "never";
  }
  return stop();
}

/** What is full: nothing, what one item may take, or everything. */
type Full = "" | "item" | "all";

/** Stores a picture and writes it down. It is given as its bytes alone when it is here already. */
async function store(job: Run, id: string, url: string, got: Blob | number): Promise<Full> {
  if (job.over) return "";
  const cache = await caches.open(PICTURES), bytes = typeof got === "number" ? got : got.size, isNew = typeof got !== "number" && !job.here.has(url);
  if (isNew) {
    const full = await makeRoom(job, id, bytes);
    if (full) return full;
    try { await cache.put(url, new Response(got, { headers: { "content-type": got.type, "content-length": String(bytes) } })); }
    catch (e) { if (isQuotaError(e)) return "all"; throw e; }
    job.here.set(url, bytes);
  }
  const item = await changeItem(id, (r) => r && { ...r, here: [...r.here.filter(([x]) => x !== url), [url, bytes]] });
  if (item && !job.over) { if (isNew) tell(url); }
  else { startOver(); if (isNew) await cache.delete(url); } // they were removed while this one came in
  return "";
}

/** Makes room: the pictures of items in the Trash go first, then of those read longer ago than this one. */
async function makeRoom(job: Run, id: string, bytes: number): Promise<Full> {
  const fits = () => total(job.here) + bytes <= job.most;
  if (fits()) return "";
  const all = await itemPictures(), mine = all.get(id);
  // One item with a very great many pictures doesn't push out all the others.
  if (sumUp(mine ? [mine] : []).bytes + bytes > job.most / 2) return "item";
  if (!job.trash) { const trash = job.trash = new Set<string>(); await db().docs.each((d) => { if (d.deleted) trash.add(d.id); }); }
  const { trash } = job;
  const older = [...all].filter(([other, r]) => other !== id && r.here.length && (trash.has(other) || r.at < (mine?.at ?? 0)))
    .sort(([a, x], [b, y]) => +trash.has(b) - +trash.has(a) || x.at - y.at);
  for (const [other] of older) {
    for (const url of await removePictures([other])) job.here.delete(url);
    if (fits()) return "";
  }
  return "all";
}

/** There was no room for an item, so there is none for those read longer ago either. */
async function leaveOlder(at: number): Promise<void> {
  await changeItems([...await itemPictures()].filter(([, r]) => r.todo && r.at <= at).map(([id]) => id), (r) => r && done(r));
}

/** The device is full and the library itself has something to save: the older half of the pictures makes room, and no more are fetched. */
async function giveUpRoom(): Promise<void> {
  await stopPictures();
  const all = [...await itemPictures()].filter(([, r]) => r.here.length).sort(([, a], [, b]) => a.at - b.at);
  const half = sumUp(all.map(([, r]) => r)).bytes / 2, going: string[] = [];
  let bytes = 0;
  for (const [id, r] of all) {
    if (bytes >= half) break;
    going.push(id);
    bytes += sumUp([r]).bytes;
  }
  await removePictures(going);
}

// ── When it works ──
function openItem(): string {
  try { return decodeURIComponent(/^#\/read\/([^/?]+)/.exec(location.hash)?.[1] ?? ""); } catch { return ""; }
}

/** Keeps the pictures of items that are saved or opened from now on, whichever tab or device they come from. */
export function startPictures(): void {
  if (started || !supported) return;
  started = true;
  const again = () => { failures = 0; noServer = false; changed(); soon(); };
  const opened = () => { const id = openItem(); if (id) void noticed([id]).then(() => soon()).catch(() => {}); };
  window.addEventListener("hashchange", opened);
  window.addEventListener("online", again);
  window.addEventListener("offline", changed);
  window.addEventListener("storage", (e) => { if (e.key === SWITCH || e.key === null) again(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") soon(); });
  connection()?.addEventListener("change", again);
  subscribeApi(again);
  onRemoved(startOver);
  onStorageFull(() => void giveUpRoom().catch(() => {}));
  opened();
  void watchLibrary().catch(() => {});
}

/** Items added since pictures are kept on this device: here, in another tab or on another device. */
async function watchLibrary(): Promise<void> {
  await tidyPictures();
  if (!await db().meta.get(SINCE)) await db().meta.put({ key: SINCE, value: Date.now() });
  const seen = new Set((await itemPictures()).keys());
  const added = async () => db().docs.where("addedAt").above((await db().meta.get(SINCE))?.value as number).primaryKeys();
  liveQuery(added).subscribe({
    next: (ids) => {
      const news = ids.filter((id) => !seen.has(id));
      if (!news.length || !keepsPictures()) return;
      news.forEach((id) => seen.add(id));
      void noticed(news).then(() => soon()).catch(() => {});
    },
    error: () => {}, // the library itself says what is wrong
  });
  soon(4000);
}
