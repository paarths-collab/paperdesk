// Taking in what waits in the server's letter box (worker/inbox): newsletters, and things sent from other apps.
// Each kind of letter has a part of the app that understands it; that part is loaded only when such a letter is
// there. A letter leaves the server only once this device has it, and, with sync on, once it has been passed on.
import { useSyncExternalStore } from "react";
import { syncChoice, syncNow } from "./autoSync";
import { db } from "./db";
import { apiFetch, canOpenWorkspace } from "./workspace";

export interface Letter {
  id: string;
  kind: "mail" | "in";
  /** The address or key it came through. */
  door: string;
  sender: string;
  received: number;
  size: number;
  meta: Record<string, unknown>;
}
/**
 * Puts one letter into the library. Use the letter's id in the ids of what you save: two devices that take in the
 * same letter at the same moment then make the same rows, and sync joins them.
 */
export type TakeIn = (letter: Letter, bytes: Uint8Array) => Promise<void>;

const readers = new Map<Letter["kind"], () => Promise<TakeIn>>();
/** Says which part of the app understands a kind of letter. */
export const understands = (kind: Letter["kind"], load: () => Promise<TakeIn>): void => { readers.set(kind, load); };

// ── What the screens show ──

export interface InboxState {
  /** The server has a letter box (null = not asked yet). */
  available: boolean | null;
  busy: boolean;
  /** Letters this device couldn't read. They stay on the server for 30 days. */
  stuck: number;
  error: string;
  last: number;
}
let state: InboxState = { available: null, busy: false, stuck: 0, error: "", last: 0 };
const watchers = new Set<() => void>(), arrivals = new Set<(letters: Letter[]) => void>();
const show = (patch: Partial<InboxState>) => { state = { ...state, ...patch }; watchers.forEach((f) => f()); };
export const useInbox = (): InboxState => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, () => state, () => state);
/** Told after letters have been taken in on this device ("3 letters arrived"). */
export const onArrived = (f: (letters: Letter[]) => void): (() => void) => { arrivals.add(f); return () => { arrivals.delete(f); }; };

// ── Taking letters in ──

const HAVE = "inbox:have", TRIES = "inbox:tries", MAX_TRIES = 3;
const remember = async <T,>(key: string, none: T): Promise<T> => ((await db().meta.get(key))?.value as T | undefined) ?? none;

async function ask(path: string, init?: RequestInit): Promise<Response> {
  const r = await apiFetch(path, { ...init, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? "Sign in again to get your letters." : "Couldn't get your letters. Paperdesk will try again."), { status: r.status });
  return r;
}

async function bytesOf(letter: Letter): Promise<Uint8Array> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (let part = 0, parts = 1; part < parts; part++) {
    const r = await ask(`/api/inbox/${letter.id}?part=${part}`);
    parts = Number(r.headers.get("x-parts")) || 1;
    const piece = new Uint8Array(await r.arrayBuffer());
    pieces.push(piece);
    size += piece.length;
  }
  if (size !== letter.size) throw new Error("A letter arrived incomplete. Paperdesk will try again.");
  if (pieces.length === 1) return pieces[0];
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  return all;
}

/** Tells the server which letters it may forget: those that are safe on this device and, with sync on, passed on. */
async function handOver(): Promise<void> {
  const ids = await remember<string[]>(HAVE, []);
  if (!ids.length) return;
  if (syncChoice()) {
    await syncNow();
    // Still something to send (offline, or an error): keep the server's copy until the next time.
    if (await db().outbox.count()) return;
  }
  for (let i = 0; i < ids.length; i += 100) await ask("/api/inbox/taken", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: ids.slice(i, i + 100) }) });
  await db().transaction("rw", db().meta, async () => {
    const now = await remember<string[]>(HAVE, []);
    await db().meta.put({ key: HAVE, value: now.filter((id) => !ids.includes(id)) });
  });
}

async function empty(): Promise<Letter[]> {
  const box = (await (await ask("/api/inbox")).json()) as { available?: boolean; doors?: number; letters?: Letter[] };
  note({ at: Date.now(), doors: box.doors ?? 0 });
  show({ available: !!box.available });
  if (!box.available) return [];
  const have = new Set(await remember<string[]>(HAVE, [])), tries = await remember<Record<string, number>>(TRIES, {});
  const letters = (box.letters ?? []).filter((l) => !have.has(l.id)), came: Letter[] = [];
  let stuck = 0, failed: unknown;
  for (const letter of letters) {
    const load = readers.get(letter.kind);
    // A kind this version doesn't know waits for a newer one; one that failed three times waits for a newer reader.
    if (!load || (tries[letter.id] ?? 0) >= MAX_TRIES) { stuck++; continue; }
    const bytes = await bytesOf(letter); // no connection: stop here, nothing is lost
    // The try is written down before the letter is read: one whose reading never ends (the page is then closed) is
    // not read again for ever.
    tries[letter.id] = (tries[letter.id] ?? 0) + 1;
    await db().meta.put({ key: TRIES, value: tries });
    try {
      await (await load())(letter, bytes);
      came.push(letter);
      have.add(letter.id);
      delete tries[letter.id];
    } catch (e) { failed = e; if (tries[letter.id] >= MAX_TRIES) stuck++; }
    // Kept after every letter: closing the page in the middle must not make a second copy.
    await db().meta.bulkPut([{ key: HAVE, value: [...have] }, { key: TRIES, value: Object.fromEntries(Object.entries(tries).filter(([id]) => letters.some((l) => l.id === id))) }]);
  }
  show({ stuck, error: failed && !came.length ? "A letter couldn't be read. Paperdesk will try again." : "" });
  if (came.length) arrivals.forEach((f) => f(came));
  await handOver();
  return came;
}

/** Looks into the letter box now. Only one tab does it at a time; the others get an empty answer. */
export async function emptyInbox(): Promise<Letter[]> {
  if (!canOpenWorkspace() || state.busy) return [];
  show({ busy: true });
  try {
    const came = navigator.locks ? await navigator.locks.request("reader-inbox", { ifAvailable: true }, (lock) => (lock ? empty() : [])) : await empty();
    show({ last: Date.now() });
    return came;
  } catch (e) {
    // A server from before there was a letter box answers 404.
    if ((e as { status?: number }).status === 404) { note({ at: Date.now(), doors: 0 }); show({ available: false, error: "" }); }
    else show({ error: e instanceof Error && !(e instanceof TypeError) && e.name !== "TimeoutError" ? e.message : "Offline or server unavailable. Paperdesk will try again." });
    return [];
  } finally { show({ busy: false }); }
}

// ── When to look ──

const NOTE = "reader:inbox", SOON = 5 * 60_000, RARELY = 24 * 3600_000;
const note = (n: { at: number; doors: number }) => { try { localStorage.setItem(NOTE, JSON.stringify(n)); } catch { /* asked again next time */ } };
/** Somebody without an address or key has nothing to wait for: then the box is looked into only once a day. */
export function isTime(now = Date.now()): boolean {
  try {
    const n = JSON.parse(localStorage.getItem(NOTE) ?? "null") as { at: number; doors: number } | null;
    return !n || n.at > now || now - n.at >= (n.doors ? SOON : RARELY);
  } catch { return true; }
}
/** After an address or key was made here: look soon, and regularly from now on. */
export const expectLetters = (): Promise<Letter[]> => { note({ at: 0, doors: 1 }); return emptyInbox(); };

let started = false;
export function startInbox(): void {
  if (started || !readers.size) return;
  started = true;
  const look = () => { if (document.visibilityState !== "hidden" && navigator.onLine !== false && isTime()) void emptyInbox(); };
  setTimeout(look, 5000);
  setInterval(look, SOON);
  window.addEventListener("focus", look);
  window.addEventListener("online", look);
  document.addEventListener("visibilitychange", look);
}
