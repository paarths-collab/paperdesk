/* Paperdesk's service worker, written by hand.
   - App shell cached at install, so the app opens offline. An update takes the files it already has from the older version.
   - The page itself: the installed one, at once. It was installed together with its scripts and is only ever replaced
     together with them, by a newer worker, so it never names a file that isn't here. The network's is never stored.
   - /assets/* (hashed by Vite, never change): cache first, looking in every reader-* cache so a page from
     a newer build still finds its files while an older worker is in control. Typefaces that aren't installed
     with the app are kept when they are first used, and go along to the next version.
   - Pictures from other sites: from the app's own copies (src/lib/pictures.ts) when it has one, else left to the browser.
   - /api/* and anything else from another site: never touched, never cached.
   - A new version waits until the page asks it to take over ("Update available — Reload"). Where the page is the new
     version already (an older worker fetched it fresh), it takes over at once, unless another window uses the older one.
   scripts/build-sw.mjs stamps VERSION, SHELL and LATER with this build's content and file lists. */
const VERSION = "v1";
const SHELL_CACHE = "reader-shell-" + VERSION;
const ASSET_CACHE = "reader-assets-" + VERSION;
const SHELL = ["/", "/index.html", "/boot.js", "/manifest.webmanifest", "/icons/margin-note.svg", "/icons/favicon-32.png", "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png"];
/** Typefaces of this build that are kept when they are first used. */
const LATER = [];
const MAX_ASSETS = 160;
/** What reads pictures of pages: fetched when first needed, then kept through updates (their names say their version). */
const ENGINES = "paperdesk-engines-tesseract7-pdfjs6";
/** The app's copies of pictures. Not "reader-…": a worker from before this one removes every such cache it doesn't know. */
const PICTURES = "paperdesk-pictures";
/** How to answer a request: "shell" (the installed page), "asset" (cache first), "static" (stale while
 *  revalidate, for icons, covers and the manifest), "picture" (the app's copy, if there is one) or null
 *  (leave it to the browser). Pure, for tests. */
function strategyFor(request, scopeOrigin) {
  if (request.method !== "GET") return null;
  let url;
  try { url = new URL(request.url); } catch (e) { return null; }
  if (url.origin !== scopeOrigin) return request.destination === "image" && url.protocol === "https:" ? "picture" : null;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) return null;
  if (path === "/" || path === "/index.html") return "shell";
  if (path.startsWith("/assets/")) return "asset";
  if (path.startsWith("/ocr/") || path.startsWith("/pdfjs/")) return "engine";
  if (path.startsWith("/icons/") || path.startsWith("/covers/") || path === "/manifest.webmanifest" || path === "/boot.js") return "static";
  // An address without a file's ending is a place in the app. A file opened in a tab of its own (the licences) is not.
  return request.mode === "navigate" && !/\.\w+$/.test(path) ? "shell" : null;
}

async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

const isHtml = (res) => (res.headers.get("content-type") || "").includes("text/html");

/** Look for a request in every Paperdesk cache, whichever version of the worker wrote it. */
async function matchAnyReaderCache(request) {
  try {
    for (const key of await caches.keys()) {
      if (!key.startsWith("reader-")) continue;
      const hit = await (await caches.open(key)).match(request);
      if (hit) return hit;
    }
  } catch (e) { /* cache storage unavailable: fall through to the network */ }
  return undefined;
}

/** Everything the app needs to open. Files with a hash in their name never change, so the ones an older version
 *  has are copied, and an update only downloads what is new. */
async function install() {
  const cache = await caches.open(SHELL_CACHE);
  const missing = [];
  for (const url of SHELL) {
    const had = url.startsWith("/assets/") ? await matchAnyReaderCache(url) : undefined;
    if (had && had.ok && !isHtml(had)) await cache.put(url, had);
    else missing.push(new Request(url, { cache: "reload" }));
  }
  await cache.addAll(missing);
}

/** Removes the caches of older versions, once the typefaces that were in use have moved to this one. */
async function takeOver() {
  const later = new Set(LATER);
  for (const key of await caches.keys()) {
    if (!key.startsWith("reader-") || key === SHELL_CACHE || key === ASSET_CACHE) continue;
    try {
      const old = await caches.open(key), assets = await caches.open(ASSET_CACHE);
      for (const request of await old.keys()) if (later.has(new URL(request.url).pathname)) await assets.put(request, await old.match(request));
    } catch (e) { /* no room: they are fetched again when they are used */ }
    await caches.delete(key);
  }
}

/** The installed page, without asking the network: on a weak line that only delays it, and a newer page would name
 *  scripts this device may never get. Only where none is installed is the network asked. */
async function installedPage(request) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  return (await cache?.match("/")) || (await cache?.match("/index.html")) || fetch(request);
}

async function cacheFirst(request) {
  // Build assets are precached with the shell before this worker takes control.
  const installed = await caches.open(SHELL_CACHE).catch(() => null);
  const precached = await installed?.match(request);
  if (precached) return precached;
  const cache = await caches.open(ASSET_CACHE).catch(() => null);
  const hit = await cache?.match(request);
  if (hit) return hit;
  // A newer build's page can be shown by this older worker; its files sit in the newer worker's cache.
  const other = await matchAnyReaderCache(request);
  if (other) return other;
  const res = await fetch(request);
  // Never keep a page where a script, style or font should be (a host may answer unknown paths with index.html).
  if (res.ok && res.type === "basic" && !isHtml(res)) {
    await cache?.put(request, res.clone()).catch(() => {});
    if (cache) trim(cache, MAX_ASSETS).catch(() => {});
  }
  return res;
}

async function engine(request) {
  const cache = await caches.open(ENGINES).catch(() => null);
  const hit = await cache?.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === "basic" && !isHtml(res)) await cache?.put(request, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  const hit = await cache?.match(request);
  // With a copy at hand the refresh gets a few seconds and no more: a new version can't take over while this worker
  // still has a request open, so on a line that never answers "Reload" would do nothing.
  const limit = hit && typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(5000) } : undefined;
  const update = fetch(request, limit).then(async (res) => {
    if (res.ok && res.type === "basic" && !isHtml(res)) await cache?.put(request, res.clone()).catch(() => {});
    return res;
  });
  if (hit) { event.waitUntil(update.catch(() => {})); return hit; }
  return update;
}

/** The addresses the app keeps a picture of: null until this worker has read them for the first time. */
let kept = null, reading = Promise.resolve();
function readPictures() {
  reading = reading.then(() => caches.open(PICTURES)).then((cache) => cache.keys())
    .then((keys) => { kept = new Set(keys.map((k) => k.url)); }, () => { kept = kept || new Set(); });
  return reading;
}

/**
 * Answers with the app's copy of a picture, or leaves the request to the browser. That is decided at once, because
 * this worker may not fetch from other sites itself (the policy the app is sent with). Only just started, it doesn't
 * know its copies yet: then the browser waits, and is sent to the same address again if there is none.
 */
function picture(event) {
  const url = event.request.url.split("#")[0];
  if (kept && !kept.has(url)) return;
  event.respondWith((async () => {
    if (!kept) await reading;
    const copy = kept.has(url) ? await caches.open(PICTURES).then((cache) => cache.match(url)).catch(() => undefined) : undefined;
    if (copy) return copy;
    kept.delete(url);
    return Response.redirect(url, 307);
  })());
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function" && typeof caches !== "undefined") {
  self.addEventListener("install", (event) => {
    event.waitUntil(install());
    // No skipWaiting here: the page decides when the new version takes over.
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(takeOver().then(() => self.clients.claim()));
  });

  self.addEventListener("message", (event) => {
    const { type, files } = event.data || {};
    if (type === "SKIP_WAITING") self.skipWaiting();
    if (type === "IS_THIS_YOU") event.waitUntil((async () => {
      const same = files.every((file) => SHELL.includes(file));
      if (same && (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).length < 2) self.skipWaiting();
      event.ports[0].postMessage(same);
    })());
  });

  self.addEventListener("fetch", (event) => {
    const how = strategyFor(event.request, self.location.origin);
    // Shared from the phone's menu ("/?share-text=…"): the words stay on this device, the page reads them from its address.
    if (how === "shell") event.respondWith(installedPage(/[?&]share-/.test(event.request.url) ? new Request("/") : event.request));
    else if (how === "asset") event.respondWith(cacheFirst(event.request));
    else if (how === "static") event.respondWith(staleWhileRevalidate(event.request, event));
    else if (how === "engine") event.respondWith(engine(event.request));
    else if (how === "picture") picture(event);
  });

  // A tap on a reminder's notification brings the app to the front, at the list of actions.
  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil((async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // What is on screen stays as it is (someone may be reading): the reminder waits there too.
      return open ? open.focus() : self.clients.openWindow("/#/actions");
    })());
  });

  readPictures();
  // The app says when it kept one (its address) or removed some.
  if (typeof BroadcastChannel === "function") new BroadcastChannel(PICTURES).onmessage = (event) => {
    const url = event.data && event.data.kept;
    if (url) reading = reading.then(() => { kept.add(url); });
    else readPictures();
  };
}
