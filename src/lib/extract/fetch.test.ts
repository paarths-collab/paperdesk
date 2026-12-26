import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";


import { fetchPage } from "./fetch";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("fetchPage", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  it("calls /api/fetch with the encoded URL without sending a password", async () => {
    fetchMock.mockResolvedValue(json({ html: "<p>hi</p>", url: "https://example.com/final", contentType: "text/html" }));
    const r = await fetchPage("https://example.com/a?b=1&c=2");
    expect(r).toEqual({ html: "<p>hi</p>", url: "https://example.com/final" });
    const [u, init] = fetchMock.mock.calls[0];
    expect(u).toBe("/api/fetch?url=" + encodeURIComponent("https://example.com/a?b=1&c=2"));
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });

  it("sends no Authorization header in local mode", async () => {
    fetchMock.mockResolvedValue(json({ html: "x", url: "" }));
    const r = await fetchPage("example.com/a");
    expect(r.url).toBe("https://example.com/a");
    expect(fetchMock.mock.calls[0][1].credentials).toBe("omit");
  });

  it("maps network failure, 404 and non-JSON replies to no-server", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server" });
    fetchMock.mockResolvedValueOnce(new Response("<html>Not found</html>", { status: 404 }));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server" });
    fetchMock.mockResolvedValueOnce(new Response("<!doctype html><title>App</title>", { status: 200 }));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server" });
    fetchMock.mockResolvedValueOnce(json({ something: "else" }));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server" });
  });

  it("says it is the connection when there is none", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("navigator", { onLine: false });
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server", message: expect.stringContaining("You’re offline") });
    vi.stubGlobal("navigator", { onLine: true });
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "no-server", message: expect.not.stringContaining("offline") });
  });

  it("gives up on a connection that doesn't answer", async () => {
    vi.useFakeTimers();
    // Without a signal nothing ever ends the wait, as with a real connection that hangs.
    fetchMock.mockImplementation((_u: string, init: RequestInit) => new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError")))));
    let ended: { code?: string; message?: string } | undefined;
    fetchPage("https://example.com").catch((e) => { ended = e; });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(ended).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toMatchObject({ code: "no-server", message: expect.stringContaining("Paste the article instead") });
    vi.useRealTimers();
  });

  it("keeps the server's own error code and words", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "The site refused the request.", code: "blocked" }, 502));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "blocked", message: "The site refused the request." });
    fetchMock.mockResolvedValueOnce(json({ error: "Took too long.", code: "weird" }, 504));
    await expect(fetchPage("https://example.com")).rejects.toMatchObject({ code: "timeout" });
  });

  it("rejects bad URLs before calling the server, and passes aborts through", async () => {
    await expect(fetchPage("ftp://x")).rejects.toMatchObject({ code: "bad-url" });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    await expect(fetchPage("https://example.com", { signal: new AbortController().signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
