// The way to the search: it is asked here, and answers from a worker. Where a browser has no workers, or won't start
// this one, the same code runs in the page, in small steps.
import { db } from "../db";
import type { Answers, Ask } from "./engine";
import { itemRow } from "./rows";
import type { Found, Hint, Names, Overview, Question } from "./types";

export * from "./types";
export type { Piece } from "./snippet";

interface Waiting { ask: Ask; tell: (value: never) => void; done: () => void; fail: (e: Error) => void; signal: AbortSignal }
const waiting = new Map<number, Waiting>();
let worker: Worker | null = null, noWorker = typeof Worker === "undefined", last = 0;

function start(): Worker | null {
  if (worker || noWorker) return worker;
  try {
    worker = new Worker(new URL("./find.worker.ts", import.meta.url), { type: "module" });
  } catch {
    noWorker = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<{ id: number; value?: never; done?: true; error?: string }>) => {
    const w = waiting.get(data.id);
    if (!w) return;
    if (!data.done) { w.tell(data.value as never); return; }
    waiting.delete(data.id);
    if (data.error) w.fail(new Error(data.error)); else w.done();
  };
  worker.onerror = (e) => { // it can't start here: everything that was asked is answered in the page
    e.preventDefault();
    noWorker = true;
    end();
    for (const [id, w] of [...waiting]) { waiting.delete(id); void here(w); }
  };
  return worker;
}
async function here({ ask, tell, done, fail, signal }: Waiting): Promise<void> {
  try {
    const { answer } = await import("./engine");
    if (!signal.aborted) await answer(ask, (value) => { if (!signal.aborted) tell(value as never); }, signal);
    done();
  } catch (e) { fail(e as Error); }
}

/** Asks. `tell` hears every answer until the signal says stop; done when there is nothing more to hear. */
function post<K extends keyof Answers>(ask: Ask & { to: K }, tell: (value: Answers[K]) => void, signal: AbortSignal): Promise<void> {
  return new Promise((done, fail) => {
    if (signal.aborted) { done(); return; }
    const to = start(), w: Waiting = { ask, tell, done, fail, signal };
    if (!to) { void here(w); return; }
    const id = ++last;
    waiting.set(id, w);
    signal.addEventListener("abort", () => { if (waiting.delete(id)) { worker?.postMessage({ id }); done(); } }, { once: true });
    to.postMessage({ id, ask });
  });
}
async function once<K extends keyof Answers>(ask: Ask & { to: K }, signal = new AbortController().signal): Promise<Answers[K]> {
  let value: Answers[K] | undefined;
  await post(ask, (v) => { value = v; }, signal);
  if (value === undefined) throw new DOMException("Stopped", "AbortError");
  return value;
}

/** Looks for the words everywhere. `tell` is called with everything found so far, the last time with `done`. */
export const find = (question: Question, tell: (found: Found) => void, signal: AbortSignal): Promise<void> => post({ to: "search", question }, tell, signal);
/** Other searches to try when this one found nothing. */
export const findHints = (question: Question, signal: AbortSignal): Promise<Hint[]> => once({ to: "hints", question }, signal);
/** What there is to look around in. */
export const findOverview = (): Promise<Overview> => once({ to: "overview" });
/** The names of everything that can be opened. */
export const findNames = (): Promise<Names> => once({ to: "names" });
const LATELY = 12;
/** The items that were opened last. They are wanted at once, so they are read here: the names of everything take a moment. */
export async function findLately(): Promise<Names["items"]> {
  const d = db(), places = await d.positions.orderBy("updatedAt").reverse().filter((p) => !!p.openedAt).limit(LATELY).toArray();
  const rows = await d.docs.bulkGet(places.map((p) => p.docId));
  return rows.flatMap((row, i) => {
    if (!row || row.deleted) return [];
    const { id, title, author, kind } = itemRow(row);
    return [{ id, title, author, kind, openedAt: places[i].openedAt! }];
  });
}

// What was read stays at hand while something that searches is open, and is let go of a little after the last one closed.
const LINGER = 30_000;
let users = 0, timer: ReturnType<typeof setTimeout> | undefined;
function end(): void {
  worker?.terminate();
  worker = null;
}
function letGo(): void {
  if (waiting.size) { timer = setTimeout(letGo, LINGER); return; }
  end();
  if (noWorker) void import("./engine").then((e) => e.forget());
}
/** Says that something that searches is open. Call what it returns when it closes. `ahead` reads every text now, so
 *  that the first search has them at hand. */
export function holdSearch(ahead = true): () => void {
  const stop = new AbortController();
  users++;
  clearTimeout(timer);
  if (ahead) post({ to: "warm" }, () => {}, stop.signal).catch(() => {}); // a search says what is wrong
  return () => {
    if (stop.signal.aborted) return;
    stop.abort();
    if (--users === 0) timer = setTimeout(letGo, LINGER);
  };
}
