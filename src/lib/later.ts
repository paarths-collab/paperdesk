// Getting the text of links that were brought in without it: one when it is opened, or many slowly, one at a time and
// never fast at any one site, while the app is open. What can't be got keeps its link and a plain reason.
import { isLater } from "./bring/lists/mark";
import { highlightsFor } from "./bring/lists/place";
import { PAPER, WAITING } from "./bring/lists/store";
import type { Mark, Paper } from "./bring/lists/types";
import { db } from "./db";
import { extractArticle } from "./extract";
import { fetchPage } from "./extract/fetch";
import { getDoc, putHighlights, saveDoc, write } from "./repo";
import { getKept, keep, keptId, removeKept } from "./study";
import type { Doc, ExtractResult } from "./types";

export const FAILED = "later-failed";
/** Between two requests to one site, and between any two. */
const SITE_GAP = 8000, GAP = 1500, REST = 10 * 60_000;
const QUEUE = "laterQueue";

/** Puts the text into a waiting item. Its own title, tags and folder stay; highlights that waited find their places. */
export async function fillIn(id: string, result: ExtractResult): Promise<Doc> {
  const doc = await getDoc(id);
  if (!doc) throw new Error("That item isn’t in your library any more.");
  if (!isLater(doc)) return doc;
  if (!result.text.trim()) throw new Error("No text was found there.");
  const saved = await saveDoc({
    ...result, id, kind: doc.kind, url: doc.url, sourceKey: doc.sourceKey, folderId: doc.folderId, tags: doc.tags, genre: doc.genre,
    title: doc.userSet.title ? doc.title : result.title || doc.title, author: doc.author || result.author, published: result.published || doc.published,
    userSet: doc.userSet, summary: doc.userSet.summary ? doc.summary : doc.summary || "",
  });
  const waiting = await getKept<Mark[]>(id, WAITING);
  if (waiting) {
    const { found, left } = highlightsFor(saved, waiting.data);
    if (found.length) await putHighlights(found);
    if (left.length) await keep(id, WAITING, "", left);
    else await removeKept(keptId(id, WAITING));
  }
  await removeKept(keptId(id, FAILED));
  return saved;
}

/** The addresses a paper's full text may be open at. Only a page with a whole article's worth of words is taken. */
const openCopies = (p: Paper, url: string) => [p.arxiv && `https://arxiv.org/html/${p.arxiv}`, p.doi && `https://doi.org/${p.doi}`, url].filter((u, i, all): u is string => !!u && all.indexOf(u) === i);
const WHOLE = 900;
export const NO_OPEN_COPY = "No open copy of the whole paper was found.";

/** Gets one item's text, or throws with the reason in plain words. */
export async function getText(id: string, signal?: AbortSignal): Promise<Doc> {
  const doc = await getDoc(id);
  if (!doc) throw new Error("That item isn’t in your library any more.");
  if (!isLater(doc)) return doc;
  const paper = (await getKept<Paper>(id, PAPER))?.data;
  if (!doc.url && !paper) throw new Error("There is no address to get it from.");
  let why: unknown;
  for (const url of paper ? openCopies(paper, doc.url) : [doc.url]) {
    try {
      const page = await fetchPage(url, { signal });
      const result = await extractArticle(page.html, page.url);
      if (paper && (result.previewOnly || result.words < WHOLE)) continue;
      return await fillIn(id, result);
    } catch (e) {
      if (signal?.aborted) throw e;
      why = e;
    }
  }
  if (paper) throw new Error(NO_OPEN_COPY);
  throw why;
}

// ── Many, slowly ──
export interface Queue { ids: string[]; paused: boolean; got: number; failed: number }
export type Holding = "" | "offline" | "mobile" | "server" | "resting";
const EMPTY: Queue = { ids: [], paused: false, got: 0, failed: 0 };

export const readQueue = async (): Promise<Queue> => ((await db().meta.get(QUEUE))?.value as Queue | undefined) ?? EMPTY;
const keepQueue = (q: Queue) => write((d) => d.meta.put({ key: QUEUE, value: q }));
async function change(edit: (q: Queue) => Queue): Promise<Queue> {
  const next = edit(await readQueue());
  await keepQueue(next);
  return next;
}

let holding: Holding = "";
const heard = new Set<() => void>();
export const holdingNow = () => holding;
export function onHolding(f: () => void) { heard.add(f); return () => { heard.delete(f); }; }
const hold = (h: Holding) => { if (h !== holding) { holding = h; heard.forEach((f) => f()); } };

export async function addToQueue(ids: string[]): Promise<void> {
  await change((q) => (q.ids.length ? { ...q, paused: false, ids: [...new Set([...q.ids, ...ids])] } : { ids, paused: false, got: 0, failed: 0 }));
  void run();
}
export async function pauseQueue(paused: boolean): Promise<void> {
  await change((q) => ({ ...q, paused }));
  if (paused) going?.abort(); else void run();
}
export async function stopQueue(): Promise<void> {
  await change(() => EMPTY);
  going?.abort();
  hold("");
}

/** Wi-Fi only, where the browser can tell. */
function waitFor(): Holding {
  if (!navigator.onLine) return "offline";
  const line = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection;
  return line?.type === "cellular" || line?.saveData ? "mobile" : "";
}

const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
let going: AbortController | null = null;
const pause = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  if (signal.aborted) return done();
  const t = setTimeout(done, ms);
  signal.addEventListener("abort", () => { clearTimeout(t); done(); }, { once: true });
});

async function work(signal: AbortSignal, gaps: { site: number; any: number; look: number }): Promise<void> {
  const free = new Map<string, number>();
  for (;;) {
    const q = await readQueue();
    if (signal.aborted || q.paused || !q.ids.length) return;
    const wait = waitFor();
    if (wait) { hold(wait); await pause(gaps.look, signal); continue; }
    // The first one whose site may be asked again. Looking a little way down the list is enough.
    const ahead = q.ids.slice(0, 100), docs = await db().docs.bulkGet(ahead);
    const gone = ahead.filter((_, i) => !docs[i] || docs[i].deleted || !isLater(docs[i]));
    if (gone.length) { await change((now) => ({ ...now, ids: now.ids.filter((x) => !gone.includes(x)) })); continue; }
    const now = Date.now(), next = docs.find((d) => (free.get(siteOf(d!.url)) ?? 0) <= now);
    if (!next) {
      const soonest = Math.min(...docs.map((d) => free.get(siteOf(d!.url))!));
      hold(soonest - now > gaps.site ? "resting" : "");
      await pause(Math.min(soonest - now, gaps.look), signal);
      continue;
    }
    hold("");
    const site = siteOf(next.url);
    let failed = "";
    try { await getText(next.id, signal); } catch (e) {
      if (signal.aborted) return;
      const error = e as Error & { code?: string };
      const asked = /pause of about (\d+) minute/.exec(error.message);
      // The site asked to be left alone, or the server can't be reached: the item keeps its turn.
      if (asked) { free.set(site, Date.now() + Math.min(REST * 6, Number(asked[1]) * 60_000)); continue; }
      if (error.code === "no-server" || (error.code === "network" && !navigator.onLine)) { hold("server"); await pause(gaps.look, signal); continue; }
      failed = error.message || "It couldn’t be fetched.";
      await keep(next.id, FAILED, "", { why: failed, at: Date.now() });
    }
    free.set(site, Date.now() + gaps.site);
    await change((n) => ({ ...n, ids: n.ids.filter((x) => x !== next.id), got: n.got + (failed ? 0 : 1), failed: n.failed + (failed ? 1 : 0) }));
    await pause(gaps.any, signal);
  }
}

let running: Promise<void> | null = null;
/** Carries on with the list, if there is one. Only one tab of the app does so. */
export function run(gaps = { site: SITE_GAP, any: GAP, look: 15_000 }): Promise<void> {
  running ??= (async () => {
    const mine = (going = new AbortController());
    try {
      const only = () => work(mine.signal, gaps);
      if (navigator.locks) await navigator.locks.request("paperdesk-later", { ifAvailable: true }, async (lock) => { if (lock) await only(); });
      else await only();
    } finally {
      running = null;
      going = null;
      hold("");
    }
  })().then(async () => {
    // Asked again while it was stopping.
    const q = await readQueue().catch(() => EMPTY);
    if (q.ids.length && !q.paused && !document.hidden) setTimeout(() => void run(gaps), gaps.look);
  });
  return running;
}
