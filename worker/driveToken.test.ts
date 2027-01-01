import { afterEach, describe, expect, it, vi } from "vitest";
import { handleRequest, type Env } from "./index";
import { forgetKept, NOT_OPEN, PART } from "./sharedFile";

const LOCAL: Env = { LOCAL_ONLY: "true" };
const KEYS: Env = { ...LOCAL, DROPBOX_APP_KEY: "dbx", GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "very-secret" };
const req = (path: string, init?: RequestInit) => new Request(`http://localhost:5173/api/import/${path}`, { ...init, headers: { host: "localhost:5173", ...init?.headers } });
const ask = async (path: string, env: Env, init?: RequestInit) => { const r = await handleRequest(req(path, init), env); return { r, body: await r.clone().json().catch(() => null) }; };
afterEach(() => { vi.unstubAllGlobals(); forgetKept(); });

describe("what is set up", () => {
  it("says nothing is, without keys, and never says the secret", async () => {
    expect((await ask("config", LOCAL)).body).toEqual({ dropbox: null, google: null });
    expect((await ask("config", { ...LOCAL, GOOGLE_CLIENT_ID: "cid" })).body).toEqual({ dropbox: null, google: null });
    const full = (await ask("config", KEYS)).body;
    expect(full).toEqual({ dropbox: "dbx", google: "cid" });
    expect(JSON.stringify(full)).not.toContain("secret");
  });
  it("is only for the signed-in person", async () => {
    const hosted: Env = { ...KEYS, LOCAL_ONLY: "false", READER_ACCESS_KEY: "a".repeat(40), NEON_DATABASE_URL: "postgres://x" };
    expect((await ask("config", hosted)).r.status).toBe(401);
  });
});

const CODE = { code: "4/abc", verifier: "v".repeat(50), redirectUri: "https://read.example.com/pick/google.html" };
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the Google token", () => {
  it("trades the code with the secret and hands back only the token", async () => {
    const google = vi.fn(async (_: string, init: RequestInit) => { expect(String(init.body)).toContain("client_secret=very-secret"); return new Response(JSON.stringify({ access_token: "tok", expires_in: 3599, refresh_token: "never" })); });
    vi.stubGlobal("fetch", google);
    expect((await ask("drive-token", KEYS, post(CODE))).body).toEqual({ token: "tok", expiresIn: 3599 });
    expect(google.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/token");
  });
  it("refuses what isn't complete, and passes on no detail of Google's refusals", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_client", error_description: "project 123" }), { status: 401 })));
    for (const bad of [{}, { ...CODE, verifier: "short" }, { ...CODE, redirectUri: "https://evil.example/x" }]) expect((await ask("drive-token", KEYS, post(bad))).r.status).toBe(400);
    const { r, body } = await ask("drive-token", KEYS, post(CODE));
    expect(r.status).toBe(400);
    expect(body.error).toContain("Google settings");
    expect(body.error).not.toContain("123");
    expect((await ask("drive-token", LOCAL, post(CODE))).r.status).toBe(404);
  });
});

const DBX = "https://www.dropbox.com/s/abc/My%20book.epub?dl=1";
const file = (bytes: number | string, type = "application/epub+zip") => new Response(typeof bytes === "string" ? bytes : new Uint8Array(bytes).fill(7), { headers: { "content-type": type, "content-disposition": "attachment; filename=\"Mybook.epub\"; filename*=UTF-8''My%20book.epub" } });
const get = (url: string, part = 0) => handleRequest(req(`file?url=${encodeURIComponent(url)}&part=${part}`), LOCAL);

describe("a shared file", () => {
  it("follows Dropbox to its file and hands it on in parts that join to the whole", async () => {
    const fetcher = vi.fn(async (url: string) => (url === DBX ? new Response(null, { status: 302, headers: { location: "https://dl.dropboxusercontent.com/f" } }) : file(PART + 10)));
    vi.stubGlobal("fetch", fetcher);
    const first = await get(DBX), second = await get(DBX, 1);
    expect(first.headers.get("x-file-size")).toBe(String(PART + 10));
    expect(decodeURIComponent(first.headers.get("x-file-name")!)).toBe("My book.epub");
    expect((await first.arrayBuffer()).byteLength + (await second.arrayBuffer()).byteLength).toBe(PART + 10);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([
    ["a web page", () => file("<!DOCTYPE html><p>Sign in</p>", "text/html")],
    ["a page called something else", () => file("  <html>", "application/octet-stream")],
    ["a way to Google's sign-in", () => new Response(null, { status: 302, headers: { location: "https://accounts.google.com/x" } })],
    ["an elsewhere", () => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } })],
    ["not found", () => new Response("no", { status: 404 })],
  ])("never hands on %s", async (_, answer) => {
    vi.stubGlobal("fetch", vi.fn(async () => answer()));
    const r = await get("https://docs.google.com/document/d/abcdefghij123/export?format=epub");
    expect((await r.json()).error).toBe(NOT_OPEN);
  });
  it("fetches nothing but rewritten share links, and nothing too large", async () => {
    const fetcher = vi.fn(async () => file(41 * 1024 * 1024));
    vi.stubGlobal("fetch", fetcher);
    for (const url of ["https://example.com/a.epub", "https://docs.google.com/document/d/abcdefghij123/edit", "http://127.0.0.1/x", ""]) expect((await get(url)).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await (await get(DBX)).json()).error).toContain("40 MB");
    expect((await get(DBX, 3)).status).toBeGreaterThanOrEqual(400);
  });
});
