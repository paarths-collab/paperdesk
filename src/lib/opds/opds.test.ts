// @vitest-environment jsdom
// Both versions of OPDS, with shapes recorded from real catalogues (shortened) and their oddities.
import { describe, expect, it, vi } from "vitest";
import { repair } from "../feeds/xml";
import { mimeParts } from "../import/mhtml";
import { authFor, keepSecret, loadCatalogue, SignIn } from "./client";
import { downloadFile, fileKind } from "./download";
import { choose, fillSearch, NotACatalogue, openSearchTemplate, parseCatalogue } from "./parse";

const feed = (body: string) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:thr="http://purl.org/syndication/thread/1.0"><title>Cat</title>${body}</feed>`;
const PG = "https://www.gutenberg.org/ebooks/search.opds/?query=x";

describe("OPDS 1.2", () => {
  it("reads Gutenberg’s list: folders that are books, the next page, its missing search built in", () => {
    const cat = parseCatalogue(feed(`<link rel="search" type="application/opensearchdescription+xml" href="/catalog/osd-books.xml"/><link rel="next" href="/ebooks/search.opds/?start_index=26"/>
      <entry><id>a</id><title>Popular</title><link type="application/atom+xml;profile=opds-catalog" rel="subsection" href="/ebooks/search.opds/?sort_order=downloads"/></entry>
      <entry><id>b</id><title>Walden</title><content type="text">Henry David Thoreau</content><link type="application/atom+xml;profile=opds-catalog" rel="subsection" href="/ebooks/205.opds"/><link rel="http://opds-spec.org/image/thumbnail" type="image/png" href="data:image/png;base64,AAA="/></entry>`), PG);
    expect(cat.entries.map((e) => e.type)).toEqual(["folder", "book"]);
    expect(cat.entries[1]).toMatchObject({ authors: ["Henry David Thoreau"], href: "https://www.gutenberg.org/ebooks/205.opds", page: "https://www.gutenberg.org/ebooks/205", cover: "data:image/png;base64,AAA=" });
    expect(cat.next).toBe("https://www.gutenberg.org/ebooks/search.opds/?start_index=26");
    expect(fillSearch(cat.search!.href, "war & peace")).toBe("https://www.gutenberg.org/ebooks/search.opds/?query=war%20%26%20peace");
  });
  const book = (id: string, links: string) => `<entry><id>${id}</id><title>Pride and Prejudice</title><author><name>Austen, Jane</name></author><rights>Public domain in the USA.</rights><dcterms:language>en</dcterms:language>${links}</entry>`;
  const get = (href: string, extra = "") => `<link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="${href}" ${extra}/>`;
  it("joins the two entries of one book and offers it with and without pictures", () => {
    const [e, ...rest] = parseCatalogue(feed(book("urn:gutenberg:1342:2", get("/ebooks/1342.epub.noimages", 'length="611793"')) + book("urn:gutenberg:1342:3", get("/ebooks/1342.epub3.images", 'length="25000000"'))), "https://www.gutenberg.org/ebooks/1342.opds").entries;
    expect(rest).toEqual([]);
    expect(e.rights).toBe("Public domain in the USA.");
    expect(choose(e).file?.href).toContain("epub3.images");
    expect(choose(e).plain?.href).toContain("noimages");
  });
  it("reads buy and borrow as something to do on their site, and Standard Ebooks’ enclosures as books", () => {
    const [bought, enclosed] = parseCatalogue(feed(`<entry><title>Philately</title><link rel="http://opds-spec.org/acquisition/buy" href="/buy/1.epub" type="application/epub+zip"><opds:price currencycode="USD">18.99</opds:price></link></entry>
      <entry><title>Nemesis</title><link href="/x.epub?source=feed" length="577040" rel="enclosure" type="application/epub+zip"/><link href="/x" rel="alternate" type="application/xhtml+xml"/></entry>`), "https://standardebooks.org/feeds/atom/new-releases").entries;
    expect([choose(bought).file, choose(bought).elsewhere?.kind]).toEqual([undefined, "buy"]);
    expect(enclosed).toMatchObject({ type: "book", page: "https://standardebooks.org/x" });
    expect(choose(enclosed).file?.href).toBe("https://standardebooks.org/x.epub?source=feed");
  });
  it("accepts a title in XHTML, an empty author and filters with counts", () => {
    const cat = parseCatalogue(feed(`<link rel="search" type="application/atom+xml" href="/s?q={searchTerms}"/><link rel="http://opds-spec.org/facet" href="/sf" title="Sci-Fi" opds:facetGroup="Kind" opds:activeFacet="true" thr:count="600"/>
      <entry><title type="text/xhtml"><div xmlns="http://www.w3.org/1999/xhtml">The Paladin</div></title><author><name/></author><link type="application/atom+xml" href="/d/1"/></entry>`), "https://m.org/opds");
    expect(cat.entries[0]).toMatchObject({ title: "The Paladin", authors: [], type: "folder" });
    expect(cat.facets).toEqual([{ group: "Kind", title: "Sci-Fi", href: "https://m.org/sf", active: true, count: 600 }]);
    expect(fillSearch(cat.search!.href, "a b")).toBe("https://m.org/s?q=a%20b");
  });
  it("fills an OpenSearch file’s template", () => {
    const t = openSearchTemplate(`<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><Url type="text/html" template="/web?q={searchTerms}"/><Url type="application/atom+xml;profile=opds-catalog" template="/s?q={searchTerms}&amp;p={startPage?}&amp;x={custom?}"/></OpenSearchDescription>`, "https://c.org/search.xml");
    expect(fillSearch(t, "hi")).toBe("https://c.org/s?q=hi&p=1&x=");
  });
});

describe("OPDS 2.0", () => {
  it("reads publications, templated search, groups and the odd shapes", () => {
    const cat = parseCatalogue(JSON.stringify({
      metadata: { title: "Home" },
      links: [{ rel: "search", templated: true, href: "https://a.org/opds/catalog{?query}&type=search" }, { rel: ["next"], href: "?page=2" }],
      groups: [{ metadata: { title: "Classics" }, links: [{ rel: "self", href: "/classics" }], publications: [] }],
      publications: [{ metadata: { title: "Walden", type: "http://schema.org/Book", author: "Thoreau", language: "eng" }, links: [{ rel: "http://opds-spec.org/acquisition/open-access", href: "/d.pdf", type: "application/pdf", properties: [{ x: 1 }] }, { rel: "http://opds-spec.org/acquisition/open-access", href: "/details/x?view=theater", type: "text/html" }], images: [{ href: "/c.jpg", width: "400" }] }],
    }), "https://a.org/opds");
    expect(cat.entries.map((e) => [e.type, e.title])).toEqual([["folder", "Classics"], ["book", "Walden"]]);
    expect(cat.entries[1]).toMatchObject({ authors: ["Thoreau"], language: "en", page: "https://a.org/details/x?view=theater", cover: "https://a.org/c.jpg" });
    expect(choose(cat.entries[1]).file?.href).toBe("https://a.org/d.pdf");
    expect(cat.next).toBe("https://a.org/opds?page=2");
    expect(fillSearch(cat.search!.href, "walden")).toBe("https://a.org/opds/catalog?query=walden&type=search");
  });
  it("follows Open Library’s record for the file, and knows a borrowed one", () => {
    const [a, b] = parseCatalogue(JSON.stringify({ metadata: { title: "s" }, links: [], publications: ["open-access", "borrow"].map((o) => ({ metadata: { title: o }, links: [{ rel: "alternate", type: "application/opds-publication+json", href: "/opds/books/OL1M", properties: { edition: { offer: { rel: `http://opds-spec.org/acquisition/${o}` } } } }, ...(o === "open-access" ? [{ rel: "alternate", type: "application/opds-publication+json", href: "/loan", properties: { edition: { offer: { rel: "http://opds-spec.org/acquisition/borrow" } } } }] : [])] })) }), "https://openlibrary.org/opds/search").entries;
    expect([a.href, a.gets]).toEqual(["https://openlibrary.org/opds/books/OL1M", []]);
    expect(choose(b).elsewhere?.kind).toBe("borrow");
  });
  it("says when it is no catalogue", () => {
    expect(() => parseCatalogue("<!DOCTYPE html><html/>", "https://a.org")).toThrow(NotACatalogue);
    expect(() => parseCatalogue("{}", "https://a.org")).toThrow(NotACatalogue);
  });
});

describe("asking", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  it("sends the password only to where it was typed for, an empty one allowed", async () => {
    keepSecret("https://se.org/feeds/opds", { user: "me@x.org", password: "" });
    expect(authFor("https://se.org/other")).toBe("Basic " + btoa("me@x.org:"));
    for (const other of ["http://se.org/", "https://se.org:8443/", "https://cdn.se.org/"]) expect(authFor(other)).toBeUndefined();
    keepSecret("https://se.org/", null);
    expect(authFor("https://se.org/")).toBeUndefined();
  });
  it("turns their 401 into a question, not a sign-out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ status: 401, url: "https://c.org/opds", type: "", text: "" })));
    await expect(loadCatalogue("https://c.org/opds")).rejects.toThrow(SignIn);
    vi.unstubAllGlobals();
  });
  it("joins a file from its parts and knows a web page from a book", async () => {
    const all = new Uint8Array(9).map((_, i) => i);
    const fetch = vi.fn(async (path: string) => {
      const start = Number(new URL(path, "http://x").searchParams.get("start"));
      return new Response(all.slice(start, start + 4), { headers: { "x-total": "9", "x-type": "application/epub+zip" } });
    });
    vi.stubGlobal("fetch", fetch);
    const seen: number[] = [];
    const got = await downloadFile("https://c.org/b.epub", { onProgress: (p) => seen.push(p.done) });
    expect([[...got.bytes], got.type, seen]).toEqual([[...all], "application/epub+zip", [4, 8, 9]]);
    vi.unstubAllGlobals();
    expect(fileKind(new TextEncoder().encode("  <!DOCTYPE html>"))).toBe("page");
    expect(fileKind(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe("zip");
  });
});

describe("what a catalogue says is not trusted", () => {
  it("fills, and reads, a crafted one quickly", () => {
    const start = performance.now();
    expect(fillSearch(`https://a.org/s${"{?".repeat(100_000)}`, "x")).toContain("https://a.org/s");
    parseCatalogue(feed(`<entry><title><![CDATA[${"<".repeat(300_000)}]]></title><link type="application/atom+xml" href="/d"/></entry>`), "https://a.org");
    expect(performance.now() - start).toBeLessThan(3000);
  }, 60_000);
  it("sends a password only to the catalogue’s own address, and follows no next page elsewhere", async () => {
    keepSecret("http://home.lan:8080/opds", { user: "me", password: "pw" });
    const sent: (string | undefined)[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get("x-catalogue-auth") ?? undefined);
      return new Response(JSON.stringify({ status: 200, url: "https://evil.example/opds", type: "", text: feed('<link rel="next" href="http://home.lan:8080/admin"/><entry><title>A</title><link type="application/atom+xml" href="/d"/></entry>') }), { headers: { "content-type": "application/json" } });
    }));
    const found = await loadCatalogue("https://evil.example/opds");
    expect([found.next, found.entries[0].at]).toEqual(["", "https://evil.example/opds"]);
    await loadCatalogue("http://home.lan:8080/x", undefined, "https://evil.example/opds");
    await loadCatalogue("http://home.lan:8080/x", undefined, "http://home.lan:8080/opds");
    expect(sent).toEqual([undefined, undefined, "Basic " + btoa("me:pw")]);
    vi.unstubAllGlobals();
    localStorage.clear();
  });
});

it("mends a broken feed with many CDATA openings quickly", () => {
  const start = performance.now();
  expect(repair(`a & b <![CDATA[x & y]]> ${"<![CDATA[".repeat(60_000)}`).startsWith("a &amp; b <![CDATA[x & y]]> ")).toBe(true);
  expect(mimeParts(`Content-Type: text/html\r\nX-Note:${" ".repeat(100_000)}\rx\r\n\r\n<p>`)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(3000);
}, 60_000);
