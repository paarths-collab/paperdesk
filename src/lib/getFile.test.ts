import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFile } from "./getFile";

const PART = 4;
/** What the server does with a small file, in parts of four bytes. */
const server = (text: () => string, tag: () => string = () => "t1") => (path: string) => {
  const q = new URL(path, "http://x").searchParams, from = Number(q.get("from")), all = text();
  if (q.get("tag") && q.get("tag") !== tag()) return Response.json({ error: "Changed.", code: "network" }, { status: 409 });
  const part = all.slice(from, from + PART), next = from + part.length;
  return new Response(part, { headers: { "x-file-from": String(from), "x-file-size": String(all.length), "x-file-tag": tag(), "x-file-type": "application/epub+zip", "x-file-name": encodeURIComponent("कथा.epub"), "x-file-url": "https://a.example/k", ...(next < all.length ? { "x-file-next": String(next) } : {}) } });
};
const fails = (error: string, code: string, status: number, headers: Record<string, string> = {}) => Response.json({ error, code }, { status, headers });

describe("getting a file part by part", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { vi.useFakeTimers(); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  /** Lets the waiting times pass. */
  const run = async <T,>(p: Promise<T>): Promise<T> => { p.catch(() => {}); await vi.runAllTimersAsync(); return p; };

  it("joins the parts, keeps the name and says how far it is", async () => {
    fetchMock.mockImplementation(async (p: string) => server(() => "A whole book")(p));
    const seen: Array<[number, number | null]> = [];
    const { file, url } = await run(getFile("/api/catalogue/file?url=x", { onProgress: (a, b) => seen.push([a, b]) }));
    expect(await file.text()).toBe("A whole book");
    expect([file.name, file.type, url]).toEqual(["कथा.epub", "application/epub+zip", "https://a.example/k"]);
    expect(seen).toEqual([[4, 12], [8, 12], [12, 12]]);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/catalogue/file?url=x&from=0", "/api/catalogue/file?url=x&from=4&tag=t1", "/api/catalogue/file?url=x&from=8&tag=t1"]);
  });

  it("asks again for a part that got lost, and only for that part", async () => {
    let n = 0;
    fetchMock.mockImplementation(async (p: string) => { n++; if (n === 2) throw new TypeError("Failed to fetch"); if (n === 3) return fails("The site had a problem.", "network", 502); return server(() => "12345678")(p); });
    expect(await (await run(getFile("/api/f"))).file.text()).toBe("12345678");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/f?from=0", "/api/f?from=4&tag=t1", "/api/f?from=4&tag=t1", "/api/f?from=4&tag=t1"]);
  });

  it("starts again once when the file changed, then gives up with a way out", async () => {
    let text = "old text", tag = "a", n = 0;
    fetchMock.mockImplementation(async (p: string) => { if (++n === 2) { text = "new words!"; tag = "b"; } return server(() => text, () => tag)(p); });
    expect(await (await run(getFile("/api/f"))).file.text()).toBe("new words!");
    fetchMock.mockImplementation(async (p: string) => server(() => "12345678", () => "t" + ++n)(p));
    await expect(run(getFile("/api/f"))).rejects.toMatchObject({ code: "network", message: expect.stringContaining("choose it here") });
  });

  it("passes on what the server says, at once", async () => {
    fetchMock.mockResolvedValue(fails("That file isn't open to everyone.", "blocked", 502));
    await expect(run(getFile("/api/f"))).rejects.toMatchObject({ code: "blocked", message: "That file isn't open to everyone." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("waits when it is told to", async () => {
    fetchMock.mockResolvedValueOnce(fails("Too many files at once.", "network", 429, { "retry-after": "2" })).mockImplementation(async (p: string) => server(() => "abc")(p));
    expect(await (await run(getFile("/api/f"))).file.text()).toBe("abc");
  });

  it("tells a missing server and an ended session from trouble at the site", async () => {
    fetchMock.mockImplementation(async () => new Response("<!doctype html><title>App</title>"));
    await expect(run(getFile("/api/f"))).rejects.toMatchObject({ code: "no-server" });
    fetchMock.mockImplementation(async () => fails("Sign in to Paperdesk to continue.", "unauthorized", 401));
    await expect(run(getFile("/api/f"))).rejects.toMatchObject({ code: "unauthorized" });
    fetchMock.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(run(getFile("/api/f"))).rejects.toMatchObject({ code: "no-server" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops at once when asked", async () => {
    const stop = new AbortController();
    fetchMock.mockImplementation(async (p: string) => server(() => "12345678")(p));
    const p = getFile("/api/f", { signal: stop.signal, onProgress: () => stop.abort(new DOMException("Stopped", "AbortError")) });
    await expect(run(p)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
