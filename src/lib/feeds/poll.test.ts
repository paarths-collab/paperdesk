// @vitest-environment jsdom
// The timing rules with a clock of our own, and what a check does with what comes back.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../db";
import { listFeeds } from "../study";
import { allHighlights, getDoc, setPosition } from "../repo";
import { follow, importOpml, unfollow } from "./follow";
import { fetchFull, openItem, saveItem, setHidden, SUBSCRIBERS } from "./items";
import { keepLoose, looseDoc } from "./loose";
import { parseFeed } from "./parse";
import { after, backoff, checkSource, DAY, due, HOUR, itemId, KEPT_FOR } from "./poll";
import type { FeedAnswer } from "./server";
import { getState, getTexts, newState } from "./store";

const T = Date.parse("2026-12-26T00:00:00Z");
const feedText = (title = "First", text = "Some words to read here.", extra = "") => `<rss version="2.0"><channel><title>Blog</title><link>https://b.org/</link><item><guid isPermaLink="false">g1</guid><title>${title}</title><link>https://b.org/1</link><description>${text}</description></item>${extra}</channel></rss>`;
const answer = (over: Partial<FeedAnswer> = {}): FeedAnswer => ({ status: 200, url: "https://b.org/feed", moved: false, etag: '"a"', modified: "", maxAge: 0, retryAfter: 0, type: "", text: feedText(), ...over });
const parsed = () => parseFeed(feedText(), "https://b.org/feed", T);

let n = 0;
beforeEach(() => setCurrentUser(`feeds-${n++}`));

describe("when to look again", () => {
  it("waits an hour, longer when the source says so, never more than a day", () => {
    const next = (maxAge: number) => after(newState(), { answer: answer({ maxAge }), feed: parsed() }, "f", T, {}).nextAt - T;
    expect([next(0), next(14_400), next(999_999)]).toEqual([HOUR, 4 * HOUR, DAY]);
  });
  it("doubles the wait after trouble, obeys Retry-After and stops at 410", () => {
    expect([1, 2, 3, 9].map(backoff)).toEqual([HOUR, 2 * HOUR, 4 * HOUR, DAY]);
    const slow = after(newState(), { answer: answer({ status: 429, retryAfter: 7200, text: "" }) }, "f", T, {});
    expect([due(slow, T + HOUR), due(slow, T + HOUR, true), due(slow, T + 2 * HOUR, true)]).toEqual([false, false, true]);
    const gone = after(newState(), { answer: answer({ status: 410, text: "" }) }, "f", T, {});
    expect(due(gone, T + 10 * DAY, true)).toBe(false);
  });
  it("by hand can look again after five minutes, by itself only after the hour", () => {
    const s = after(newState(), { answer: answer(), feed: parsed() }, "f", T, {});
    expect([due(s, T + 60_000, true), due(s, T + 6 * 60_000, true), due(s, T + 6 * 60_000), due(s, T + HOUR)]).toEqual([false, true, false, true]);
  });
  it("keeps the items and the validators on 304", () => {
    const s = after(newState(), { answer: answer(), feed: parsed() }, "f", T, {});
    const same = after(s, { answer: answer({ status: 304, etag: "", text: "" }) }, "f", T + HOUR, {});
    expect([same.items.length, same.etag, same.errors]).toEqual([1, '"a"', 0]);
  });
});

it("keeps what was done with an item when it is edited, and lets unopened ones leave after 30 days", () => {
  let s = after(newState(), { answer: answer(), feed: parsed() }, "f", T, {});
  s.items[0].openedAt = T;
  const html: Record<string, string> = {};
  s = after(s, { answer: answer(), feed: parseFeed(feedText("Edited", "New words."), "https://b.org/feed", T) }, "f", T + HOUR, html);
  expect(s.items[0]).toMatchObject({ title: "Edited", openedAt: T, firstSeen: T, docId: itemId("f", "g1") });
  expect(html.g1).toContain("New words.");
  const late = after(s, { answer: answer(), feed: parsed() }, "f", T + KEPT_FOR + 2 * HOUR, {});
  expect(late.items[0].hidden).toBe(true);
});

const get = (over: Partial<FeedAnswer> = {}) => vi.fn(async () => answer(over));
const followBlog = () => follow({ url: "https://b.org/feed", title: "" }, { get: get() });

describe("reading without filling the library", () => {
  it("opens an item without saving it, and keeps it under the same id", async () => {
    const source = await followBlog();
    const item = (await getState(source.id)).items[0];
    const id = await openItem(source, item);
    expect(await getDoc(id)).toBeUndefined();
    expect((await looseDoc(id))?.title).toBe("First");
    await setPosition({ docId: id, offset: 5, snippet: "words", progress: 0.4, updatedAt: T });
    await keepLoose(id);
    expect(await getDoc(id)).toMatchObject({ title: "First", siteName: "Blog", url: "https://b.org/1", progress: 0.4 });
    expect(await looseDoc(id)).toBeUndefined();
    expect((await getState(source.id)).items[0].saved).toBe(true);
    expect(await openItem(source, item)).toBe(id);
  });
  it("saves for later, puts aside and brings back", async () => {
    const source = await followBlog();
    const item = (await getState(source.id)).items[0];
    await setHidden(source.id, [item.key], true);
    expect([(await getState(source.id)).items[0].hidden, await getTexts(source.id)]).toEqual([true, {}]);
    await setHidden(source.id, [item.key], false);
    expect(await getDoc(await saveItem(source, item))).toBeTruthy();
    expect(await allHighlights()).toEqual([]);
  });
});

describe("a check", () => {
  it("changes the address for a permanent move on the same site, and asks for one to another site", async () => {
    const source = await followBlog();
    await checkSource(source, { get: get({ moved: true, url: "https://b.org/new" }), now: () => T });
    expect((await listFeeds())[0].url).toBe("https://b.org/new");
    await checkSource((await listFeeds())[0], { get: get({ moved: true, url: "https://other.org/feed" }), now: () => T });
    expect([(await listFeeds())[0].url, (await getState(source.id)).movedTo]).toEqual(["https://b.org/new", "https://other.org/feed"]);
  });
  it("counts days of failing from the first one", async () => {
    const source = await followBlog();
    const broken = vi.fn(async () => answer({ status: 500, text: "" }));
    await checkSource(source, { get: broken, now: () => T });
    await checkSource(source, { get: broken, now: () => T + DAY });
    expect(await getState(source.id)).toMatchObject({ errors: 2, failingSince: T });
  });
  it("forgets everything about a source that is no longer followed", async () => {
    const source = await followBlog();
    await unfollow(source);
    expect([await listFeeds(), await db().meta.where("key").startsWith("feed").count()]).toEqual([[], 0]);
  });
});

it("brings in an OPML list once", async () => {
  const opml = '<opml version="2.0"><body><outline text="News"><outline type="rss" text="A" xmlUrl="https://a.org/feed"/></outline></body></opml>';
  expect(await importOpml(opml)).toEqual({ added: 1, known: 0 });
  expect(await importOpml(opml)).toEqual({ added: 0, known: 1 });
  expect((await listFeeds())[0]).toMatchObject({ title: "A", tag: "News" });
});

it("says the publisher keeps the rest when the page has no more than the feed", async () => {
  const source = await followBlog();
  const item = (await getState(source.id)).items[0];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ html: "<html><body><article><h1>First</h1><p>Some words.</p></article></body></html>", url: "https://b.org/1" }), { headers: { "content-type": "application/json" } })));
  await expect(fetchFull(source, item)).rejects.toThrow(SUBSCRIBERS);
  vi.unstubAllGlobals();
});
