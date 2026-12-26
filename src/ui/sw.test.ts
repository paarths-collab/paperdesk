import { afterEach, describe, expect, it, vi } from "vitest";
import src from "../../public/sw.js?raw";
import { ERROR_MESSAGES, messageFor } from "./errors";
import { ReaderError, type ReaderErrorCode } from "../lib/types";

// public/sw.js is a plain script: load it without a service-worker global and take out its routing function.
const { strategyFor } = new Function(`${src}; return { strategyFor };`)() as {
  strategyFor: (req: { url: string; method: string; mode?: string; destination?: string }, origin: string) => string | null;
};
const O = "https://reader.example";
const get = (path: string, mode = "cors") => strategyFor({ url: O + path, method: "GET", mode }, O);

afterEach(() => vi.unstubAllGlobals());

const { networkFirst, cacheFirst } = new Function(`${src}; return { networkFirst, cacheFirst };`)() as {
  networkFirst: (request: Request) => Promise<Response>;
  cacheFirst: (request: Request) => Promise<Response>;
};

describe("service worker resilience", () => {
  const req = () => new Request(O + "/");
  it("still serves a successful network response when cache storage is unavailable", async () => {
    vi.stubGlobal("caches", { open: vi.fn().mockRejectedValue(new Error("storage denied")) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("online")));
    expect(await (await networkFirst(req())).text()).toBe("online");
    expect(await (await cacheFirst(req())).text()).toBe("online");
  });
  it("does not replace a successful network response with old content when caching fails", async () => {
    vi.stubGlobal("caches", { open: async () => ({ put: async () => { throw new Error("full"); }, match: async () => new Response("old") }) });
    const res = new Response("new", { headers: { "content-type": "text/html" } });
    Object.defineProperty(res, "type", { value: "basic" });
    vi.stubGlobal("fetch", vi.fn(async () => res));
    expect(await (await networkFirst(req())).text()).toBe("new");
  });
  it("serves the installed shell during network failure or a hosting outage", async () => {
    vi.stubGlobal("caches", { open: async () => ({ match: async () => new Response("offline app") }) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await (await networkFirst(req())).text()).toBe("offline app");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("outage", { status: 503 })));
    expect(await (await networkFirst(req())).text()).toBe("offline app");
  });
  it("serves precached lazy chunks without using the network", async () => {
    vi.stubGlobal("caches", { open: async () => ({ match: async () => new Response("editor chunk") }) });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await (await cacheFirst(new Request(O + "/assets/Notes-hash.js"))).text()).toBe("editor chunk");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("service worker routing", () => {
  it("never handles /api", () => {
    expect(get("/api/fetch?url=x")).toBeNull();
    expect(get("/api/health")).toBeNull();
    expect(get("/api")).toBeNull();
    expect(get("/api/fetch", "navigate")).toBeNull();
    expect(strategyFor({ url: O + "/api/x", method: "POST" }, O)).toBeNull();
  });
  it("network first for pages, cache first for built assets", () => {
    expect(get("/", "navigate")).toBe("shell");
    expect(get("/index.html")).toBe("shell");
    expect(get("/assets/index-abc123.js")).toBe("asset");
    expect(get("/icons/icon-192.png")).toBe("static");
    expect(get("/manifest.webmanifest")).toBe("static");
    expect(get("/covers/book.svg")).toBe("static");
  });
  it("looks for its own copy of a picture from another site, and only of a picture", () => {
    const from = (url: string, destination: string, method = "GET") => strategyFor({ url, method, destination }, O);
    expect(from("https://example.com/a.jpg", "image")).toBe("picture");
    expect(from("https://example.com/a.jpg", "image", "POST")).toBeNull();
    expect(from("http://example.com/a.jpg", "image")).toBeNull();
    expect(from("https://example.com/a.js", "script")).toBeNull();
    expect(from("https://example.com/a.woff2", "font")).toBeNull();
    expect(from("https://example.com/feed", "")).toBeNull();
    expect(from(O + "/api/picture?url=x", "image")).toBeNull();
  });
  it("leaves other sites, other methods and unknown files to the browser", () => {
    expect(strategyFor({ url: "https://fonts.gstatic.com/a.woff2", method: "GET" }, O)).toBeNull();
    expect(strategyFor({ url: "https://x.supabase.co/rest/v1/docs", method: "GET" }, O)).toBeNull();
    expect(strategyFor({ url: O + "/assets/a.js", method: "POST" }, O)).toBeNull();
    expect(get("/sw.js")).toBeNull();
  });
  it("only skips waiting when the page asks", () => {
    expect(src).not.toMatch(/install[\s\S]{0,200}skipWaiting\(\)/);
    expect(src).toContain('if (type === "SKIP_WAITING") self.skipWaiting();');
  });
});

describe("error messages", () => {
  it("has plain English for every code", () => {
    const codes: ReaderErrorCode[] = ["blocked", "robots", "not-public", "not-html", "too-big", "timeout", "network", "no-article", "no-server", "quota", "unauthorized", "bad-url"];
    for (const c of codes) {
      expect(ERROR_MESSAGES[c].length).toBeGreaterThan(20);
      expect(messageFor(new ReaderError(c, "raw"))).not.toBe("raw");
    }
    expect(messageFor(new ReaderError("not-html", "That link is a PDF file (application/pdf), not a web page."))).toContain("application/pdf");
    expect(messageFor(new Error("Something specific"))).toBe("Something specific");
    expect(messageFor({ name: "QuotaExceededError" })).toBe(ERROR_MESSAGES.quota);
  });
});
