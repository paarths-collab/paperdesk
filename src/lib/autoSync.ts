import { useSyncExternalStore } from "react";
import { db, onLocalWrite } from "./db";
import { isOnline } from "./online";
import { synchronize, type Transport } from "./syncEngine";
import { apiFetch, canOpenWorkspace, subscribeApi } from "./workspace";

const ENABLED = "reader:sync-enabled";
const LAST = "reader:last-sync";
const POLL = 20_000;
type Status = { enabled: boolean; busy: boolean; last: number; error: string; warning: string };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function stored(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
let state: Status = { enabled: stored(ENABLED) === "1", last: Number(stored(LAST)) || 0, busy: false, error: "", warning: "" };
function update(patch: Partial<Status>) {
  state = { ...state, ...patch };
  listeners.forEach(fn => fn());
}
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => state, () => state);
let active: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false, pending = false, failures = 0;
const visible = () => document.visibilityState !== "hidden";
function schedule(delay = 0) {
  if (!started || !state.enabled || !canOpenWorkspace()) return;
  clearTimeout(timer);
  if (active) { pending = true; return; }
  timer = setTimeout(() => void syncNow(), delay);
}

/** What was chosen on this device: on, off, or nothing yet (null). */
export const syncChoice = (): boolean | null => { const s = stored(ENABLED); return s === null ? null : s === "1"; };
export function setAutoSync(enabled: boolean) {
  try { localStorage.setItem(ENABLED, enabled ? "1" : "0"); }
  catch { update({ error: "Allow browser storage to remember this setting." }); return; }
  refresh();
}
function refresh() {
  clearTimeout(timer);
  active?.abort();
  pending = false;
  failures = 0;
  update({ enabled: stored(ENABLED) === "1", error: "", warning: "" });
  if (state.enabled) schedule();
}

export async function syncNow() {
  if (!started || !state.enabled || !canOpenWorkspace()) return;
  if (active) { pending = true; return; }
  clearTimeout(timer);
  const controller = new AbortController();
  active = controller;
  update({ busy: true, error: "" });
  const send: Transport = async request => {
    controller.signal.throwIfAborted();
    const response = await apiFetch("/api/sync", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
      redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
    });
    const data = await response.json().catch(() => null);
    controller.signal.throwIfAborted();
    if (!response.ok || !data) throw new Error(response.status === 401 ? "Sign in again to sync this device."
      : typeof data?.error === "string" ? data.error : "Check the connection to your sync server.");
    return data;
  };
  try {
    const run = () => synchronize(db(), send);
    const result = navigator.locks
      ? await navigator.locks.request("reader-library-sync", { signal: controller.signal }, run)
      : await run();
    if (controller.signal.aborted) return;
    const named = (names: string[]) => names.map((t) => `“${t}”`).join(", ");
    const warning = result.kept ? `${named(result.kept)} ${result.kept.length === 1 ? "was" : "were"} deleted for good on one device but restored or changed on another, so ${result.kept.length === 1 ? "it was" : "they were"} kept.`
      : result.recovered ? `What you wrote on something deleted for good was kept in Notes: ${named(result.recovered)}.`
      : result.conflicts ? "Concurrent edits were kept in Recovery on this device." : state.warning;
    if (result.skipped) {
      update({ warning });
      throw new Error(`${result.skipped} item(s) could not be uploaded. Check their size and export a backup. Other changes synced.`);
    }
    const last = Date.now();
    localStorage.setItem(LAST, String(last));
    failures = 0;
    update({ last, warning });
  } catch (e) {
    if (!controller.signal.aborted) {
      failures++;
      // Without a connection nothing is wrong. It goes on by itself when there is one.
      if (isOnline()) update({ error: e instanceof Error && !(e instanceof TypeError) ? e.message : "Offline or server unavailable. Paperdesk will retry." });
    }
  } finally {
    active = undefined;
    update({ busy: false });
    if (pending || visible()) schedule(pending ? 500 : Math.min(120_000, POLL * 2 ** Math.min(failures, 3)));
    pending = false;
  }
}

/** Brings in what the other devices did before something is decided that can't be undone. Gives up after a while. */
export async function syncFirst(wait = 8000): Promise<void> {
  if (!started || !state.enabled || !isOnline()) return;
  const done = (async () => {
    // A sync already on its way may have asked before the other device sent.
    while (active) await new Promise((r) => setTimeout(r, 100));
    await syncNow();
  })();
  await Promise.race([done, new Promise((r) => setTimeout(r, wait))]);
}

export function startAutoSync() {
  if (started) return;
  started = true;
  onLocalWrite(() => schedule(900));
  subscribeApi(refresh);
  window.addEventListener("storage", e => {
    if (e.key === ENABLED || e.key === null) refresh();
    if (e.key === LAST) update({ last: Number(e.newValue) || 0 });
  });
  window.addEventListener("online", () => schedule());
  window.addEventListener("focus", () => schedule());
  document.addEventListener("visibilitychange", () => schedule());
  schedule();
}
