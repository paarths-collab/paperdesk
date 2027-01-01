import { afterEach, describe, expect, it, vi } from "vitest";
import { FetchError } from "./errors";
import { fetchPage, MAX_RESULT_BYTES, USER_AGENT, utf8Header } from "./fetchPage";
import { hang, html, installFetch, redirect } from "./testFetch";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function failure(p: Promise<unknown>): Promise<FetchError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(FetchError);
    return e as FetchError;
  }
  throw new Error("expected a failure");
}

describe("fetchPage basics", () => {
  it("accounts for JSON escaping before exceeding the deployment's response limit", async () => {
    // Under the raw 6 MiB download cap, but each quote needs two bytes in the JSON response.
    installFetch({ "https://example.com/large": html('"'.repeat(MAX_RESULT_BYTES / 2 + 1)) });
    await expect(fetchPage("https://example.com/large", { obeyRobots: false })).rejects.toMatchObject({ code: "too-big", status: 413 });
  });
  it("returns html, final url and content type, and sends our headers", async () => {
    const f = installFetch({ "https://example.com/a": html("<html><p>Hi</p></html>") });
    const page = await fetchPage("https://example.com/a");
    expect(page).toEqual({ html: "<html><p>Hi</p></html>", url: "https://example.com/a", contentType: "text/html; charset=utf-8" });
    const main = f.calls.find((c) => c.url === "https://example.com/a")!;
    const headers = main.init.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(USER_AGENT);
    expect(USER_AGENT).toBe(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PaperdeskApp/0.1 (personal reading app)",
    );
    expect(main.init.redirect).toBe("manual");
    expect(main.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("percent-encodes non-ASCII paths and punycodes hosts before fetching", async () => {
    const f = installFetch({ "https://xn--bcher-kva.de/%C3%BCber%20uns": html("<html>ok</html>") });
    const page = await fetchPage("https://bücher.de/über uns");
    expect(page.url).toBe("https://xn--bcher-kva.de/%C3%BCber%20uns");
    expect(f.urls()).toContain("https://xn--bcher-kva.de/%C3%BCber%20uns");
  });

  it("refuses private addresses without any request", async () => {
    const f = installFetch({});
    for (const u of ["http://127.0.0.1/", "http://0177.0.0.1/", "http://[::1]/", "http://localhost/", "http://nas.local/"]) {
      const e = await failure(fetchPage(u));
      expect(e.code).toBe("not-public");
      expect(e.status).toBe(400);
    }
    expect(f.calls).toHaveLength(0);
  });
});

describe("redirects", () => {
  it("follows a chain, resolving relative Location headers", async () => {
    installFetch({
      "https://example.com/start": redirect("/middle", 301),
      "https://example.com/middle": redirect("../end?x=1", 307),
      "https://example.com/end?x=1": html("<html>done</html>"),
    });
    const page = await fetchPage("https://example.com/start");
    expect(page.url).toBe("https://example.com/end?x=1");
    expect(page.html).toBe("<html>done</html>");
  });

  it("follows protocol-relative and cross-host redirects", async () => {
    installFetch({
      "http://example.com/": redirect("//www.example.org/a"),
      "http://www.example.org/a": redirect("https://www.example.org/a", 308),
      "https://www.example.org/a": html("<html>x</html>"),
    });
    expect((await fetchPage("http://example.com/")).url).toBe("https://www.example.org/a");
  });

  it("refuses a public → private redirect without requesting it", async () => {
    const f = installFetch({ "https://example.com/": redirect("http://169.254.169.254/latest/meta-data/") });
    const e = await failure(fetchPage("https://example.com/"));
    expect(e.code).toBe("not-public");
    expect(e.message).toBe("That link redirects to an address that isn't a public website.");
    expect(f.urls().some((u) => u.includes("169.254"))).toBe(false);
  });

  it("refuses redirects to localhost tricks and other schemes", async () => {
    installFetch({ "https://a.example/": redirect("http://2130706433/"), "https://b.example/": redirect("file:///etc/passwd") });
    expect((await failure(fetchPage("https://a.example/"))).code).toBe("not-public");
    const e = await failure(fetchPage("https://b.example/"));
    expect(e.code).toBe("bad-url");
    expect(e.message).toBe("That link redirects to something that isn't a web page.");
  });

  it("allows 5 redirects but not 6", async () => {
    const routes: Record<string, Response> = {};
    for (let i = 0; i < 5; i++) routes[`https://example.com/${i}`] = redirect(`/${i + 1}`);
    routes["https://example.com/5"] = html("<html>five</html>");
    installFetch(routes);
    expect((await fetchPage("https://example.com/0")).url).toBe("https://example.com/5");

    routes["https://example.com/5"] = redirect("/6");
    routes["https://example.com/6"] = html("<html>six</html>");
    const f = installFetch(routes);
    const e = await failure(fetchPage("https://example.com/0"));
    expect(e.message).toBe("That link redirects too many times.");
    expect(e.status).toBe(502);
    expect(f.urls()).not.toContain("https://example.com/6");
  });

  it("decodes a raw UTF-8 Location header", () => {
    const raw = Array.from(new TextEncoder().encode("/über"), (b) => String.fromCharCode(b)).join("");
    expect(utf8Header(raw)).toBe("/über");
    expect(utf8Header("/plain")).toBe("/plain");
    expect(utf8Header("/café")).toBe("/café"); // not valid UTF-8: keep as is
  });

  it("treats a 3xx without Location as an error", async () => {
    installFetch({ "https://example.com/": new Response(null, { status: 302 }) });
    expect((await failure(fetchPage("https://example.com/"))).code).toBe("network");
  });
});

describe("blocked and errors", () => {
  it.each([401, 402, 403, 405, 429])("status %i is blocked", async (status) => {
    installFetch({ "https://example.com/": html("<html>Access denied</html>", {}, status) });
    const e = await failure(fetchPage("https://example.com/"));
    expect(e.code).toBe("blocked");
    expect(e.status).toBe(502);
    expect(e.message).toBe("That site blocked automatic downloads. Use Capture from my browser or Paste.");
  });

  it("treats cf-mitigated: challenge as blocked even with a 200", async () => {
    installFetch({ "https://example.com/": html("<html>Just a moment...</html>", { "cf-mitigated": "challenge" }) });
    expect((await failure(fetchPage("https://example.com/"))).code).toBe("blocked");
  });

  it.each([
    [404, "The site says that page doesn't exist (error 404)."],
    [500, "The site had a problem (error 500). Try again later."],
    [418, "The site answered with error 418."],
  ])("status %i → network with a plain message", async (status, message) => {
    installFetch({ "https://example.com/": html("nope", {}, status) });
    const e = await failure(fetchPage("https://example.com/"));
    expect(e.code).toBe("network");
    expect(e.message).toBe(message);
  });

  it("maps a thrown fetch to network", async () => {
    installFetch({});
    const e = await failure(fetchPage("https://unreachable.example/"));
    expect(e.code).toBe("network");
    expect(e.status).toBe(502);
  });

  it("maps a certificate error to a plain TLS message", async () => {
    installFetch({
      "https://bad-tls.example/": () => {
        throw new TypeError("SSL certificate error");
      },
    });
    expect((await failure(fetchPage("https://bad-tls.example/"))).message).toContain("secure connection");
  });

  it("times out", async () => {
    installFetch({ "https://slow.example/": hang });
    const e = await failure(fetchPage("https://slow.example/", { timeoutMs: 50 }));
    expect(e.code).toBe("timeout");
    expect(e.status).toBe(504);
  });

  it("times out while the body is still arriving", async () => {
    installFetch({
      "https://drip.example/": () =>
        new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("<html>")); } }), {
          headers: { "content-type": "text/html" },
        }),
    });
    expect((await failure(fetchPage("https://drip.example/", { timeoutMs: 80 }))).code).toBe("timeout");
  });
});

describe("content type", () => {
  it("rejects a PDF and names the type", async () => {
    installFetch({ "https://example.com/a.pdf": new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } }) });
    const e = await failure(fetchPage("https://example.com/a.pdf"));
    expect(e.code).toBe("not-html");
    expect(e.status).toBe(422);
    expect(e.message).toContain("application/pdf");
    expect(e.message).toContain("Upload a file");
  });

  it("rejects a PDF that the server labels as a web page", async () => {
    installFetch({ "https://example.com/paper": new Response("%PDF-1.7\n%\xe2\xe3\n1 0 obj", { headers: { "content-type": "text/html; charset=utf-8" } }) });
    const e = await failure(fetchPage("https://example.com/paper"));
    expect(e.code).toBe("not-html");
    expect(e.message).toBe("That link is a PDF file, not a web page. Download it, then use Upload a file.");
  });

  it("rejects other binary files labelled as web pages", async () => {
    for (const body of [new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]), new Uint8Array([0x89, 0x50, 0x4e, 0x47]), new Uint8Array([0x3c, 0x68, 0x00, 0x01])]) {
      installFetch({ "https://example.com/f": new Response(body, { headers: { "content-type": "text/html" } }) });
      const e = await failure(fetchPage("https://example.com/f"));
      expect(e.code).toBe("not-html");
      expect(e.message).toContain("is a file, not a web page");
    }
  });

  it("still reads a page that mentions %PDF- in its text", async () => {
    installFetch({ "https://example.com/p": new Response("<html><body>%PDF-1.7 is a header</body></html>", { headers: { "content-type": "text/html" } }) });
    expect((await fetchPage("https://example.com/p")).html).toContain("%PDF-1.7");
  });

  it.each(["image/png", "application/json", "text/plain; charset=utf-8"])("rejects %s", async (ct) => {
    installFetch({ "https://example.com/x": new Response("x", { headers: { "content-type": ct } }) });
    const e = await failure(fetchPage("https://example.com/x"));
    expect(e.code).toBe("not-html");
    expect(e.message).toContain(ct);
  });

  it("accepts XHTML", async () => {
    installFetch({ "https://example.com/x": new Response("<html/>", { headers: { "content-type": "application/xhtml+xml" } }) });
    expect((await fetchPage("https://example.com/x")).contentType).toBe("application/xhtml+xml");
  });

  it("sniffs a missing or XML content type", async () => {
    const noType = () => {
      const r = new Response(new TextEncoder().encode("<!DOCTYPE html><html><p>x</p></html>"));
      r.headers.delete("content-type");
      return r;
    };
    installFetch({
      "https://example.com/none": noType,
      "https://example.com/feed": new Response("<?xml version='1.0'?><rss></rss>", { headers: { "content-type": "application/xml" } }),
    });
    expect((await fetchPage("https://example.com/none")).contentType).toBe("text/html");
    const e = await failure(fetchPage("https://example.com/feed"));
    expect(e.code).toBe("not-html");
    expect(e.message).toContain("application/xml");
  });
});

describe("size cap", () => {
  it("rejects a declared Content-Length over the cap without reading", async () => {
    installFetch({ "https://example.com/": html("<html></html>", { "content-length": String(7 * 1024 * 1024) }) });
    const e = await failure(fetchPage("https://example.com/"));
    expect(e.code).toBe("too-big");
    expect(e.status).toBe(413);
  });

  it("stops streaming once past the cap and cancels the body", async () => {
    let pulls = 0;
    let cancelled = false;
    const chunk = new Uint8Array(1024 * 1024).fill(0x61);
    installFetch({
      "https://example.com/": () =>
        new Response(
          new ReadableStream({
            pull(c) {
              pulls++;
              c.enqueue(chunk);
            },
            cancel() {
              cancelled = true;
            },
          }),
          { headers: { "content-type": "text/html" } },
        ),
    });
    const e = await failure(fetchPage("https://example.com/"));
    expect(e.code).toBe("too-big");
    expect(pulls).toBeLessThan(10);
    expect(cancelled).toBe(true);
  });

  it("accepts a page exactly at the cap", async () => {
    installFetch({ "https://example.com/": html("a".repeat(1000)) });
    expect((await fetchPage("https://example.com/", { maxBytes: 1000 })).html).toHaveLength(1000);
    installFetch({ "https://example.com/": html("a".repeat(1001)) });
    expect((await failure(fetchPage("https://example.com/", { maxBytes: 1000 }))).code).toBe("too-big");
  });
});

describe("charset decoding through fetchPage", () => {
  it("uses the header charset", async () => {
    installFetch({
      "https://example.com/": new Response(Uint8Array.from([0x63, 0x61, 0x66, 0xe9]), {
        headers: { "content-type": "text/html; charset=ISO-8859-1" },
      }),
    });
    expect((await fetchPage("https://example.com/")).html).toBe("café");
  });

  it("uses <meta charset>", async () => {
    const body = Uint8Array.from([...new TextEncoder().encode('<meta charset="koi8-r">'), 0xf0, 0xd2, 0xc9, 0xd7, 0xc5, 0xd4]);
    installFetch({ "https://example.com/": new Response(body, { headers: { "content-type": "text/html" } }) });
    expect((await fetchPage("https://example.com/")).html).toContain("Привет");
  });
});

describe("robots.txt", () => {
  const robots = (text: string) => new Response(text, { headers: { "content-type": "text/plain" } });

  it("refuses a disallowed page with code robots / 403 and doesn't fetch it", async () => {
    const f = installFetch({
      "https://example.com/robots.txt": robots("User-agent: *\nDisallow: /private"),
      "https://example.com/private/x": html("<html>secret</html>"),
    });
    const e = await failure(fetchPage("https://example.com/private/x"));
    expect(e.code).toBe("robots");
    expect(e.status).toBe(403);
    expect(f.urls()).not.toContain("https://example.com/private/x");
  });

  it("uses the PaperdeskApp group over *", async () => {
    installFetch({
      "https://example.com/robots.txt": robots("User-agent: *\nDisallow: /\n\nUser-agent: PaperdeskApp\nAllow: /"),
      "https://example.com/a": html("<html>ok</html>"),
    });
    expect((await fetchPage("https://example.com/a")).html).toBe("<html>ok</html>");
  });

  it("ignores robots when obeyRobots is false", async () => {
    const f = installFetch({
      "https://example.com/robots.txt": robots("User-agent: *\nDisallow: /"),
      "https://example.com/a": html("<html>ok</html>"),
    });
    await fetchPage("https://example.com/a", { obeyRobots: false });
    expect(f.urls()).toEqual(["https://example.com/a"]);
  });

  it.each([
    ["missing (404)", () => new Response("nope", { status: 404 })],
    ["server error", () => new Response("oops", { status: 503 })],
    ["forbidden", () => new Response("no", { status: 403 })],
    ["unreachable", () => {
      throw new TypeError("network down");
    }],
  ])("allows when robots.txt is %s", async (_label, route) => {
    installFetch({ "https://example.com/robots.txt": route, "https://example.com/a": html("<html>ok</html>") });
    expect((await fetchPage("https://example.com/a")).url).toBe("https://example.com/a");
  });

  it("checks robots for each host along a redirect chain, once per host", async () => {
    const f = installFetch({
      "https://a.example/robots.txt": robots("User-agent: *\nAllow: /"),
      "https://a.example/1": redirect("/2"),
      "https://a.example/2": redirect("https://b.example/news"),
      "https://b.example/robots.txt": robots("User-agent: *\nDisallow: /news"),
      "https://b.example/news": html("<html>x</html>"),
    });
    expect((await failure(fetchPage("https://a.example/1"))).code).toBe("robots");
    expect(f.urls().filter((u) => u === "https://a.example/robots.txt")).toHaveLength(1);
    expect(f.urls()).not.toContain("https://b.example/news");
  });

  it("follows robots.txt redirects but checks them too", async () => {
    const f = installFetch({
      "https://example.com/robots.txt": redirect("http://10.0.0.1/robots.txt"),
      "https://example.com/a": html("<html>ok</html>"),
    });
    expect((await fetchPage("https://example.com/a")).url).toBe("https://example.com/a");
    expect(f.urls().some((u) => u.includes("10.0.0.1"))).toBe(false);
  });

  it("allows when robots.txt hangs past its own short timeout", async () => {
    installFetch({ "https://example.com/robots.txt": hang, "https://example.com/a": html("<html>ok</html>") });
    expect((await fetchPage("https://example.com/a", { robotsTimeoutMs: 30, timeoutMs: 2000 })).url).toBe("https://example.com/a");
  });

  it("reports a timeout when the whole budget runs out during robots.txt", async () => {
    installFetch({ "https://example.com/robots.txt": hang, "https://example.com/a": html("<html>ok</html>") });
    await expect(fetchPage("https://example.com/a", { robotsTimeoutMs: 5000, timeoutMs: 50 })).rejects.toMatchObject({ code: "timeout" });
  });
});
