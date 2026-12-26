// @vitest-environment jsdom
// Shapes recorded from real feeds (shortened), and the oddities they come with.
import { describe, expect, it } from "vitest";
import { NotAFeed, parseFeed } from "./parse";
import { decodeEntities, parseXml } from "./xml";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const rss = (items: string, channel = "") => `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>A blog</title><link>https://example.org/</link><description>d</description><language>en-GB</language>${channel}${items}</channel></rss>`;
const read = (text: string, url = "https://example.org/feed") => parseFeed(text, url, NOW);

describe("RSS", () => {
  it("reads a WordPress item: full text, one tag for two spellings, a guid that is no address", () => {
    const [item] = read(rss(`<item><title>Browser Extension</title><link>https://wordpress.org/news/x/</link><dc:creator><![CDATA[Jake Goldman]]></dc:creator><pubDate>Thu, 17 Dec 2026 17:11:19 +0000</pubDate><category><![CDATA[Development]]></category><category><![CDATA[development]]></category><guid isPermaLink="false">https://wordpress.org/news/?p=22268</guid><description><![CDATA[Now available [&#8230;]]]></description><content:encoded><![CDATA[<p>The whole text of it.</p><script>x()</script>]]></content:encoded><post-id xmlns="com-wordpress:feed-additions:1">22268</post-id></item>`)).items;
    expect(item).toMatchObject({ key: "https://wordpress.org/news/?p=22268", link: "https://wordpress.org/news/x/", authors: ["Jake Goldman"], full: true, tags: ["development"], lang: "en-GB", summary: "Now available […]" });
    expect(item.html).toBe("<p>The whole text of it.</p>");
  });
  it("takes a Buttondown letter in the description as the text, and a short description as a teaser", () => {
    const long = "&lt;h2&gt;News&lt;/h2&gt;&lt;p&gt;" + "word ".repeat(400) + "&lt;/p&gt;";
    const [a, b] = read(rss(`<item><title>November</title><description>${long}</description><guid>https://buttondown.com/x/archive/n/</guid></item><item><title>Short</title><description>Just a teaser.</description><link>/p/2</link></item>`)).items;
    expect([a.full, a.link]).toEqual([true, "https://buttondown.com/x/archive/n/"]);
    expect([b.full, b.link]).toEqual([false, "https://example.org/p/2"]);
  });
  it("keeps both of two items that share an id but not a link, and dates nothing in the future", () => {
    const { items, ttl } = read(rss(`<item><title>One</title><guid isPermaLink="false">1</guid><link>https://example.org/a</link><pubDate>Fri, 01 Jan 2100 00:00:00 GMT</pubDate></item><item><title>Two</title><guid isPermaLink="false">1</guid><link>https://example.org/b</link></item>`, "<ttl>60</ttl>"));
    expect(items.map((i) => i.key)).toEqual(["1", "1|https://example.org/b"]);
    expect(items[0].published).toBe(NOW);
    expect(ttl).toBe(60);
  });
  it("reads titles with entities, also twice over, and repairs a broken feed once", () => {
    expect(read(rss("<item><title>AT&#x26;T</title></item><item><title>The &#x26;amp; entity</title></item>")).items.map((i) => i.title)).toEqual(["AT&T", "The & entity"]);
    const broken = rss("<item><title>Fish &nbsp;& chips\u0007 &hellip;</title><link>https://example.org/?a=1&b=2</link></item>");
    const [item] = read(broken).items;
    expect([item.title, item.link]).toEqual(["Fish & chips …", "https://example.org/?a=1&b=2"]);
  });
  it("takes a picture from an enclosure or the media elements, and does not put it in the text", () => {
    const [item] = read(rss(`<item><title>T</title><enclosure url="https://cdn.example.org/a.png" length="0" type="image/jpeg"/><description>x</description></item>`)).items;
    expect(item.picture).toBe("https://cdn.example.org/a.png");
    expect(item.html).not.toContain("img");
  });
  it("reads RSS 1.0, where the items stand beside the channel", () => {
    const feed = read(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel rdf:about="https://example.org/"><title>Example</title><link>https://example.org/</link></channel><item rdf:about="https://example.org/a"><title>First</title><link>https://example.org/a</link><description>Text</description><dc:creator>Ann</dc:creator><dc:date>2026-12-25T10:00:00Z</dc:date></item></rdf:RDF>`);
    expect(feed.items[0]).toMatchObject({ key: "https://example.org/a", authors: ["Ann"], published: Date.parse("2026-12-25T10:00:00Z") });
  });
});

describe("Atom and JSON Feed", () => {
  it("reads XHTML content with its own base, and published before updated", () => {
    const [e] = read(`<feed xmlns="http://www.w3.org/2005/Atom"><title>dive into mark</title><link rel="alternate" type="text/html" href="http://example.org/"/><entry><title>Snapshot</title><link href="http://example.org/2005/atom"/><link rel="enclosure" type="audio/mpeg" href="http://example.org/a.mp3"/><id>tag:example.org,2003:3</id><updated>2005-07-31T12:29:29Z</updated><published>2003-12-13T08:29:29-04:00</published><author><name>Mark</name></author><content type="xhtml" xml:lang="en" xml:base="http://diveintomark.org/"><div xmlns="http://www.w3.org/1999/xhtml"><p><a href="draft">Update</a></p></div></content></entry></feed>`).items;
    expect(e).toMatchObject({ link: "http://example.org/2005/atom", authors: ["Mark"], lang: "en", full: true, published: Date.parse("2003-12-13T12:29:29Z") });
    expect(e.html).toContain('href="http://diveintomark.org/draft"');
  });
  it("keeps the later of two entries with one id", () => {
    const entry = (t: string, at: string) => `<entry><id>x</id><title>${t}</title><updated>${at}</updated></entry>`;
    const feed = read(`<feed xmlns="http://www.w3.org/2005/Atom"><title>f</title>${entry("new", "2026-12-02T00:00:00Z")}${entry("old", "2026-12-01T00:00:00Z")}</feed>`);
    expect(feed.items.map((i) => i.title)).toEqual(["new"]);
  });
  it("reads the specification’s smallest JSON Feed, escaping plain text and dropping items without an id", () => {
    const feed = read(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", title: "My Example Feed", items: [{ id: 2, content_text: "a <b> here", url: "https://example.org/second" }, { id: "1", content_html: "<p>Hello, world!</p>" }, { content_text: "no id" }] }));
    expect(feed.items.map((i) => i.key)).toEqual(["2", "1"]);
    expect(feed.items[0].html).toBe("<p>a &lt;b&gt; here</p>");
  });
  it("says so when it is no feed", () => {
    expect(() => read("<!DOCTYPE html><html><body>Hello</body></html>")).toThrow(NotAFeed);
    expect(() => read('{"a":1}')).toThrow(NotAFeed);
  });
});

it("decodes named entities without running anything, and leaves CDATA alone when repairing", () => {
  expect(decodeEntities("a &hellip; <img src=x>")).toBe("a … <img src=x>");
  expect(parseXml("<a><![CDATA[x &nbsp; y]]>&nbsp;</a>")!.documentElement.textContent).toBe("x &nbsp; y\u00a0");
});
