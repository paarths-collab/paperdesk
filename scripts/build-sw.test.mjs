import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { buildServiceWorker, FIRST_FONTS } from "./build-sw.mjs";
import { sheetsLast } from "./late-styles.mjs";

test("precaches built assets and changes version only when the shipped app changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reader-sw-test-"));
  try {
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), '<script src="/assets/app-hash.js"></script>');
    await writeFile(join(dir, "assets/app-hash.js"), "app");
    await writeFile(join(dir, "assets/notes-hash.js"), "lazy editor");
    await writeFile(join(dir, "boot.js"), "first paint");
    const first = await buildServiceWorker(dir);
    assert.ok(first.shell.includes("/assets/app-hash.js"));
    assert.ok(first.shell.includes("/assets/notes-hash.js"));
    assert.ok(first.shell.includes("/boot.js"), "the first-paint script is precached for offline start");
    assert.ok(!first.shell.includes("/sw.js"));
    assert.match(await readFile(join(dir, "sw.js"), "utf8"), new RegExp(first.version));
    assert.equal((await buildServiceWorker(dir)).version, first.version);
    await writeFile(join(dir, "assets/app-hash.js"), "changed app");
    assert.notEqual((await buildServiceWorker(dir)).version, first.version);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("installs the typefaces both looks start with, and lists the others to be kept when they are used", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reader-sw-test-"));
  try {
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), "<p>app</p>");
    const later = ["inter-latin-wght-normal-a1.woff2", "lora-cyrillic-wght-normal-b2.woff2", "spectral-latin-ext-400-normal-c3.woff2"];
    const never = ["spectral-latin-400-normal-d4.woff"]; // for browsers from before .woff2, which have no service worker either
    for (const name of [...FIRST_FONTS.map((n) => `${n}-e5.woff2`), ...later, ...never]) await writeFile(join(dir, "assets", name), name);
    const built = await buildServiceWorker(dir);
    assert.deepEqual(built.shell.filter((url) => /woff/.test(url)).sort(), FIRST_FONTS.map((n) => `/assets/${n}-e5.woff2`).sort());
    assert.deepEqual(built.later, later.map((name) => `/assets/${name}`));
    assert.match(await readFile(join(dir, "sw.js"), "utf8"), /const LATER = \["\/assets\/inter-latin-wght-normal-a1\.woff2"/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the page has words and a way on for when the app's script can't start", async () => {
  const page = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../index.html"), "utf8");
  const root = /<div id="root">([\s\S]*?)<\/div>/.exec(page)[1];
  assert.match(root, /<form class="starting" action="">\s*<p>[^<]+\.<\/p>\s*<button>Try again<\/button>/);
  assert.doesNotMatch(root, /<script|\son\w+=/, "it needs no script");
});

test("\u201cTry again\u201d asks for the page again, whatever the address says", async () => {
  const boot = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../public/boot.js"), "utf8");
  let submit, reloads = 0, kept = 0;
  vm.runInContext(boot, vm.createContext({ document: { addEventListener: (type, fn) => { if (type === "submit") submit = fn; } }, location: { hash: "#/read/essay", reload: () => { reloads++; } } }));
  const press = (className) => submit({ target: { className }, preventDefault: () => { kept++; } });
  press("starting");
  press("starting");
  assert.deepEqual([reloads, kept], [2, 2]);
  press("another-form");
  assert.deepEqual([reloads, kept], [2, 2], "the app's own forms are left alone");
});

test("the built page ends with its stylesheet, so its words don't wait for it", () => {
  const built = sheetsLast('<head>\n  <link rel="stylesheet" crossorigin href="/assets/index-1.css">\n</head>\n<body>\n  <div id="root">words</div>\n</body>');
  assert.equal(built, '<head>\n</head>\n<body>\n  <div id="root">words</div>\n  <link rel="stylesheet" crossorigin href="/assets/index-1.css">\n</body>');
  assert.throws(() => sheetsLast("<head></head><body></body>"), /no stylesheet/);
});

// ---- behaviour of public/sw.js, run against a small in-memory Cache Storage ----
const SW = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
const O = "https://reader.test";

function fakeCaches(fetch) {
  const stores = new Map();
  const key = (r) => new URL(typeof r === "string" ? r : r.url, O).href;
  const make = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (r) => m.get(key(r))?.clone(),
      put: async (r, res) => { m.set(key(r), res); },
      keys: async () => [...m.keys()].map((k) => new Request(k)),
      delete: async (r) => m.delete(key(r)),
      // All or nothing, like the real one.
      addAll: async (list) => {
        const got = await Promise.all(list.map(async (r) => { const res = await fetch(r); if (!res.ok) throw new TypeError("Request failed"); return [key(r), res]; }));
        for (const [k, res] of got) m.set(k, res);
      },
    };
  };
  return { open: async (n) => make(n), keys: async () => [...stores.keys()], has: (n) => stores.has(n), delete: async (n) => stores.delete(n) };
}

function loadWorker({ caches, fetch }) {
  const ctx = vm.createContext({ caches, fetch, Response, Request, URL, setTimeout, clearTimeout, self: { location: { origin: O } } });
  return vm.runInContext(`${SW}; ({ cacheFirst, staleWhileRevalidate, strategyFor })`, ctx);
}
const basic = (body, type = "text/javascript", status = 200) => {
  const res = new Response(body, { status, headers: { "content-type": type } });
  Object.defineProperty(res, "type", { value: "basic" });
  return res;
};
const offline = async () => { throw new TypeError("offline"); };

test("an older worker still finds assets of a newer build that sit in the newer worker's cache", async () => {
  const caches = fakeCaches();
  await (await caches.open("reader-shell-NEW")).put("/assets/app-new.js", basic("new app"));
  const { cacheFirst } = loadWorker({ caches, fetch: offline });
  assert.equal(await (await cacheFirst(new Request(O + "/assets/app-new.js"))).text(), "new app");
});

test("never caches an HTML answer for an asset, icon or the manifest", async () => {
  const caches = fakeCaches();
  const html = async () => basic("<!doctype html>", "text/html");
  const { cacheFirst, staleWhileRevalidate } = loadWorker({ caches, fetch: html });
  await cacheFirst(new Request(O + "/assets/missing-hash.js"));
  assert.ok(!caches.has("reader-assets-v1") || !(await (await caches.open("reader-assets-v1")).match("/assets/missing-hash.js")));
  await staleWhileRevalidate(new Request(O + "/icons/icon-192.png"), { waitUntil() {} });
  assert.equal(await (await caches.open("reader-shell-v1")).match("/icons/icon-192.png"), undefined);
});

test("still caches real assets on first fetch, and treats /boot.js as an offline-capable file", async () => {
  const caches = fakeCaches();
  const { cacheFirst, strategyFor } = loadWorker({ caches, fetch: async () => basic("js body") });
  await cacheFirst(new Request(O + "/assets/a-1.js"));
  assert.equal(await (await (await caches.open("reader-assets-v1")).match("/assets/a-1.js")).text(), "js body");
  assert.equal(strategyFor({ url: O + "/boot.js", method: "GET" }, O), "static");
});

// ---- the worker's life: install, take over, answer the page ----
/** Runs public/sw.js as a browser does, stamped like a build, and sends it events. */
function startWorker({ caches, fetch = offline, stamp = {}, windows = 1, globals = {} }) {
  const on = {}, channels = {}, seen = { claimed: 0, skipped: 0 };
  const self = {
    location: { origin: O },
    clients: { claim: async () => { seen.claimed++; }, matchAll: async () => Array(windows).fill({}) }, skipWaiting: () => { seen.skipped++; },
    addEventListener: (type, fn) => { on[type] = fn; },
  };
  class SiteRequest extends Request { constructor(input, init) { super(typeof input === "string" ? new URL(input, O).href : input, init); } }
  class BroadcastChannel { constructor(name) { channels[name] = this; } }
  const source = Object.entries(stamp).reduce((text, [name, value]) => text.replace(new RegExp(`const ${name} = .*?;`), `const ${name} = ${JSON.stringify(value)};`), SW);
  vm.runInContext(source, vm.createContext({ caches, fetch, Response, Request: SiteRequest, URL, BroadcastChannel, setTimeout, clearTimeout, self, ...globals }));
  const send = async (type, about = {}) => {
    const waits = []; let answer;
    on[type]({ ...about, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p; } });
    const said = await answer;
    await Promise.all(waits);
    return said;
  };
  return { send, seen, tell: async (data = {}) => { channels["paperdesk-pictures"].onmessage({ data }); await new Promise((done) => setTimeout(done, 5)); } };
}
const page = { url: O + "/", method: "GET", mode: "navigate" };
const file = (path) => ({ url: O + path, method: "GET", mode: "cors" });
const image = (url) => ({ url, method: "GET", mode: "no-cors", destination: "image" });
const text = async (caches, name, url) => (await (await caches.open(name)).match(url))?.text();
const FONT = "font/woff2";

/** What someone has who used the version before: its app files, all its typefaces, a picture, and another program's cache. */
async function lastVersion(caches) {
  const shell = await caches.open("reader-shell-OLD");
  await shell.put("/index.html", basic("old page", "text/html"));
  await shell.put("/assets/app-old.js", basic("old app"));
  await shell.put("/assets/same-1.js", basic("same code"));
  await shell.put("/assets/lora-1.woff2", basic("lora", FONT));
  await shell.put("/assets/atkinson-1.woff2", basic("atkinson", FONT));
  await (await caches.open("reader-assets-OLD")).put("/assets/inter-1.woff2", basic("inter", FONT));
  await (await caches.open("paperdesk-pictures")).put("https://example.com/a.jpg", basic("picture", "image/jpeg"));
  await (await caches.open("something-else")).put("/x", basic("x"));
}
const NEW = { VERSION: "NEW", SHELL: ["/index.html", "/assets/app-new.js", "/assets/same-1.js", "/assets/lora-1.woff2"], LATER: ["/assets/atkinson-1.woff2", "/assets/inter-1.woff2", "/assets/lexend-1.woff2"] };

test("an update downloads only what is new, and leaves the open page's files alone until it takes over", async () => {
  const asked = [];
  const net = async (r) => { asked.push(new URL(r.url).pathname); return r.url.endsWith("html") ? basic("new page", "text/html") : basic("new " + new URL(r.url).pathname); };
  const caches = fakeCaches(net);
  await lastVersion(caches);
  const worker = startWorker({ caches, fetch: net, stamp: NEW });
  await worker.send("install");
  assert.deepEqual(asked, ["/index.html", "/assets/app-new.js"]);
  assert.equal(await text(caches, "reader-shell-NEW", "/assets/same-1.js"), "same code");
  assert.equal(await text(caches, "reader-shell-NEW", "/assets/lora-1.woff2"), "lora");
  assert.equal(await text(caches, "reader-shell-OLD", "/index.html"), "old page");
  assert.equal(await text(caches, "reader-shell-OLD", "/assets/app-old.js"), "old app");
  assert.equal(worker.seen.skipped, 0, "it waits until the page asks");
  await worker.send("message", { data: { type: "SKIP_WAITING" } });
  assert.equal(worker.seen.skipped, 1);
});

test("a page that is the new version already gets its worker without being asked, unless another window still uses the old one", async () => {
  const ask = async (files, windows) => {
    const worker = startWorker({ caches: fakeCaches(), stamp: NEW, windows }), said = [];
    await worker.send("message", { data: { type: "IS_THIS_YOU", files }, ports: [{ postMessage: (x) => said.push(x) }] });
    return [...said, worker.seen.skipped];
  };
  assert.deepEqual(await ask(["/assets/app-new.js", "/assets/same-1.js"], 1), [true, 1]);
  assert.deepEqual(await ask(["/assets/app-new.js"], 2), [true, 0]);
  assert.deepEqual(await ask(["/assets/app-old.js", "/assets/same-1.js"], 1), [false, 0]);
});

test("an update that can't be downloaded completely is not installed", async () => {
  const net = async (r) => (r.url.endsWith("app-new.js") ? basic("gone", "text/plain", 404) : basic("new page", "text/html"));
  const caches = fakeCaches(net);
  await lastVersion(caches);
  await assert.rejects(startWorker({ caches, fetch: net, stamp: NEW }).send("install"));
  assert.equal(await text(caches, "reader-shell-OLD", "/index.html"), "old page");
});

test("taking over keeps the typefaces in use and every picture, and removes the older app only", async () => {
  const caches = fakeCaches(async () => basic("new"));
  await lastVersion(caches);
  const worker = startWorker({ caches, stamp: NEW });
  await worker.send("activate");
  assert.deepEqual((await caches.keys()).sort(), ["paperdesk-pictures", "reader-assets-NEW", "something-else"]);
  assert.equal(await text(caches, "reader-assets-NEW", "/assets/atkinson-1.woff2"), "atkinson");
  assert.equal(await text(caches, "reader-assets-NEW", "/assets/inter-1.woff2"), "inter");
  assert.equal(await text(caches, "reader-assets-NEW", "/assets/app-old.js"), undefined);
  assert.equal(await text(caches, "paperdesk-pictures", "https://example.com/a.jpg"), "picture");
  assert.equal(worker.seen.claimed, 1);
  // The typeface someone reads in is still there without a connection.
  assert.equal(await (await worker.send("fetch", { request: file("/assets/atkinson-1.woff2") })).text(), "atkinson");
});

test("no room to move the typefaces doesn't stop an update", async () => {
  const caches = fakeCaches();
  await lastVersion(caches);
  const open = caches.open;
  caches.open = async (name) => ({ ...(await open(name)), ...(name === "reader-assets-NEW" ? { put: async () => { throw new Error("full"); } } : {}) });
  await startWorker({ caches, stamp: NEW }).send("activate");
  assert.ok(!caches.has("reader-shell-OLD"));
});

test("shows a kept picture without a connection, and leaves every other one to the browser", async () => {
  const caches = fakeCaches();
  await lastVersion(caches);
  const worker = startWorker({ caches, stamp: NEW });
  await worker.tell(); // the list is read by now
  assert.equal(await (await worker.send("fetch", { request: image("https://example.com/a.jpg") })).text(), "picture");
  assert.equal(await worker.send("fetch", { request: image("https://example.com/b.jpg") }), undefined);
  // Only pictures: a script, a page or a request with that address is not its business.
  assert.equal(await worker.send("fetch", { request: { url: "https://example.com/a.jpg", method: "GET", mode: "cors", destination: "" } }), undefined);
  assert.equal(await worker.send("fetch", { request: { ...image("https://example.com/a.jpg"), method: "POST" } }), undefined);
});

test("hears from the app that pictures were kept or removed", async () => {
  const caches = fakeCaches();
  const worker = startWorker({ caches, stamp: NEW });
  await worker.tell();
  const kept = await caches.open("paperdesk-pictures");
  assert.equal(await worker.send("fetch", { request: image("https://example.com/new.png") }), undefined);
  await kept.put("https://example.com/new.png", basic("new picture", "image/png"));
  await worker.tell({ kept: "https://example.com/new.png" });
  assert.equal(await (await worker.send("fetch", { request: image("https://example.com/new.png") })).text(), "new picture");
  await kept.delete("https://example.com/new.png");
  await worker.tell();
  assert.equal(await worker.send("fetch", { request: image("https://example.com/new.png") }), undefined);
});

test("only just started, it reads its list first: a kept picture is shown, another is asked for at its own site", async () => {
  const caches = fakeCaches();
  await lastVersion(caches);
  assert.equal(await (await startWorker({ caches, stamp: NEW }).send("fetch", { request: image("https://example.com/a.jpg#top") })).text(), "picture");
  const worker = startWorker({ caches, stamp: NEW });
  const answer = await worker.send("fetch", { request: image("https://example.com/b.jpg") });
  assert.equal(answer.status, 307);
  assert.equal(answer.headers.get("location"), "https://example.com/b.jpg");
  assert.equal(await worker.send("fetch", { request: image("https://example.com/b.jpg") }), undefined, "the second time it is left to the browser, so it can't go round in circles");
});

test("a picture that disappeared from its cache is asked for at its own site", async () => {
  const caches = fakeCaches();
  await lastVersion(caches);
  const worker = startWorker({ caches, stamp: NEW });
  await worker.tell();
  await (await caches.open("paperdesk-pictures")).delete("https://example.com/a.jpg");
  assert.equal((await worker.send("fetch", { request: image("https://example.com/a.jpg") })).status, 307);
  assert.equal(await worker.send("fetch", { request: image("https://example.com/a.jpg") }), undefined);
});

test("opens the installed page at once, whatever the network does", async () => {
  const caches = fakeCaches();
  await (await caches.open("reader-shell-NEW")).put("/index.html", basic("installed page", "text/html"));
  const never = () => new Promise(() => {});
  for (const fetch of [never, offline, async () => basic("Welcome to the hotel. Please sign in.", "text/html")]) {
    const worker = startWorker({ caches, fetch, stamp: NEW });
    assert.equal(await (await worker.send("fetch", { request: page })).text(), "installed page");
  }
});

test("the worker in charge never keeps a newer page: it would name scripts that may never arrive", async () => {
  const asked = [];
  const net = async (r) => { asked.push(r.url); return basic("newer page", "text/html"); };
  const caches = fakeCaches();
  const worker = startWorker({ caches, fetch: net, stamp: NEW });
  // Nothing installed (yet): the network's page is shown, and not kept.
  assert.equal(await (await worker.send("fetch", { request: page })).text(), "newer page");
  assert.equal(await text(caches, "reader-shell-NEW", "/index.html"), undefined);
  await (await caches.open("reader-shell-NEW")).put("/", basic("installed page", "text/html"));
  asked.length = 0;
  for (const url of [O + "/", O + "/?share-text=words", O + "/index.html", O + "/read"]) {
    assert.equal(await (await worker.send("fetch", { request: { ...page, url } })).text(), "installed page");
  }
  assert.deepEqual(asked, []);
  assert.equal(await text(caches, "reader-shell-NEW", "/"), "installed page");
});

test("a file opened in a tab of its own is not answered with the app", async () => {
  const worker = startWorker({ caches: fakeCaches(), stamp: NEW });
  for (const path of ["/licences.txt", "/typefaces.txt", "/extension/paperdesk-extension.zip"]) assert.equal(await worker.send("fetch", { request: { ...page, url: O + path } }), undefined, path);
});

test("a refresh that gets no answer is given up, or a new version could never take over", { timeout: 3000 }, async () => {
  const caches = fakeCaches(), given = [];
  await (await caches.open("reader-shell-NEW")).put("/boot.js", basic("installed"));
  // Never answers, and listens to nothing but the signal it was given.
  const fetch = (request, init) => new Promise((_, fail) => init?.signal?.addEventListener("abort", () => fail(init.signal.reason)));
  // The real one's timer doesn't keep Node running, and five seconds is long for a test.
  const AbortSignals = { timeout: (ms) => { given.push(ms); const stop = new AbortController(); setTimeout(() => stop.abort(), 5); return stop.signal; } };
  const worker = startWorker({ caches, fetch, stamp: NEW, globals: { AbortSignal: AbortSignals } });
  assert.equal(await (await worker.send("fetch", { request: file("/boot.js") })).text(), "installed"); // send waits for all the worker holds open
  assert.deepEqual(given, [5000]);
});

test("covers and icons are there without a connection", async () => {
  const caches = fakeCaches();
  await (await caches.open("reader-shell-NEW")).put("/covers/book.svg", basic("cover", "image/svg+xml"));
  const worker = startWorker({ caches, stamp: NEW });
  assert.equal(await (await worker.send("fetch", { request: file("/covers/book.svg") })).text(), "cover");
});
