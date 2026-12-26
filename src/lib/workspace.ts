import { useSyncExternalStore } from "react";
import { isOnline } from "./online";

export function isLocalReader() {
  return typeof location === "undefined" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

const LOGOUT = "paperdesk:logout";
const listeners = new Set<() => void>();
let expires = 0;
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Opened by the server's last answer: it is asked again as soon as it can be reached. */
let unchecked = false;

export function subscribeApi(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export const canOpenWorkspace = () => isLocalReader() || expires > Date.now();
export function useWorkspaceAccess() { return useSyncExternalStore(subscribeApi, canOpenWorkspace, () => false); }

// ── Without a connection ──
// The server's answer is "this session is good until …". That date is kept, so the library also opens where the server
// can't be reached: until then, and never after it said no or somebody signed out. A remembered device keeps the date;
// otherwise the tab does, so that it is gone when the browser closes, like the session itself.
const UNTIL = "paperdesk:open-until", LEFT = "paperdesk:signed-out";
/** Sessions of devices that aren't remembered last twelve hours. */
const LONGER = 13 * 3_600_000;
function stored(key: string): string | null {
  try { return localStorage.getItem(key) ?? sessionStorage.getItem(key); } catch { return null; }
}
const goodUntil = () => Number(stored(UNTIL)) || 0;
const remembered = () => { try { return !!localStorage.getItem(UNTIL); } catch { return false; } };
// Why the library closed, when nobody asked it to: the sign-in form says so, also the next time it is opened.
const ENDED = "paperdesk:ended";
export type Ended = "" | "ran-out" | "refused";
export const sessionEnded = () => (stored(ENDED) ?? "") as Ended;
function ended(why: Ended) {
  try { localStorage.setItem(ENDED, why); } catch { /* the form then only asks for the password */ }
}
function keepDate(until: number) {
  try { (until - Date.now() > LONGER || localStorage.getItem(UNTIL) ? localStorage : sessionStorage).setItem(UNTIL, String(until)); }
  catch { /* storage may be unavailable: then each start needs a connection */ }
}
function forget(key: string) {
  try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch { /* nothing was kept */ }
}

function setSession(until: number) {
  generation++;
  expires = until;
  unchecked = false;
  if (until) { keepDate(until); forget(ENDED); } else forget(UNTIL);
  clearTimeout(timer);
  // A 30-day session exceeds the maximum browser timeout.
  if (until) timer = setTimeout(checkExpiry, Math.min(86_400_000, until - Date.now()));
  listeners.forEach(f => f());
}
function checkExpiry() {
  if (!expires) return;
  // Another tab may have been given a new end meanwhile.
  if (goodUntil() > expires) setSession(goodUntil());
  else if (expires <= Date.now()) { ended("ran-out"); setSession(0); }
  else {
    clearTimeout(timer);
    timer = setTimeout(checkExpiry, Math.min(86_400_000, expires - Date.now()));
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", e => { if (e.key === LOGOUT || e.key === null) { setSession(0); forget(ENDED); } });
  window.addEventListener("pageshow", checkExpiry);
  document.addEventListener("visibilitychange", checkExpiry);
  window.addEventListener("online", () => void askAgain());
  document.addEventListener("visibilitychange", () => void askAgain());
}

// Discard credentials saved by earlier builds. A URL must never sign in automatically.
export function clearLegacyAccess() {
  try {
    localStorage.removeItem("reader:device-key");
    localStorage.removeItem("reader:api-key");
  } catch { /* storage may be unavailable */ }
  if (location.hash.startsWith("#/connect?")) {
    history.replaceState(null, "", location.pathname + location.search + "#/settings?section=devices");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const local = isLocalReader();
  if (!local) headers.set("x-paperdesk", "1");
  const started = generation;
  const response = await fetch(path, { ...init, headers, cache: "no-store", redirect: "error", credentials: local ? "omit" : "same-origin" });
  if (!local && response.status === 401 && expires && started === generation) {
    ended(expires <= Date.now() ? "ran-out" : "refused");
    setSession(0);
  }
  return response;
}

/** Nobody answered: no connection, or no server behind it. That is something else than a refusal. */
export class NoAnswer extends Error {}
async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await apiFetch(path, { ...init, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response || response.status >= 500) throw new NoAnswer("Couldn’t reach Paperdesk.");
  return response;
}

export async function restoreSession(): Promise<boolean> {
  const started = generation;
  // Signed out while there was no connection: the server hears of it first.
  if (stored(LEFT)) {
    if ((await ask("/api/logout", { method: "POST" })).ok) forget(LEFT);
    return false;
  }
  const response = await ask("/api/session");
  if (response.status === 401) {
    if (started === generation && goodUntil()) { ended(goodUntil() <= Date.now() ? "ran-out" : "refused"); forget(UNTIL); }
    return false;
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !Number.isSafeInteger(data?.expires) || data.expires <= Date.now()) {
    throw new Error("Could not verify your session.");
  }
  if (started !== generation) return false;
  setSession(data.expires);
  return true;
}

/** How long the start waits for the server when its last answer still holds: a connection that is there but doesn't
 *  answer (a train, a hotel) mustn't keep anyone from what is on the device. */
const PATIENCE = 1_000;
/** Opens the library at the start: asks the server, and goes by its last answer when none comes. */
export async function openWorkspace(): Promise<boolean> {
  const until = goodUntil();
  if (until && until <= Date.now()) ended("ran-out");
  const asked = restoreSession();
  if (until <= Date.now()) return asked;
  const waited = new Promise<never>((_, no) => { setTimeout(() => no(new NoAnswer()), isOnline() ? PATIENCE : 0); });
  try { return await Promise.race([asked, waited]); }
  catch (e) {
    const until = goodUntil();
    if (!(e instanceof NoAnswer) || until <= Date.now()) throw e;
    setSession(until);
    unchecked = true;
    void asked.catch(() => false).then(askAgain);
    return true;
  }
}
/** Less than this left of a remembered sign-in: the server is asked, and gives it a new end (worker/auth.ts). */
const RENEW = 21 * 86_400_000;
const due = () => expires > 0 && expires - Date.now() < RENEW && remembered();
async function askAgain() {
  if ((unchecked || due() || stored(LEFT)) && !isLocalReader() && isOnline()) await restoreSession().catch(() => { /* still nobody there: the next time */ });
}

export async function signIn(password: string, remember: boolean) {
  const key = password.trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) throw new Error("Incorrect Paperdesk password.");
  const response = await apiFetch("/api/session", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { authorization: "Bearer " + key, "x-paperdesk-remember": remember ? "1" : "0" },
  });
  if (response.status === 401) throw new Error("Incorrect Paperdesk password.");
  if (!response.ok) throw new Error("Sign-in is unavailable. Check the server and try again.");
  forget(LEFT);
  forget(UNTIL);
  // Confirm the browser and proxy accepted the cookie before mounting the library.
  if (!await restoreSession()) throw new Error("Couldn’t keep you signed in. Allow cookies and try again.");
}

export async function signOut() {
  try {
    const response = await apiFetch("/api/logout", { method: "POST", signal: AbortSignal.timeout(15_000) });
    if (!response.ok || (await response.json()).expires !== 0) throw new Error("Sign-out failed.");
  } catch (e) {
    // Without a connection the library closes here at once, and the server hears of it when there is one again.
    if (isOnline()) throw e;
    localStorage.setItem(LEFT, "1");
  }
  setSession(0);
  forget(ENDED);
  try { localStorage.setItem(LOGOUT, String(Date.now())); } catch { /* the server session is revoked */ }
}
