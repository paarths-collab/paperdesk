import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest, type Env } from "./index";
import { MAX_PICTURE_BYTES, PICTURES_A_MINUTE, PICTURES_AT_ONCE, pictureKind, resetPictureLimit } from "./picture";
import { hang, html, installFetch, redirect } from "./testFetch";

const KEY = "reader-test-device-key-".padEnd(43, "x");
const hosted: Env = { READER_ACCESS_KEY: KEY, REQUIRE_AUTH: "true" };
const local: Env = { LOCAL_ONLY: "true" };
const PIC = "https://pictures.example.com/a.jpg";
const ask = (url: string | null, headers: Record<string, string> = {}, init: RequestInit = {}) =>
  new Request(`https://reader.example/api/picture${url === null ? "" : `?url=${encodeURIComponent(url)}`}`, { headers: { "x-paperdesk": "1", ...headers }, ...init });
const get = (url: string | null, env: Env = {}, headers: Record<string, string> = {}) => handleRequest(ask(url, headers), env);

const bytes = (text: string, size = 64) => { const b = new Uint8Array(size); [...text].forEach((c, i) => { b[i] = c.charCodeAt(0); }); return b; };
const JPEG = bytes("\xff\xd8\xff\xe0..JFIF"), PNG = bytes("\x89PNG\r\n\x1a\n");
const AVIF = bytes("\0\0\0\x20ftypmif1\0\0\0\0mif1avifmiaf"), WEBP = bytes("RIFF....WEBPVP8 ");
const picture = (body: Uint8Array | string, type: string, headers: Record<string, string> = {}) =>
  new Response(body as BodyInit, { headers: { ...(type ? { "content-type": type } : {}), ...headers } });
const problem = async (res: Response) => ({ status: res.status, ...(await res.json() as { code: string; error: string }) });

beforeEach(() => resetPictureLimit());
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("GET /api/picture", () => {
  it.each([
    ["jpeg", JPEG, "image/jpeg", "picture.jpg"],
    ["png", PNG, "image/png; charset=binary", "picture.png"],
    ["gif", bytes("GIF89a"), "image/gif", "picture.gif"],
    ["webp", WEBP, "image/webp", "picture.webp"],
    ["avif", AVIF, "IMAGE/AVIF", "picture.avif"],
    // What it is counts, not what the site calls it.
    ["webp", WEBP, "image/jpg", "picture.webp"],
  ])("hands out a %s, as a file that no page can show or run", async (kind, body, type, name) => {
    installFetch({ [PIC]: picture(body, type, { "set-cookie": "id=1", "cache-control": "public, max-age=999", "x-from": "site" }) });
    const res = await get(PIC);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(body);
    expect(Object.fromEntries(res.headers)).toEqual({
      "content-type": `image/${kind}`, "content-length": "64", "content-disposition": `attachment; filename="${name}"`,
      "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
      "cross-origin-resource-policy": "same-origin", "cache-control": "private, no-store",
    });
  });

  it("tells the site nothing about who asks", async () => {
    const net = installFetch({ [PIC]: picture(JPEG, "image/jpeg") });
    await get(PIC, {}, { cookie: "__Host-paperdesk=secret", referer: "https://reader.example/#/read/1", "accept-language": "hi", "user-agent": "Someone's phone" });
    const sent = net.calls[0].init.headers as Record<string, string>;
    expect(Object.keys(sent)).toEqual(["User-Agent", "Accept"]);
    expect(JSON.stringify(net.calls)).not.toMatch(/secret|#\/read|phone|x-paperdesk/i);
    // No robots.txt: this is a picture the article itself shows.
    expect(net.urls()).toEqual([PIC]);
  });

  it("follows a redirect to another public address, and checks where it leads", async () => {
    installFetch({ [PIC]: redirect("https://cdn.example.net/b.png"), "https://cdn.example.net/b.png": picture(PNG, "image/png") });
    expect((await get(PIC)).status).toBe(200);
    for (const to of ["http://169.254.169.254/latest/meta-data", "http://localhost:8080/", "https://[::1]/a.png", "http://10.0.0.7/a.png", "https://router.lan/a.png"]) {
      const net = installFetch({ [PIC]: redirect(to), [to]: picture(PNG, "image/png") });
      expect(await problem(await get(PIC)), to).toMatchObject({ status: 400, code: "not-public" });
      expect(net.urls()).toEqual([PIC]);
    }
    const port = installFetch({ [PIC]: redirect("https://example.net:8443/a.png") });
    expect(await problem(await get(PIC))).toMatchObject({ status: 400, code: "bad-url" });
    expect(port.urls()).toEqual([PIC]);
    installFetch({ [PIC]: redirect(PIC) });
    expect(await problem(await get(PIC))).toMatchObject({ status: 502, code: "network" });
  });

  it.each([
    [null, "bad-url"], ["", "bad-url"], ["  ", "bad-url"], ["a.jpg", "bad-url"], ["ftp://example.com/a.jpg", "bad-url"], ["file:///etc/passwd", "bad-url"], ["data:image/png;base64,AAAA", "bad-url"],
    ["https://me:pass@example.com/a.jpg", "bad-url"], ["https://example.com:8080/a.jpg", "bad-url"],
    ["http://127.0.0.1/a.jpg", "not-public"], ["http://2130706433/a.jpg", "not-public"], ["http://[::ffff:10.0.0.1]/a.jpg", "not-public"], ["http://169.254.169.254/a.jpg", "not-public"],
    ["http://localhost/a.jpg", "not-public"], ["https://printer/a.jpg", "not-public"], ["https://nas.local/a.jpg", "not-public"],
  ])("refuses the address %j without asking anyone", async (url, code) => {
    const net = installFetch({});
    expect(await problem(await get(url))).toMatchObject({ status: 400, code });
    expect(net.calls).toEqual([]);
  });

  it.each([
    ["a page", html("<p>hello</p>")],
    ["a page that is called a picture", picture("<!doctype html><script>alert(1)</script>", "image/png")],
    ["an SVG", picture('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', "image/svg+xml")],
    ["an SVG that is called a PNG", picture('<?xml version="1.0"?><svg/>', "image/png")],
    ["a picture that is called an SVG", picture(PNG, "image/svg+xml")],
    ["a picture that is called a page", picture(PNG, "text/html")],
    ["a picture that isn't called one", picture(PNG, "application/octet-stream")],
    ["a picture without a type", picture(PNG, "")],
    ["a PDF", picture("%PDF-1.7", "image/jpeg")],
    ["a film", picture(bytes("\0\0\0\x18ftypmp42\0\0\0\0mp42isom"), "image/avif")],
    ["a film whose name could pass for a kind of picture", picture(bytes("\0\0\0\x14ftypmp42avifmp42"), "image/avif")],
    ["nothing", picture("", "image/jpeg")],
  ])("refuses %s", async (_what, answer) => {
    installFetch({ [PIC]: answer });
    const res = await get(PIC);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await problem(res)).toMatchObject({ status: 422, code: "not-picture" });
  });

  it("refuses one that is too large, whether the site says so or not", async () => {
    installFetch({ [PIC]: picture(JPEG, "image/jpeg", { "content-length": String(MAX_PICTURE_BYTES + 1) }) });
    expect(await problem(await get(PIC))).toMatchObject({ status: 413, code: "too-big", error: expect.stringContaining("4 MB") });
    let sent = 0;
    const endless = new ReadableStream({ pull(c) { sent++; c.enqueue(sent === 1 ? JPEG : new Uint8Array(1024 * 1024)); } });
    installFetch({ [PIC]: new Response(endless, { headers: { "content-type": "image/jpeg" } }) });
    expect((await get(PIC)).status).toBe(413);
    expect(sent).toBeLessThan(8);
    installFetch({ [PIC]: picture(bytes("\xff\xd8\xff", MAX_PICTURE_BYTES), "image/jpeg") });
    expect((await get(PIC)).status).toBe(200);
  });

  it.each([[404, 410, "network"], [410, 410, "network"], [401, 502, "blocked"], [403, 502, "blocked"], [429, 502, "blocked"], [500, 502, "network"], [304, 502, "network"]])(
    "says what became of it when the site answers %i, and never that the person has to sign in", async (status, ours, code) => {
      installFetch({ [PIC]: new Response(null, { status }) });
      expect(await problem(await get(PIC))).toMatchObject({ status: ours, code });
    });

  it("gives up on a site that doesn't answer, or can't be reached", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("late", "TimeoutError")));
    installFetch({ [PIC]: hang });
    expect(await problem(await get(PIC))).toMatchObject({ status: 504, code: "timeout" });
    vi.restoreAllMocks();
    installFetch({ [PIC]: () => { throw new TypeError("fetch failed"); } });
    expect(await problem(await get(PIC))).toMatchObject({ status: 502, code: "network" });
  });

  it("stops asking the site when the app goes away", async () => {
    const leave = new AbortController();
    installFetch({ [PIC]: hang });
    const answer = handleRequest(ask(PIC, {}, { signal: leave.signal }), {});
    setTimeout(() => leave.abort(), 5);
    expect((await answer).status).toBe(504);
  });
});

describe("who may ask", () => {
  it("only someone who is signed in", async () => {
    const net = installFetch({ [PIC]: () => picture(JPEG, "image/jpeg") });
    expect((await get(PIC, hosted)).status).toBe(401);
    expect((await get(PIC, hosted, { authorization: "Bearer wrong" })).status).toBe(401);
    expect(net.calls).toEqual([]);
    expect((await get(PIC, hosted, { authorization: `Bearer ${KEY}` })).status).toBe(200);
  });

  it("only from the app itself, never by a link or another site", async () => {
    const net = installFetch({ [PIC]: () => picture(JPEG, "image/jpeg") });
    const at = (headers: Record<string, string>) => handleRequest(new Request(`http://localhost:5173/api/picture?url=${encodeURIComponent(PIC)}`, { headers }), local);
    expect((await at({})).status).toBe(403);
    expect((await at({ "sec-fetch-site": "none" })).status).toBe(403);
    expect((await at({ "x-paperdesk": "1", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await at({ "x-paperdesk": "1", origin: "https://other.example" })).status).toBe(403);
    expect((await at({ "x-paperdesk": "1", referer: "https://other.example/" })).status).toBe(403);
    expect((await handleRequest(new Request(`https://reader.example/api/picture?url=${encodeURIComponent(PIC)}`, { headers: { authorization: `Bearer ${KEY}` } }), hosted)).status).toBe(403);
    expect(net.calls).toEqual([]);
    expect((await at({ "x-paperdesk": "1", "sec-fetch-site": "same-origin", origin: "http://localhost:5173" })).status).toBe(200);
  });

  it("only to look, not to send", async () => {
    for (const method of ["POST", "PUT", "DELETE", "HEAD"]) {
      const res = await handleRequest(new Request(`https://reader.example/api/picture?url=${encodeURIComponent(PIC)}`, { method, headers: { "x-paperdesk": "1" } }), {});
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("GET");
    }
  });
});

describe("how many", () => {
  it("so many a minute, and says when the next may come", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const net = installFetch({ [PIC]: () => picture(JPEG, "image/jpeg") });
    for (let i = 0; i < PICTURES_A_MINUTE; i++) expect((await get(PIC)).status).toBe(200);
    vi.setSystemTime(Date.now() + 20_000);
    const res = await get(PIC);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("40");
    expect(net.calls).toHaveLength(PICTURES_A_MINUTE);
    vi.setSystemTime(Date.now() + 40_000);
    expect((await get(PIC)).status).toBe(200);
  });

  it("only a few at the same time, and a finished one makes room, also when it failed", async () => {
    const open: (() => void)[] = [];
    installFetch({ [PIC]: () => new Promise<Response>((ok) => { open.push(() => ok(new Response(null, { status: 500 }))); }) });
    const under = Array.from({ length: PICTURES_AT_ONCE }, () => get(PIC));
    await vi.waitFor(() => expect(open).toHaveLength(PICTURES_AT_ONCE));
    const extra = await get(PIC);
    expect([extra.status, extra.headers.get("retry-after")]).toEqual([429, "2"]);
    open.splice(0).forEach((f) => f());
    await Promise.all(under);
    installFetch({ [PIC]: picture(JPEG, "image/jpeg") });
    expect((await get(PIC)).status).toBe(200);
  });
});

describe("pictureKind", () => {
  it("copes with files that are cut off or make no sense", () => {
    for (const b of [new Uint8Array(0), new Uint8Array(3), bytes("RIFF", 6), bytes("....ftyp", 8), bytes("\xff\xff\xff\xffftyp", 12), bytes("\0\0\0\0ftypavif")]) expect(pictureKind(b)).toBeNull();
  });
});
