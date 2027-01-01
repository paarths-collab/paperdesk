import { useEffect, useMemo, useState } from "react";

export type RouteName = "home" | "library" | "add" | "read" | "item" | "notes" | "settings" | "login" | "capture" | "recovery" | "practice" | "explore" | "actions" | "insights" | "bring" | "setup" | "continue" | "map" | "letters" | "following" | "books" | "not-found";

export interface Route {
  name: RouteName;
  /** The item id for #/read/<id> and #/item/<id>, or the note id for #/notes/<id>. */
  id?: string;
  /** Anything after "?" in the hash, e.g. #/?added=<id> or #/add?tab=paste. */
  params: URLSearchParams;
}

const SIMPLE: Record<string, RouteName> = {
  "": "home",
  inbox: "library",
  library: "library",
  add: "add",
  notes: "notes",
  settings: "settings",
  login: "login",
  capture: "capture",
  recovery: "recovery",
  practice: "practice",
  explore: "explore",
  actions: "actions",
  insights: "insights",
  bring: "bring",
  setup: "setup",
  continue: "continue",
  map: "map",
  letters: "letters",
  following: "following",
  books: "books",
};

/** "#/read/abc?x=1" → { name: "read", id: "abc", params }. Unknown paths are "not-found". */
export function parseHash(hash: string): Route {
  let h = hash.startsWith("#") ? hash.slice(1) : hash;
  const q = h.indexOf("?");
  const params = new URLSearchParams(q >= 0 ? h.slice(q + 1) : "");
  if (q >= 0) h = h.slice(0, q);
  const path = h.replace(/^\/+/, "").replace(/\/+$/, "");
  // Searching everything used to be a mode of the library ("#/?search=1&q=…"): those links lead to Explore.
  if (params.has("search") && (!path || SIMPLE[path] === "library")) {
    params.delete("search");
    return { name: "explore", params };
  }
  // Preserve folder and post-import links from older installations.
  if (!path && params.size) return { name: "library", params };
  if (path in SIMPLE) return { name: SIMPLE[path], params };
  const m = /^(read|item|notes)\/([^/]+)$/.exec(path);
  if (m) {
    let id = m[2];
    try { id = decodeURIComponent(id); } catch { /* keep it as it is */ }
    return { name: m[1] as "read" | "item" | "notes", id, params };
  }
  return { name: "not-found", params };
}

export const hrefFor = {
  home: () => "#/",
  library: (params?: Record<string, string>) => params && Object.keys(params).length ? "#/?" + new URLSearchParams(params) : "#/inbox",
  add: (tab?: string, folder?: string) => {
    const p = new URLSearchParams();
    if (tab) p.set("tab", tab);
    if (folder) p.set("folder", folder);
    const q = p.toString();
    return "#/add" + (q ? "?" + q : "");
  },
  read: (id: string, params?: { preset?: string; do?: string }) => "#/read/" + encodeURIComponent(id) + (params?.preset || params?.do ? "?" + new URLSearchParams(Object.entries(params).filter((x): x is [string, string] => !!x[1])) : ""),
  /** A place in an item's text; its first words find it again if the text changes. */
  passage: (id: string, at: { offset: number; snippet: string }) => "#/read/" + encodeURIComponent(id) + "?" + new URLSearchParams({ at: String(at.offset), x: at.snippet.replace(/\s+/g, " ").trim().slice(0, 60) }),
  highlight: (docId: string, id: string) => "#/read/" + encodeURIComponent(docId) + "?h=" + encodeURIComponent(id),
  /** An item's own page: details, highlights and editing. */
  item: (id: string, params?: Record<string, string>) => "#/item/" + encodeURIComponent(id) + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  notes: (id?: string) => "#/notes" + (id ? "/" + encodeURIComponent(id) : ""),
  settings: (section?: string) => "#/settings" + (section ? "?section=" + encodeURIComponent(section) : ""),
  /** Flashcards that are due. With an item: only its cards. */
  practice: (params?: Record<string, string>) => "#/practice" + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  /** Search in everything. */
  explore: (params?: Record<string, string>) => "#/explore" + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  /** Actions, habits and reminders. */
  actions: () => "#/actions",
  /** How reading is going and what helps; with a day ("2026-12-25"), what that day held. */
  insights: (params?: Record<string, string>) => "#/insights" + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  /** Books and highlights from Kindle, Kobo, Google Play Books and others. */
  bring: () => "#/bring",
  /** The setup questions, asked once and again whenever the person wants. */
  setup: () => "#/setup",
  /** The item being read, wherever that is now (a shortcut on the phone's home screen). */
  continue: () => "#/continue",
  /** Ideas and how they hang together; with `c`, one idea's page. */
  map: (params?: Record<string, string>) => "#/map" + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  /** Newsletters that arrived, and who may send. */
  letters: () => "#/letters",
  /** Blogs, newsletters and research that are followed. */
  following: () => "#/following",
  /** Free books and your own book server. */
  books: () => "#/books",
  capture: () => "#/capture",
  recovery: () => "#/recovery",
};

export function navigate(href: string, opts: { replace?: boolean } = {}) {
  if (opts.replace) {
    history.replaceState(history.state, "", location.pathname + location.search + href);
    // replaceState doesn't fire hashchange: tell the router ourselves.
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    location.hash = href.replace(/^#/, "");
  }
}

/** Where the person was before they opened an item: the screen the reader's way back leads to. */
const before = { screen: null as string | null, library: "" };
function noteAddress(hash: string): void {
  const { name } = parseHash(hash);
  if (name === "read" || name === "continue" || name === "not-found") return;
  before.screen = hash;
  if (name === "library") before.library = hash;
}
const BACK_TO: Partial<Record<RouteName, string>> = { home: "Home", practice: "Practice", explore: "search", notes: "your notes", item: "its page", actions: "your actions", insights: "your reading", map: "your ideas" };
/** The last list of the library (with its folder), and where Back leads and what it is called. */
export function wayBack(): { library: string; href: string; label: string } {
  const library = before.library || hrefFor.library(), to = BACK_TO[parseHash(before.screen ?? "").name];
  return to && before.screen !== null ? { library, href: before.screen || hrefFor.home(), label: `Back to ${to}` } : { library, href: library, label: "Back to library" };
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => { noteAddress(location.hash); setHash(location.hash); };
    window.addEventListener("hashchange", on);
    on();
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return useMemo(() => parseHash(hash), [hash]);
}
