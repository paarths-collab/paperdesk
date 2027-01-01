import Dexie from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewDoc } from "./repo";

const MB = 1024 * 1024, HOUR = 3_600_000;

/** Cache Storage in memory, as far as it is used here. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const of = (name: string) => { if (!stores.has(name)) stores.set(name, new Map()); return stores.get(name)!; };
  return {
    open: async (name: string) => ({
      match: async (url: string) => of(name).get(url)?.clone(),
      put: async (url: string, res: Response) => { of(name).set(url, res); },
      delete: async (url: string) => of(name).delete(url),
      keys: async () => [...of(name).keys()].map((url) => ({ url })),
    }),
    delete: async (name: string) => stores.delete(name),
    addresses: () => [...of("paperdesk-pictures").keys()].sort(),
    get: (url: string) => of("paperdesk-pictures").get(url)?.clone(),
    wipe: () => stores.clear(),
  };
}
const target = (more: object) => Object.assign(new EventTarget(), more);
const pic = (name: string) => `https://pictures.example.com/${name}.jpg`;
const article = (id: string, ...pictures: string[]): NewDoc => ({
  id, kind: "article", title: id, author: "", siteName: "", url: "", sourceKey: `url:${id}`, html: `<p>Text of ${id}</p>${pictures.map((p) => `<img src="${pic(p)}" alt="" loading="lazy">`).join("")}`,
  text: `Text of ${id}`, words: 3, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
});
/** What the server says about a picture: its bytes, a number for a refusal, or anything else. */
type Answer = number | string | (() => Response | Promise<Response>);
const image = (bytes = 10) => {
  const res = new Response(new Uint8Array(10), { headers: { "content-type": "image/jpeg" } });
  // Large pictures only say that they are large.
  if (bytes !== 10) res.blob = async () => Object.defineProperty(new Blob(["x"], { type: "image/jpeg" }), "size", { value: bytes });
  return res;
};
const refusal = (status: number, headers = {}) => new Response(JSON.stringify({ code: "network", error: "No." }), { status, headers: { "content-type": "application/json", ...headers } });

let store: ReturnType<typeof fakeCaches>, told: unknown[], hear: (e: { data: object }) => void, asked: string[], server: Record<string, Answer>, most: number, disk: { quota?: number; usage?: number };
let net: EventTarget & { onLine: boolean; connection: EventTarget & { saveData: boolean; effectiveType: string }; serviceWorker: object; storage: object };
let page: EventTarget, place: { hash: string; hostname: string; protocol: string };
let keeper: typeof import("./pictureKeeper"), pictures: typeof import("./pictures"), repo: typeof import("./repo"), base: typeof import("./db");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  // A database of its own for every test: what an earlier one left running can't get in the way.
  Object.assign(Dexie.dependencies, { indexedDB: new IDBFactory(), IDBKeyRange });
  store = fakeCaches(); told = []; asked = []; server = {}; most = 0; disk = {};
  net = target({ onLine: true, connection: target({ saveData: false, effectiveType: "4g" }), serviceWorker: {}, storage: { estimate: async () => disk } }) as typeof net;
  page = new EventTarget(); place = { hash: "", hostname: "localhost", protocol: "http:" };
  vi.stubGlobal("caches", store); vi.stubGlobal("navigator", net); vi.stubGlobal("window", page); vi.stubGlobal("location", place);
  vi.stubGlobal("document", target({ visibilityState: "visible" }));
  vi.stubGlobal("localStorage", (() => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; })());
  vi.stubGlobal("BroadcastChannel", class { postMessage(x: unknown) { told.push(x); } addEventListener(_: string, f: typeof hear) { hear = f; } });
  let under = 0;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init: RequestInit) => {
    const url = new URL(path, "http://localhost").searchParams.get("url")!, name = url.replace(/^.*\/|\.jpg$/g, "");
    expect(new Headers(init.headers).get("x-paperdesk")).toBe("1");
    asked.push(name); most = Math.max(most, ++under);
    try {
      await new Promise((ok) => setImmediate(ok));
      const a = server[name];
      return typeof a === "function" ? await a() : typeof a === "number" ? (a < 1000 ? refusal(a) : image(a)) : image();
    } finally { under--; }
  }));
  vi.resetModules();
  [base, repo, pictures, keeper] = [await import("./db"), await import("./repo"), await import("./pictures"), await import("./pictureKeeper")];
});
afterEach(() => { base.db().close(); vi.unstubAllGlobals(); vi.useRealTimers(); });

/** Lets time go by, in steps: what a timer started may take a while, and may set the next. */
const later = async (ms: number) => { for (const step = Math.max(500, ms / 60); ms > 0; ms -= step) { await vi.advanceTimersByTimeAsync(Math.min(step, ms)); await settle(); } };
/** Lets the database and the work in the background finish. */
const settle = async (rounds = 60) => { for (let i = 0; i < rounds; i++) await new Promise((ok) => setImmediate(ok)); };
const start = async () => { keeper.startPictures(); await settle(); await later(4000); };
const open = async (id: string) => { place.hash = `#/read/${id}`; page.dispatchEvent(new Event("hashchange")); await settle(); await later(2000); };
const item = async (id: string) => (await pictures.itemPictures()).get(id);
const offline = async (id: string) => pictures.itemOffline(id, pictures.picturesOf((await repo.getDoc(id))!));

describe("picturesOf", () => {
  const of = (html: string, leadImage = "") => pictures.picturesOf({ html, leadImage });
  it("finds every picture once, as the browser asks for it", () => {
    expect(of('<p>a</p><img src="https://a.example/1.jpg" alt="x"><figure><IMG alt=\'5 > 4 "yes"\' src="https://a.example/2.jpg?w=1&amp;h=2#top"></figure><img src=https://a.example/3.jpg><img src="https://a.example/1.jpg">', "https://a.example/lead.jpg"))
      .toEqual(["https://a.example/lead.jpg", "https://a.example/1.jpg", "https://a.example/2.jpg?w=1&h=2", "https://a.example/3.jpg"]);
    expect(of('<img src="https://a.example/ä b.jpg">')).toEqual(["https://a.example/%C3%A4%20b.jpg"]);
  });
  it("leaves out what needs no copy or isn't a picture's address", () => {
    expect(of('<img src="data:image/png;base64,AAAA"><img src="/covers/a.svg"><img src=""><img alt="none"><imgx src="https://a.example/1.jpg"><a href="https://a.example/2.jpg">img src="https://a.example/3.jpg"</a>', "/covers/b.svg")).toEqual([]);
  });
  it("asks for http pictures by https, on a secure page and on this computer's own", () => {
    expect(of('<img src="http://a.example/1.jpg">')).toEqual(["https://a.example/1.jpg"]);
    Object.assign(place, { protocol: "https:", origin: "https://paperdesk.example" });
    expect(of('<img src="http://a.example/1.jpg"><img src="https://paperdesk.example/2.jpg">')).toEqual(["https://a.example/1.jpg"]);
  });
  it("is quick with a long book", () => {
    const html = `<p>${"word ".repeat(200)}</p><img alt="a > b" src="https://a.example/x.jpg">`.repeat(3000);
    const t = performance.now();
    expect(of(html)).toEqual(["https://a.example/x.jpg"]);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("keeping pictures", () => {
  it("keeps those of an item that is opened, under their own addresses, and leaves the item alone", async () => {
    await repo.saveDoc(article("a", "one", "two"));
    const before = [await base.db().docs.get("a"), await base.db().outbox.toArray()];
    await start();
    expect(asked).toEqual([]); // it was in the library before pictures were kept
    await open("a");
    expect(store.addresses()).toEqual([pic("one"), pic("two")]);
    const copy = store.get(pic("one"))!;
    expect(copy.headers.get("content-type")).toBe("image/jpeg");
    expect((await copy.blob()).size).toBe(10);
    expect(await pictures.keptPictures()).toEqual({ items: 1, pictures: 2, bytes: 20, todo: 0, asked: 0, later: 0, laterAsked: 0 });
    expect(await offline("a")).toEqual({ here: 2, not: 0 });
    expect([await base.db().docs.get("a"), await base.db().outbox.toArray()]).toEqual(before);
    expect(told).toContainEqual({ kept: pic("one") });
    await open("a");
    expect(asked).toHaveLength(2); // once is enough
  });

  it("keeps those of an item that is saved, here or on another device, without opening it", async () => {
    await start();
    await repo.saveDoc(article("a", "one"));
    await settle(); await later(2000);
    expect(store.addresses()).toEqual([pic("one")]);
    // An old item that comes in by sync is left until it is opened.
    await base.db().docs.put({ ...(await base.db().docs.get("a"))!, id: "old", html: article("x", "old").html, addedAt: Date.now() - 24 * HOUR });
    await settle(); await later(2000);
    expect(asked).toEqual(["one"]);
  });

  it("fetches a few at a time", async () => {
    await repo.saveDoc(article("a", ..."abcdefghijkl"));
    await keeper.keepOffline("a");
    expect(asked).toHaveLength(12);
    expect(most).toBe(3);
  });

  it("goes on where it was when the page is opened again", async () => {
    await repo.saveDoc(article("a", "one", "two", "three", "four"));
    server.four = () => { throw new TypeError("Failed to fetch"); };
    await keeper.keepOffline("a");
    expect(store.addresses()).toHaveLength(3);
    expect((await item("a"))?.todo).toBe("asked");
    delete server.four;
    asked.length = 0;
    vi.resetModules();
    keeper = await import("./pictureKeeper");
    await start();
    expect(asked).toEqual(["four"]);
    expect(store.addresses()).toHaveLength(4);
  });
});

describe("when it doesn't", () => {
  beforeEach(async () => { await repo.saveDoc(article("a", "one")); await start(); });

  it.each([
    ["the device saves data", () => { net.connection.saveData = true; }, "saving"],
    ["the line is very slow", () => { net.connection.effectiveType = "slow-2g"; }, "saving"],
    ["the switch is off", () => keeper.setKeepsPictures(false), "off"],
  ])("fetches nothing by itself when %s, but does what it is asked", async (_when, set, why) => {
    set();
    await open("a");
    expect(asked).toEqual([]);
    expect(keeper.pausedBy()).toBe(why);
    await keeper.keepOffline("a");
    expect(asked).toEqual(["one"]);
  });

  it("goes on when there is a connection again, or a better one", async () => {
    net.onLine = false;
    await open("a");
    await later(HOUR);
    expect(asked).toEqual([]);
    expect(keeper.pausedBy(true)).toBe("offline");
    net.onLine = true; net.connection.saveData = true;
    page.dispatchEvent(new Event("online"));
    await later(2000);
    expect(asked).toEqual([]);
    net.connection.saveData = false;
    net.connection.dispatchEvent(new Event("change"));
    await later(2000);
    expect(asked).toEqual(["one"]);
  });

  it.each([
    ["answers every address with the app itself", () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })],
    ["says there is no such page", () => new Response("Not found", { status: 404 })],
    ["is an older version that doesn't know pictures", () => refusal(404)],
  ])("stops quietly when the host %s", async (_what, answer) => {
    server.one = answer; server.two = answer;
    await repo.saveDoc(article("b", "two"));
    await open("a"); await open("b"); await later(24 * HOUR);
    expect(asked).toHaveLength(1);
    expect(keeper.pausedBy(true)).toBe("no-server");
    expect(store.addresses()).toEqual([]);
  });

  it("says when the next try is only some while away", async () => {
    server.one = 502;
    await open("a");
    expect(await offline("a")).toEqual({ here: 0, not: 0, todo: "auto", later: true });
    // Settings counts it as to come, and not as being fetched.
    expect(await pictures.keptPictures()).toMatchObject({ todo: 1, later: 1, laterAsked: 0 });
    delete server.one;
    await later(HOUR);
    expect(await offline("a")).toEqual({ here: 1, not: 0 });
  });

  it("waits longer and longer for a server that is down, and never keeps an error page", async () => {
    server.one = () => new Response("<h1>Bad gateway</h1>", { status: 502, headers: { "content-type": "text/html" } });
    await open("a");
    await later(HOUR);
    expect(asked.length).toBeGreaterThan(2);
    expect(asked.length).toBeLessThan(8);
    expect(store.addresses()).toEqual([]);
    delete server.one;
    page.dispatchEvent(new Event("online"));
    await later(2000);
    expect(store.addresses()).toEqual([pic("one")]);
  });

  it("goes on with other items when the server gives out at one", async () => {
    server.one = () => { throw new TypeError("Failed to fetch"); };
    await repo.saveDoc(article("b", "two"));
    await open("b"); // it is on the list, and newer
    await repo.saveDoc(article("c", "one"));
    await later(5 * 60_000);
    expect(store.addresses()).toEqual([pic("two")]);
    await later(24 * HOUR);
    expect(asked.length).toBeLessThan(35); // it tries again now and then
    delete server.one;
    await later(HOUR);
    expect(store.addresses()).toEqual([pic("one"), pic("two")]);
  });

  it("stops in the middle of an item when the device starts to save data, and goes on later", async () => {
    await repo.saveDoc(article("b", ..."bcdefghij"));
    server.d = () => { net.connection.saveData = true; return image(); };
    await open("b");
    expect(asked.length).toBeLessThan(7);
    expect((await pictures.keptPictures()).todo).toBe(1);
    net.connection.saveData = false;
    net.connection.dispatchEvent(new Event("change"));
    await later(2000);
    expect(store.addresses()).toHaveLength(9);
    expect(new Set(asked).size).toBe(9);
  });

  it("does what the server says when there were too many", async () => {
    let busy = true;
    server.one = () => (busy ? refusal(429, { "retry-after": "30" }) : image());
    await open("a");
    busy = false;
    await later(20_000);
    expect(asked).toHaveLength(1);
    await later(11_000);
    expect(store.addresses()).toEqual([pic("one")]);
  });
});

describe("pictures that can't be kept", () => {
  it.each([400, 410, 413, 422])("isn't asked for again after a %i, until the person asks", async (status) => {
    await repo.saveDoc(article("a", "one", "two"));
    server.two = status;
    await start();
    await open("a"); await open("a"); await later(48 * HOUR);
    expect(asked.filter((x) => x === "two")).toHaveLength(1);
    expect(await offline("a")).toEqual({ here: 1, not: 1 });
    delete server.two;
    await keeper.keepOffline("a");
    expect(await offline("a")).toEqual({ here: 2, not: 0 });
  });

  it("asks a site that doesn't answer a few times more, then leaves it alone", async () => {
    await repo.saveDoc(article("a", "one", "two"));
    server.two = 504;
    await start(); await open("a");
    expect(asked).toEqual(["one", "two"]);
    expect((await item("a"))?.todo).toBe("auto");
    await open("a"); // opening it again doesn't hurry the site
    expect(asked).toHaveLength(2);
    await later(11 * 60_000);
    expect(asked).toHaveLength(3);
    for (let i = 0; i < 24 * 5; i++) await later(HOUR);
    expect(asked).toHaveLength(6);
    expect(await offline("a")).toEqual({ here: 1, not: 1 });
  });
});

describe("removing them", () => {
  it("removes an item's pictures when it is gone for good, and not those that another item shows", async () => {
    await repo.saveDoc(article("a", "shared", "own")); await repo.saveDoc(article("b", "shared"));
    await keeper.keepOffline("a"); await keeper.keepOffline("b");
    expect(asked).toEqual(["shared", "own"]);
    expect(await pictures.keptPictures()).toEqual({ items: 2, pictures: 2, bytes: 20, todo: 0, asked: 0, later: 0, laterAsked: 0 });
    await repo.removeDoc("a");
    await pictures.tidyPictures();
    expect(store.addresses()).toHaveLength(2); // in the Trash: it can come back
    await base.db().docs.delete("a");
    await pictures.tidyPictures();
    expect(store.addresses()).toEqual([pic("shared")]);
    expect(await item("a")).toBeUndefined();
    expect(told.at(-1)).toEqual({});
  });

  it("removes them all, also one that is still coming in, and doesn't fetch them again by itself", async () => {
    await start();
    await repo.saveDoc(article("a", "one", "two"));
    await settle(); await later(2000);
    let answer: () => void = () => {};
    server.three = () => new Promise<Response>((ok) => { answer = () => ok(image()); });
    await repo.saveDoc(article("b", "three"));
    await settle(); await later(2000);
    await keeper.forgetPictures();
    answer();
    await settle(); await later(HOUR);
    expect(store.addresses()).toEqual([]);
    expect(await pictures.keptPictures()).toEqual({ items: 0, pictures: 0, bytes: 0, todo: 0, asked: 0, later: 0, laterAsked: 0 });
    expect(asked).toEqual(["one", "two", "three"]);
    await open("a");
    expect(store.addresses()).toEqual([pic("one"), pic("two")]);
  });

  it("leaves what is still to come when the person stops it", async () => {
    await repo.saveDoc(article("a", ..."abcdefgh")); await repo.saveDoc(article("b", "one"));
    server.d = async () => { await keeper.stopPictures(); return image(); };
    await start(); await keeper.keepWholeLibrary(); await later(HOUR);
    expect(asked.length).toBeLessThan(8);
    expect(await pictures.keptPictures()).toMatchObject({ items: 1, todo: 0 });
    delete server.d;
    await open("a");
    expect(await offline("a")).toEqual({ here: 8, not: 0 });
  });

  it("stops when another tab removes them", async () => {
    await repo.saveDoc(article("a", ..."abcdefgh"));
    server.d = async () => {
      // What the other tab does, and then says.
      await base.db().meta.where("key").startsWith("pictures:").delete();
      store.wipe();
      hear({ data: {} });
      return image();
    };
    await start(); await open("a"); await later(HOUR);
    expect(asked.length).toBeLessThan(8);
    expect(store.addresses()).toEqual([]);
    expect(await pictures.keptPictures()).toEqual({ items: 0, pictures: 0, bytes: 0, todo: 0, asked: 0, later: 0, laterAsked: 0 });
  });

  it("looks again at what the person asks for while it is at it", async () => {
    await repo.saveDoc(article("a", "one", "two"));
    server.one = 410;
    server.two = async () => { delete server.one; void keeper.keepOffline("a"); await settle(20); return image(); };
    await start(); await open("a");
    expect(asked).toEqual(["one", "two", "one"]);
    expect(await offline("a")).toEqual({ here: 2, not: 0 });
  });

  it("fetches them again when the browser cleared its caches", async () => {
    await repo.saveDoc(article("a", "one"));
    await start(); await open("a");
    store.wipe();
    await open("a");
    expect(store.addresses()).toEqual([pic("one")]);
    expect(await pictures.keptPictures()).toMatchObject({ pictures: 1, bytes: 10 });
  });

  it("forgets pictures the article no longer shows, and copies nobody wrote down", async () => {
    await repo.saveDoc(article("a", "one", "two"));
    await start(); await open("a");
    await (await store.open("paperdesk-pictures")).put(pic("orphan"), image());
    await repo.updateDoc("a", { html: article("a", "two", "new").html });
    await open("a");
    expect((await item("a"))?.here.map(([url]) => url)).toEqual([pic("two"), pic("new")]);
    await open("a");
    expect(store.addresses()).toEqual([pic("new"), pic("two")]);
  });
});

describe("room", () => {
  // A quarter of what the browser gives: 200 MB. Every picture takes 60 MB, so three fit.
  beforeEach(async () => {
    disk = { quota: 800 * MB, usage: 0 };
    for (const id of "abcde") { server[id] = 60 * MB; await repo.saveDoc(article(id, id)); }
    await start();
  });

  it("is made by the item that was read longest ago", async () => {
    for (const id of "abc") { await open(id); await later(1000); }
    await open("a"); await later(1000);
    await open("d");
    expect(store.addresses()).toEqual(["a", "c", "d"].map(pic));
    expect((await pictures.keptPictures()).bytes).toBe(180 * MB);
    expect(await item("b")).toMatchObject({ here: [] });
  });

  it("is made by items in the Trash first", async () => {
    for (const id of "abc") { await open(id); await later(1000); }
    await repo.removeDoc("c");
    await open("d");
    expect(store.addresses()).toEqual(["a", "b", "d"].map(pic));
  });

  it("isn't made by something newer: the whole library is kept as far as there is room, the last read first", async () => {
    for (const id of "edcba") { await repo.markOpened(id, Date.now()); await later(1000); }
    await keeper.keepWholeLibrary();
    expect(store.addresses()).toEqual(["a", "b", "c"].map(pic));
    expect((await pictures.keptPictures()).todo).toBe(0);
    expect(asked).toEqual(["a", "b", "c", "d"]); // it doesn't try what can't fit
  });

  it("isn't made for one item with a great many pictures, and what is older still gets what is left", async () => {
    await open("a"); await later(1000);
    server.small = 15 * MB;
    await repo.saveDoc(article("older", "small"));
    await later(1000);
    await repo.saveDoc(article("many", "b", "c", "d", "e"));
    await later(3000);
    expect(store.addresses()).toEqual(["a", "b", "c", "small"].map(pic));
    expect((await pictures.keptPictures()).todo).toBe(0);
  });

  it("is left for the library itself on a device that is nearly full", async () => {
    disk = { quota: 800 * MB, usage: 760 * MB };
    await open("a");
    expect(store.addresses()).toEqual([]);
  });

  it("is given back when the device is full and the library has something to save", async () => {
    for (const id of "abc") { await open(id); await later(1000); }
    expect(base.mapStorageError(new Error("something else"))).toBeInstanceOf(Error);
    await settle();
    expect(store.addresses()).toHaveLength(3);
    base.mapStorageError(Object.assign(new Error("full"), { name: "QuotaExceededError" }));
    await settle();
    expect(store.addresses()).toEqual([pic("c")]);
  });

  it("runs out without a fuss when the browser says so", async () => {
    const real = store.open;
    store.open = async (name) => ({ ...await real(name), put: async () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); } });
    await open("a");
    expect(store.addresses()).toEqual([]);
    expect(await item("a")).toMatchObject({ here: [], not: [] });
    expect((await item("a"))?.todo).toBeUndefined();
  });
});
