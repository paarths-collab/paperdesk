// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { addressOf, findFeeds, knownFeeds, linkedFeeds, REDDIT, YOUTUBE } from "./find";
import { parseOpml, writeOpml } from "./opml";
import type { FeedAnswer } from "./server";

const answer = (url: string, text: string, status = 200): FeedAnswer => ({ status, url, moved: false, etag: "", modified: "", maxAge: 0, retryAfter: 0, type: "", text });
const FEED = `<rss version="2.0"><channel><title>The Feed</title><link>https://x.org/</link></channel></rss>`;
const site = (pages: Record<string, string>) => vi.fn(async (url: string) => answer(url, pages[url] ?? "", url in pages ? 200 : 404));
const urls = (typed: string) => knownFeeds(typed).map((f) => f.url);

it("knows where known services keep their feeds", () => {
  expect(urls("medium.com/@ann")).toEqual(["https://medium.com/feed/@ann"]);
  expect(urls("https://medium.com/pub")).toEqual(["https://medium.com/feed/pub"]);
  expect(urls("ann.medium.com")).toEqual(["https://ann.medium.com/feed"]);
  expect(urls("ann.substack.com/p/x")).toEqual(["https://ann.substack.com/feed"]);
  expect(urls("buttondown.com/ann")).toEqual(["https://buttondown.com/ann/rss"]);
  expect(urls("github.com/ann/thing")).toEqual(["releases", "commits", "tags"].map((k) => `https://github.com/ann/thing/${k}.atom`));
  expect(urls("cs.AI")).toEqual(["https://rss.arxiv.org/atom/cs.AI"]);
  expect(urls("https://arxiv.org/list/math.QA/recent")).toEqual(["https://rss.arxiv.org/atom/math.QA"]);
  expect(urls("hi.wikipedia.org")[0]).toContain("action=featuredfeed");
  expect(addressOf("just words")).toBe("");
});

describe("finding", () => {
  it("takes the address itself when it is a feed", async () => {
    const get = site({ "https://x.org/rss": FEED });
    expect(await findFeeds("x.org/rss", { get, pause: 0 })).toMatchObject([{ url: "https://x.org/rss", title: "The Feed" }]);
    expect(get).toHaveBeenCalledTimes(1);
  });
  it("follows the page’s own link, and leaves WordPress’s interface out", async () => {
    const page = '<html><head><link rel="alternate" type="application/rss+xml" href="/f.xml"><link rel="alternate" type="application/json" href="/wp-json/wp/v2/pages/2"></head></html>';
    const get = site({ "https://x.org/": page, "https://x.org/f.xml": FEED });
    expect(await findFeeds("x.org", { get, pause: 0 })).toMatchObject([{ url: "https://x.org/f.xml" }]);
  });
  it("lets the person choose between several", async () => {
    const page = '<head><link rel="alternate" type="application/atom+xml" title="Posts" href="/a"><link rel="alternate" type="application/atom+xml" title="Comments" href="/c"></head>';
    expect((await findFeeds("x.org", { get: site({ "https://x.org/": page }), pause: 0 })).map((f) => f.title)).toEqual(["Posts", "Comments"]);
    expect(linkedFeeds(page, "https://x.org/")).toHaveLength(2);
  });
  it("tries the usual places when the page names none", async () => {
    const get = site({ "https://x.org/blog/": "<html></html>", "https://x.org/blog/index.xml": FEED });
    expect((await findFeeds("https://x.org/blog/", { get, pause: 0 }))[0].url).toBe("https://x.org/blog/index.xml");
  });
  it("says plainly why Reddit and YouTube can’t be followed", async () => {
    const get = site({});
    await expect(findFeeds("reddit.com/r/books", { get })).rejects.toThrow(REDDIT);
    await expect(findFeeds("https://www.youtube.com/@x", { get })).rejects.toThrow(YOUTUBE);
    expect(get).not.toHaveBeenCalled();
  });
});

it("writes a list as OPML and reads it back, with folders", () => {
  const list = [{ url: "https://a.org/feed?x=1&y=2", title: "A & “B”", tag: "" }, { url: "https://b.org/rss", title: "B", tag: "News" }];
  expect(parseOpml(writeOpml(list))).toEqual(list);
  expect(parseOpml("<rss/>")).toBeNull();
});
