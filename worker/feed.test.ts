// The feed and book routes: the guard, limits, passwords, parts, and the sources' own rules. No real site is called.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutAtItem, fitting, MAX_FEED_BYTES, type FeedAnswer } from "./feed";
import { handleRequest, type Env } from "./index";
import { decodeText, listedHost, paced, resetPace } from "./outside";
import { PART_BYTES } from "./catalogue";
import { installFetch, redirect } from "./testFetch";

const env: Env = { LOCAL_ONLY: "true" };
const own = { "x-paperdesk": "1" };
const ask = (path: string, e: Env = env, headers: Record<string, string> = own) => handleRequest(new Request(`http://localhost${path}`, { headers }), e);
const feed = (url: string, more = "") => `/api/feed?url=${encodeURIComponent(url)}${more}`;
const cat = (url: string) => `/api/catalogue?url=${encodeURIComponent(url)}`;
const file = (url: string, start = 0) => `/api/catalogue/file?url=${encodeURIComponent(url)}&start=${start}`;
const RSS = '<rss version="2.0"><channel><title>t</title></channel></rss>';
const ok = (body: BodyInit | null, headers: Record<string, string> = {}, status = 200) => new Response(body, { status, headers });

beforeEach(() => resetPace(0));
afterEach(() => vi.unstubAllGlobals());

describe("/api/feed", () => {
  it("is only for the app, signed in, and only for public addresses, checked again after a redirect", async () => {
    const f = installFetch({ "https://a.org/feed": redirect("http://127.0.0.1/x") });
    expect((await ask(feed("https://a.org/feed"), env, {})).status).toBe(403);
    expect((await ask(feed("https://a.org/feed"), { REQUIRE_AUTH: "true", READER_ACCESS_KEY: "k".repeat(43) })).status).toBe(401);
    expect(((await (await ask(feed("http://10.0.0.1/"))).json()) as { code: string }).code).toBe("not-public");
    expect(((await (await ask(feed("https://a.org/feed"))).json()) as { code: string }).code).toBe("not-public");
    expect(f.urls()).toEqual(["https://a.org/feed"]);
  });
  it("sends the validators as they were, says what moved for good and hands on the timing", async () => {
    const f = installFetch({
      "https://a.org/old": redirect("https://a.org/new", 301),
      "https://a.org/new": ok(RSS, { etag: "abc", "cache-control": "max-age=600", "content-type": "application/rss+xml" }),
      "https://a.org/temp": redirect("https://a.org/new", 302),
      "https://a.org/same": ok(null, {}, 304),
      "https://a.org/busy": ok("", { "retry-after": "120" }, 429),
    });
    const moved = (await (await ask(feed("https://a.org/old", "&etag=W%2F%22x"))).json()) as FeedAnswer;
    expect(moved).toMatchObject({ status: 200, url: "https://a.org/new", moved: true, etag: "abc", maxAge: 600, text: RSS });
    expect(new Headers(f.calls[0].init.headers).get("if-none-match")).toBe('W/"x');
    expect(((await (await ask(feed("https://a.org/temp"))).json()) as FeedAnswer).moved).toBe(false);
    expect(((await (await ask(feed("https://a.org/same"))).json()) as FeedAnswer).status).toBe(304);
    expect((await (await ask(feed("https://a.org/busy"))).json()) as FeedAnswer).toMatchObject({ status: 429, retryAfter: 120 });
  });
  it("reports a bot check as one", async () => {
    installFetch({ "https://a.org/a": ok("<!DOCTYPE html><title>Just a moment...</title>"), "https://a.org/b": ok("", { "cf-mitigated": "challenge" }, 403) });
    for (const path of ["a", "b"]) {
      const res = await ask(feed(`https://a.org/${path}`));
      expect(await res.json()).toMatchObject({ code: "blocked", error: "This site turned the automatic request away." });
    }
  });
  it("cuts a long feed after its last whole item", async () => {
    const item = `<item><title>${"x".repeat(1000)}</title></item>`;
    installFetch({ "https://a.org/long": ok(`<rss><channel>${item.repeat(Math.ceil(MAX_FEED_BYTES / item.length) + 5)}</channel></rss>`) });
    const { text } = (await (await ask(feed("https://a.org/long"))).json()) as FeedAnswer;
    expect(text.length).toBeLessThanOrEqual(MAX_FEED_BYTES + 20);
    expect(text.endsWith("</title></item></channel></rss>")).toBe(true);
    expect(cutAtItem('<feed xmlns="x"><entry></entry><entry><tit')).toBe('<feed xmlns="x"><entry></entry></feed>');
    expect(cutAtItem('{"version":"v","items":[{"a":"}"},{"b":[1]},{"c":"')).toBe('{"version":"v","items":[{"a":"}"},{"b":[1]}]}');
    expect(new TextEncoder().encode(JSON.stringify(fitting(`<rss><channel>${"<item>\n\n\n</item>".repeat(300_000)}`, true))).byteLength).toBeLessThanOrEqual(4_400_000);
  });
  it("reads any encoding as UTF-8", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]), "")).toBe("a");
    expect(decodeText(new TextEncoder().encode("é"), "text/xml; charset=iso-8859-1")).toBe("é");
    expect(decodeText(new Uint8Array([0x3c, 0xe9, 0x3e]), "text/xml; charset=iso-8859-1")).toBe("<é>");
    expect(decodeText(new Uint8Array([0x93, 0x61, 0x94]), "")).toBe("“a”");
  });
  it("asks arXiv one at a time, three seconds apart, for everybody", async () => {
    resetPace(0.01);
    const starts: number[] = [];
    const go = () => paced(new URL("https://rss.arxiv.org/x"), AbortSignal.timeout(2000), async () => { starts.push(Date.now()); });
    await Promise.all([go(), go(), paced(new URL("https://export.arxiv.org/y"), AbortSignal.timeout(2000), async () => { starts.push(Date.now()); })]);
    expect(starts[2] - starts[0]).toBeGreaterThanOrEqual(55);
  });
});

describe("/api/catalogue", () => {
  it("doesn’t call a source that wants a contact when none is set, and names us when one is", async () => {
    const f = installFetch({ "https://www.gutenberg.org/ebooks.opds/": ok("<feed/>") });
    expect(await (await ask(cat("https://www.gutenberg.org/ebooks.opds/"))).json()).toMatchObject({ code: "no-contact" });
    expect((await ask(file("https://www.gutenberg.org/ebooks/1.epub.images"))).status).toBe(409);
    expect(f.calls).toHaveLength(0);
    await ask(cat("https://www.gutenberg.org/ebooks.opds/"), { ...env, READER_CONTACT: "https://me.example/contact" });
    expect(new Headers(f.calls[0].init.headers).get("user-agent")).toBe("Paperdesk/0.1 (book catalogue reader; +https://me.example/contact)");
  });
  it("sends the password only to the address it was typed for, and tells their 401 without a 401 of ours", async () => {
    const f = installFetch({ "https://a.org/opds": redirect("https://b.org/opds"), "https://b.org/opds": ok("no", {}, 401) });
    const res = await ask(cat("https://a.org/opds"), env, { ...own, "x-catalogue-auth": "Basic YTo=" });
    expect([res.status, ((await res.json()) as { status: number }).status]).toEqual([200, 401]);
    expect(f.calls.map((c) => new Headers(c.init.headers).get("authorization"))).toEqual(["Basic YTo=", null]);
  });
  it("refuses a home server unless the owner listed it", async () => {
    const f = installFetch({ "http://192.168.1.5:8080/opds": ok("<feed/>"), "http://192.168.1.5:8080/away": redirect("http://192.168.1.9/x"), "https://a.org/in": redirect("http://192.168.1.5:8080/opds") });
    const listed = { ...env, CATALOGUE_PRIVATE_HOSTS: "nas.lan, 192.168.1.5:8080" };
    expect((await ask(cat("http://192.168.1.5:8080/opds"))).status).toBe(400);
    expect((await ask(cat("http://192.168.1.5/opds"))).status).toBe(400);
    expect((await ask(cat("http://192.168.1.5:8080/opds"), listed)).status).toBe(200);
    // Neither from the listed server to another private one, nor from a public one to it.
    expect((await ask(cat("http://192.168.1.5:8080/away"), listed)).status).toBe(400);
    expect((await ask(cat("https://a.org/in"), listed)).status).toBe(400);
    expect(f.urls()).toEqual(["http://192.168.1.5:8080/opds", "http://192.168.1.5:8080/away", "https://a.org/in"]);
    expect(listedHost(new URL("http://nas.lan:25600/"), "nas.lan")).toBe(true);
  });
  it("hands a file over in parts, by Range or by cutting, and stops at 60 MB", async () => {
    const big = new Uint8Array(PART_BYTES + 10).fill(7);
    const f = installFetch({
      "https://a.org/r": (_u, init) => ok(big.slice(PART_BYTES), { "content-range": `bytes ${PART_BYTES}-${PART_BYTES + 9}/${big.length}`, "content-type": "application/epub+zip", "x-asked": new Headers(init.headers).get("range")! }, 206),
      "https://a.org/whole": () => ok(big.slice(), { "content-length": String(big.length) }),
      "https://a.org/huge": ok("x", { "content-range": "bytes 0-0/90000000" }, 206),
    });
    const ranged = await ask(file("https://a.org/r", PART_BYTES));
    expect([ranged.status, (await ranged.arrayBuffer()).byteLength, ranged.headers.get("x-total"), ranged.headers.get("x-type")]).toEqual([200, 10, String(big.length), "application/epub+zip"]);
    expect(new Headers(f.calls[0].init.headers).get("range")).toBe(`bytes=${PART_BYTES}-${2 * PART_BYTES - 1}`);
    expect((await (await ask(file("https://a.org/whole"))).arrayBuffer()).byteLength).toBe(PART_BYTES);
    expect((await (await ask(file("https://a.org/whole", PART_BYTES))).arrayBuffer()).byteLength).toBe(10);
    expect((await ask(file("https://a.org/huge"))).status).toBe(413);
  });
});
