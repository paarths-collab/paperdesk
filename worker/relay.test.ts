import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FetchError } from "./errors";
import { FILE_PART, fileName, forgetFiles, MAX_HELD, relay } from "./relay";
import { installFetch, redirect, type Route } from "./testFetch";

const signal = () => new AbortController().signal;
/** Bytes that differ from place to place, so that parts joined in the wrong order would show. */
const made = (n: number, seed = 1) => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 997) b[i] = (i / 997 + seed) % 251; b.set([0x50, 0x4b, 3, 4]); return b; };
const asked = (init: RequestInit) => new Headers(init.headers);

/** A site that can send pieces of a file. */
const pieces = (bytes: Uint8Array, extra: Record<string, string> = { etag: '"one"' }): Route => (_url, init) => {
  const m = /^bytes=(\d+)-(\d+)$/.exec(asked(init).get("range") ?? "");
  if (!m) return new Response(bytes as BodyInit, { headers: { "content-type": "application/epub+zip", ...extra } });
  const from = Number(m[1]), to = Math.min(Number(m[2]), bytes.length - 1);
  if (from >= bytes.length) return new Response(null, { status: 416, headers: { "content-range": `bytes */${bytes.length}` } });
  return new Response(bytes.slice(from, to + 1) as BodyInit, { status: 206, headers: { "content-type": "application/epub+zip", "content-range": `bytes ${from}-${to}/${bytes.length}`, ...extra } });
};

/** What the app does: ask for part after part. */
async function whole(target: string, options: Partial<Parameters<typeof relay>[1]> = {}) {
  const got: Uint8Array[] = [];
  let from = 0, tag = "", last: Response;
  for (;;) {
    last = await relay(target, { signal: signal(), ...options, from, tag });
    got.push(new Uint8Array(await last.arrayBuffer()));
    tag ||= last.headers.get("x-file-tag")!;
    const next = last.headers.get("x-file-next");
    if (!next) break;
    from = Number(next);
  }
  const bytes = new Uint8Array(got.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of got) { bytes.set(b, at); at += b.length; }
  return { bytes, parts: got.length, last };
}
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const failure = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as FetchError; } throw new Error("It should have failed."); };

beforeEach(forgetFiles);
afterEach(() => vi.unstubAllGlobals());

describe("handing on a file", () => {
  it("gives a small file in one part, as a download that nothing can run", async () => {
    installFetch({ "https://books.example/b/12.epub": new Response("<svg onload=alert(1)>", { headers: { "content-type": "image/svg+xml", "content-disposition": 'attachment; filename="A book.epub"', "set-cookie": "a=b" } }) });
    const r = await relay("https://books.example/b/12.epub", { signal: signal() });
    expect(await r.text()).toBe("<svg onload=alert(1)>");
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toBe("attachment");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect([r.headers.get("x-file-type"), r.headers.get("x-file-size"), r.headers.get("x-file-next"), decodeURIComponent(r.headers.get("x-file-name")!)]).toEqual(["image/svg+xml", "21", null, "A book.epub"]);
  });

  it("asks a site that can send pieces for one piece at a time", async () => {
    const book = made(FILE_PART * 2 + 1234), net = installFetch({ "https://books.example/big.epub": pieces(book) });
    const got = await whole("https://books.example/big.epub");
    expect(got.parts).toBe(3);
    expect(same(got.bytes, book)).toBe(true);
    expect(net.calls.map((c) => asked(c.init).get("range"))).toEqual([`bytes=0-${FILE_PART - 1}`, `bytes=${FILE_PART}-${FILE_PART * 2 - 1}`, `bytes=${FILE_PART * 2}-${FILE_PART * 3 - 1}`]);
    expect(asked(net.calls[0].init).get("accept-encoding")).toBe("identity");
  });

  it("fetches a file once from a site that can't, and forgets it after the last part", async () => {
    const book = made(FILE_PART * 2 + 9), net = installFetch({ "https://plain.example/b.pdf": new Response(book as BodyInit, { headers: { "content-type": "application/pdf" } }) });
    const got = await whole("https://plain.example/b.pdf");
    expect([got.parts, net.calls.length, same(got.bytes, book)]).toEqual([3, 1, true]);
    await relay("https://plain.example/b.pdf", { signal: signal(), from: FILE_PART });
    expect(net.calls.length).toBe(2);
  });

  it("goes on when the server has forgotten the file in between, but never joins two different files", async () => {
    let book = made(FILE_PART + 50);
    installFetch({ "https://plain.example/b.pdf": () => new Response(book as BodyInit, { headers: { "content-type": "application/pdf" } }) });
    const first = await relay("https://plain.example/b.pdf", { signal: signal() }), tag = first.headers.get("x-file-tag")!;
    forgetFiles();
    const second = await relay("https://plain.example/b.pdf", { signal: signal(), from: FILE_PART, tag });
    expect((await second.arrayBuffer()).byteLength).toBe(50);
    book = made(FILE_PART + 50, 7);
    const e = await failure(relay("https://plain.example/b.pdf", { signal: signal(), from: FILE_PART, tag }));
    expect([e.status, e.message]).toEqual([409, "That file changed while it was being fetched."]);
  });

  it("notices when a file with pieces has changed", async () => {
    let mark = '"one"';
    const book = made(FILE_PART + 50);
    installFetch({ "https://books.example/b.epub": (u, i) => (pieces(book, { etag: mark }) as (u: string, i: RequestInit) => Response)(u, i) });
    const tag = (await relay("https://books.example/b.epub", { signal: signal() })).headers.get("x-file-tag")!;
    mark = '"two"';
    expect((await failure(relay("https://books.example/b.epub", { signal: signal(), from: FILE_PART, tag }))).status).toBe(409);
  });

  it("asks for the whole file when pieces come packed or from the wrong place", async () => {
    const book = made(5000);
    for (const wrong of [{ "content-range": "bytes 0-4999/5000", "content-encoding": "gzip" }, { "content-range": "bytes 10-4999/5000" }, {}] as Record<string, string>[]) {
      installFetch({ "https://odd.example/b.epub": (_u, init) => asked(init).get("range") ? new Response(book as BodyInit, { status: 206, headers: wrong }) : new Response(book as BodyInit) });
      expect(same((await whole("https://odd.example/b.epub")).bytes, book)).toBe(true);
    }
  });

  it("ends well when nobody said how long the file is", async () => {
    const book = made(FILE_PART);
    installFetch({ "https://books.example/b.epub": (u, i) => { const r = (pieces(book) as (u: string, i: RequestInit) => Response)(u, i); if (r.status !== 206) return r; const h = new Headers(r.headers); h.set("content-range", h.get("content-range")!.replace(/\d+$/, "*")); return new Response(r.body, { status: 206, headers: h }); } });
    const got = await whole("https://books.example/b.epub");
    expect([got.parts, same(got.bytes, book)]).toEqual([2, true]);
  });
});

describe("where a file may come from", () => {
  it("gives a password to the first site only", async () => {
    const net = installFetch({ "https://home.example/get": redirect("https://cdn.example/file.epub"), "https://cdn.example/file.epub": pieces(made(100)) });
    await relay("https://home.example/get", { signal: signal(), headers: { Authorization: "Basic secret" } });
    expect(net.calls.map((c) => [c.url, asked(c.init).get("authorization")])).toEqual([["https://home.example/get", "Basic secret"], ["https://cdn.example/file.epub", null]]);
  });

  it("checks every address on the way", async () => {
    installFetch({ "https://a.example/1": redirect("http://169.254.169.254/latest"), "https://a.example/2": redirect("https://elsewhere.example/x"), "https://elsewhere.example/x": pieces(made(10)) });
    expect((await failure(relay("https://a.example/1", { signal: signal() }))).code).toBe("not-public");
    expect((await failure(relay("http://localhost/x", { signal: signal() }))).code).toBe("not-public");
    const e = await failure(relay("https://a.example/2", { signal: signal(), allow: (u) => u.hostname === "a.example" }));
    expect(e.message).toBe("That link leads to a place Paperdesk doesn't fetch files from.");
  });

  it("says plainly when it isn't a file, isn't open or isn't there, and never answers 401 (that would sign the person out)", async () => {
    installFetch({
      "https://a.example/page": new Response("<!doctype html><title>Sign in</title>", { headers: { "content-type": "text/html" } }),
      "https://a.example/sly": new Response("\ufeff\n<HTML><body>Not found", { headers: { "content-type": "application/epub+zip" } }),
      "https://a.example/closed": new Response("no", { status: 401 }), "https://a.example/gone": new Response("no", { status: 404 }), "https://a.example/busy": new Response("no", { status: 429 }), "https://a.example/empty": new Response(""),
    });
    const say = async (path: string, page?: string) => { const e = await failure(relay("https://a.example/" + path, { signal: signal(), page })); expect(e.status).not.toBe(401); return e.message; };
    expect(await say("page", "That link isn't open to everyone.")).toBe("That link isn't open to everyone.");
    expect(await say("sly")).toBe("That address opens a web page, not a file.");
    expect(await say("closed")).toContain("isn't open to everyone");
    expect(await say("gone")).toContain("doesn't exist");
    expect(await say("busy")).toContain("Try again in a few minutes");
    expect(await say("empty")).toBe("That file is empty.");
  });

  it("refuses what is too large, before fetching it when the site says so", async () => {
    installFetch({
      "https://a.example/huge": new Response("x", { headers: { "content-length": String(MAX_HELD + 1), "content-type": "application/pdf" } }),
      "https://a.example/long": (_u, _i) => new Response("x", { status: 206, headers: { "content-range": "bytes 0-3999999/70000000" } }),
      "https://a.example/some": pieces(made(2_000_001)),
    });
    for (const [path, max, mb] of [["huge", undefined, 40], ["long", undefined, 60], ["some", 2_000_000, 2]] as const) {
      const e = await failure(relay("https://a.example/" + path, { signal: signal(), max }));
      expect([e.code, e.message]).toEqual(["too-big", `That file is too large to fetch here (over ${mb} MB). Download it in your browser, then choose the file.`]);
    }
  });

  it("stops when the person does", async () => {
    const stop = new AbortController();
    installFetch({ "https://slow.example/b": (_u, init) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason))) });
    const waiting = failure(relay("https://slow.example/b", { signal: stop.signal }));
    stop.abort();
    expect((await waiting).code).toBe("timeout");
  });
});

describe("a file's name", () => {
  const at = new URL("https://a.example/files/The%20End.epub?x=1");
  it.each([
    [null, "The End.epub"],
    ["attachment", "The End.epub"],
    ['attachment; filename="A \\"good\\" book.epub"', 'A "good" book.epub'],
    ["attachment; filename=plain.pdf; size=3", "plain.pdf"],
    ["attachment; filename=\"x.epub\"; filename*=UTF-8''%E0%A4%95%E0%A4%A5%E0%A4%BE.epub", "कथा.epub"],
    ['attachment; filename="' + String.fromCharCode(...new TextEncoder().encode("Caf\u00e9.pdf")) + '"', "Caf\u00e9.pdf"],
    ['attachment; filename="..\\..\\etc/passwd"', "passwd"],
    ['attachment; filename="gpj.\u202eexe"', "gpj.exe"],
  ])("%s → %s", (given, name) => { expect(fileName(given, at)).toBe(name); });
  it("is never longer than names should be, and keeps its ending", () => {
    const name = fileName(`attachment; filename="${"long ".repeat(80)}.epub"`, at);
    expect([name.length, name.endsWith(".epub")]).toEqual([150, true]);
    expect(fileName(null, new URL("https://a.example/"))).toBe("file");
  });
});
