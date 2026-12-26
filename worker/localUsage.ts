import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { AiHttpError } from "./aiErrors";

type Kind = "quick" | "deeper" | "web" | "voice" | "speech";
/** "speech" (the paid voice) is only there once it has been used. */
type Counts = Record<Exclude<Kind, "speech">, number> & { speech?: number };
const kinds: Kind[] = ["quick", "deeper", "web", "voice", "speech"];
const empty = (): Counts => ({ quick: 0, deeper: 0, web: 0, voice: 0 });
const unavailable = () => new AiHttpError("server", "Paperdesk couldn't read or save its AI usage file. No paid request was sent. Check the usage data folder (.reader-data) and restart Paperdesk.");
const locked = (path: string) => new AiHttpError("server", `Paperdesk's AI usage file is locked by ${basename(path)}. No paid request was sent. If no Paperdesk server is running, delete that lock file (it is also cleared automatically after ${STALE_LOCK_MS / 1000} seconds) and try again.`);

/** A lock file older than this is from a crashed or killed server (a claim takes milliseconds). */
export const STALE_LOCK_MS = 30_000;

async function read(path: string, day: string): Promise<Counts> {
  let text: string;
  try { text = await readFile(path, "utf8"); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return empty(); throw e; }
  const data = JSON.parse(text);
  if (!data || typeof data !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(data.day) || !data.counts || typeof data.counts !== "object" || Array.isArray(data.counts)) throw unavailable();
  // A kind that was never written (an older file without "voice") is 0; anything else must be a non-negative integer.
  const counts = empty();
  for (const k of kinds) {
    const v = data.counts[k];
    if (v === undefined) continue;
    if (!Number.isSafeInteger(v) || v < 0) throw unavailable();
    counts[k] = v;
  }
  return data.day === day ? counts : empty();
}

/** Takes the exclusive lock. A lock file older than STALE_LOCK_MS (by mtime) is reclaimed once. */
async function acquire(lockPath: string) {
  for (let attempt = 0; ; attempt++) {
    try { return await open(lockPath, "wx", 0o600); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (attempt > 0) throw locked(lockPath);
      const before = await stat(lockPath).catch(() => null);
      if (before && Date.now() - before.mtimeMs <= STALE_LOCK_MS) throw locked(lockPath);
      if (before) {
        const now = await stat(lockPath).catch(() => null);
        if (now && now.ino === before.ino && now.mtimeMs === before.mtimeMs) await rm(lockPath, { force: true });
      }
    }
  }
}

// Serialize within a process; the exclusive lock also prevents two local servers spending
// the same allowance. A fresh lock fails closed; one left by a crash is reclaimed after STALE_LOCK_MS.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(path: string, work: () => Promise<T>): Promise<T> {
  const result = (queues.get(path) || Promise.resolve()).catch(() => {}).then(work);
  queues.set(path, result);
  void result.finally(() => { if (queues.get(path) === result) queues.delete(path); }).catch(() => {});
  return result;
}

export function takeLocalUsage(path: string, kind: Kind, limit: number, now = Date.now()): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  return updateLocalFile(path, async () => {
    const counts = await read(path, day);
    const used = counts[kind] ?? 0;
    if (used >= limit) return { result: -1 };
    counts[kind] = used + 1;
    return { result: used + 1, data: { day, counts } };
  });
}

export function updateLocalFile<T>(path: string, update: () => Promise<{ result: T; data?: unknown }>): Promise<T> {
  return serial(path, async () => {
    const lockPath = `${path}.lock`;
    const temp = `${path}.${randomUUID()}.tmp`;
    let lock;
    try {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      lock = await acquire(lockPath);
      const { data, result } = await update();
      if (data === undefined) return result;
      const file = await open(temp, "wx", 0o600);
      try { await file.writeFile(JSON.stringify(data)); await file.sync(); }
      finally { await file.close(); }
      await rename(temp, path);
      return result;
    } catch (e) { throw e instanceof AiHttpError ? e : unavailable(); }
    finally {
      await rm(temp, { force: true }).catch(() => {});
      if (lock) { await lock.close(); await rm(lockPath, { force: true }); }
    }
  });
}

export async function readLocalUsage(path: string, now = Date.now()): Promise<Counts> {
  try { return await read(path, new Date(now).toISOString().slice(0, 10)); }
  catch { throw unavailable(); }
}

/** Waits (up to `timeoutMs`) for usage claims already in progress, so a shutdown doesn't stop mid-write. */
export async function drainUsage(timeoutMs = 3000): Promise<void> {
  const pending = [...queues.values()];
  if (!pending.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled(pending), new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); })]);
  clearTimeout(timer);
}
