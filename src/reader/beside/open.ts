// What stands beside what is being read, as the address says it: `&beside=i:<item>` (with `bat` or `bh` for a place
// or a highlight in it) or `&beside=n:<note>`. Kept small: the reader has it from the start, the pane comes when asked.
import { useSyncExternalStore } from "react";
import { hrefFor, navigate, parseHash } from "../../ui/router";

/** From this width two texts fit next to each other. */
export const BESIDE_FROM = 1000;
export const WIDE_QUERY = `(min-width:${BESIDE_FROM}px)`;

export type Target =
  | { kind: "item"; id: string; at?: number; h?: string }
  /** A note; "" is the note of the item being read. */
  | { kind: "note"; id: string };

const queryOf = (hash: string) => new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "");

export function parseBeside(hash: string): Target | null {
  const p = queryOf(hash), v = p.get("beside") || "", id = v.slice(2);
  if (v.startsWith("n:")) return { kind: "note", id };
  if (!v.startsWith("i:") || !id) return null;
  const at = Number(p.get("bat") ?? NaN);
  return { kind: "item", id, ...(Number.isFinite(at) ? { at: Math.max(0, at) } : {}), ...(p.get("bh") ? { h: p.get("bh")! } : {}) };
}

/** The item being read, going by the address; "" on any other screen. */
export function readingId(hash = location.hash): string {
  const r = parseHash(hash);
  return r.name === "read" ? r.id ?? "" : "";
}

/** The address of reading `main` with this beside it (null: nothing). `place` sends the main text to a place too. */
export function hrefBeside(main: string, target: Target | null, place?: { offset: number; snippet: string }): string {
  const p = readingId() === main ? queryOf(location.hash) : new URLSearchParams();
  ["beside", "bat", "bh", "h", "at", "x"].forEach((k) => p.delete(k));
  if (target) {
    p.set("beside", `${target.kind === "note" ? "n" : "i"}:${target.id}`);
    if (target.kind === "item" && target.h) p.set("bh", target.h);
    else if (target.kind === "item" && target.at !== undefined) p.set("bat", String(Math.round(target.at)));
  }
  if (place) { p.set("at", String(place.offset)); p.set("x", place.snippet.replace(/\s+/g, " ").trim().slice(0, 60)); }
  const q = p.toString();
  return `${hrefFor.read(main)}${q ? `?${q}` : ""}`;
}

const BACK = "paperdesk:beside-back";
export interface BackTo { on: string; id: string; title: string }
export function backTo(on: string): BackTo | null {
  try { const b = JSON.parse(sessionStorage.getItem(BACK) || "null") as BackTo | null; return b?.on === on ? b : null; } catch { return null; }
}
export function forgetBack(): void { try { sessionStorage.removeItem(BACK); } catch { /* private mode */ } }

export const isWide = () => window.matchMedia?.(WIDE_QUERY).matches ?? window.innerWidth >= BESIDE_FROM;

/** A narrow window has no room for two: the other thing takes the text's place, and the name says so. */
export const besideName = () => (isWide() ? "Open beside" : "Open and come back");

/** What a narrow window does for a place in the text already on the page, and for this item's own note. */
export interface Here { goTo(t: Extract<Target, { kind: "item" }>): void; notepad(): void }
let here: Here | null = null;
export function setHere(h: Here | null): void { here = h; }

/**
 * Opens something beside what is being read. A narrow window has no room for two: it opens the other thing instead,
 * with a way back. `from` is the item to read when this is asked from somewhere else (an item's page).
 */
export function openBeside(target: Target, from?: { id: string; title: string }): void {
  const main = from?.id ?? readingId();
  if (!main) return;
  if (isWide()) { navigate(hrefBeside(main, target), { replace: readingId() === main }); return; }
  if (target.kind === "note") {
    if (!target.id) here?.notepad();
    else navigate(hrefFor.notes(target.id));
    return;
  }
  if (target.id === readingId()) { here?.goTo(target); return; }
  try { sessionStorage.setItem(BACK, JSON.stringify({ on: target.id, id: main, title: from?.title ?? document.title.replace(/ · Paperdesk$/, "") } satisfies BackTo)); } catch { /* private mode */ }
  navigate(target.h ? hrefFor.highlight(target.id, target.h) : target.at !== undefined ? hrefFor.passage(target.id, { offset: target.at, snippet: "" }) : hrefFor.read(target.id));
}

export const closeBeside = () => { const main = readingId(); if (main) navigate(hrefBeside(main, null), { replace: true }); };

const onHash = (f: () => void) => { window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); };
const onWidth = (f: () => void) => {
  const m = window.matchMedia?.(WIDE_QUERY);
  m?.addEventListener?.("change", f);
  return () => m?.removeEventListener?.("change", f);
};
export const useWide = () => useSyncExternalStore(onWidth, isWide);
/** The `beside` part of the address, as one string, so that it only counts as changed when it has. */
const asked = () => { const t = parseBeside(location.hash); return t ? JSON.stringify(t) : ""; };
export function useTarget(): Target | null {
  const s = useSyncExternalStore(onHash, asked);
  return s ? (JSON.parse(s) as Target) : null;
}
/** Something stands beside the text right now. */
export function useIsBeside(): boolean {
  const wide = useWide();
  return useSyncExternalStore(onHash, asked) !== "" && wide;
}

let choosing = false;
const listeners = new Set<() => void>();
export function setChoosing(on: boolean): void { choosing = on; listeners.forEach((f) => f()); }
export const useChoosing = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => choosing);

/** A link inside the app that names something which can stand beside: an item, a place in one, a note. */
export function targetOfLink(href: string): Target | null {
  const m = /^#\/(read|item|notes)\/([^/?]+)(?:\?(.*))?$/.exec(href);
  if (!m) return null;
  let id: string;
  try { id = decodeURIComponent(m[2]); } catch { return null; }
  if (m[1] === "notes") return { kind: "note", id };
  const p = new URLSearchParams(m[3] || ""), at = Number(p.get("at") ?? NaN);
  return { kind: "item", id, ...(p.get("h") ? { h: p.get("h")! } : {}), ...(Number.isFinite(at) ? { at } : {}) };
}
