// @vitest-environment jsdom
// Following a blog from its address, and reading without filling the library.
import "fake-indexeddb/auto";
import { byText, cleanup, click, flush, render, submit, type } from "./test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "./toast";
import { listDocs } from "../lib/repo";
import { setCurrentUser } from "../lib/db";
import { listFeeds } from "../lib/study";
import { Following } from "./Following";

const FEED = `<rss version="2.0"><channel><title>A blog</title><link>https://b.org/</link><item><title>On reading</title><link>https://b.org/1</link><description>Some words about reading.</description></item></channel></rss>`;
let n = 0;
beforeEach(() => {
  setCurrentUser(`following-${n++}`);
  location.hash = "#/following";
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost").searchParams.get("url")!;
    return new Response(JSON.stringify({ status: 200, url, moved: false, etag: "", modified: "", maxAge: 0, retryAfter: 0, type: "", text: FEED }), { headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
let el: HTMLElement;
const find = (name: RegExp | string) => byText(el, "button", name) ?? el.querySelector(`button[aria-label="${String(name)}"]`);
const press = (name: RegExp | string) => click(find(name));
const see = (text: string) => vi.waitFor(async () => { await flush(1); expect(el.textContent).toContain(text); });
const field = (label: string) => byText(el, "label", label)?.querySelector("input") ?? el.querySelector(`input[aria-label*="${label}" i]`);

describe("following", () => {
  it("follows an address, lists what is new, and saves nothing until asked", async () => {
    el = await render(<><Following /><Toaster /></>);
    await type(field("address"), "b.org/feed");
    await submit(el.querySelector("form"));
    await see("On reading");
    // Its own class: ".fw-acts" is another screen's row of buttons, with other rules.
    expect(el.querySelector(".fw-acts")).toBeNull();
    expect(el.querySelector(".fl-acts")).toBeTruthy();
    expect((await listFeeds()).map((f) => f.title)).toEqual(["A blog"]);
    expect(await listDocs()).toEqual([]);
    await press("Save for later");
    await vi.waitFor(async () => expect((await listDocs()).map((d) => d.title)).toEqual(["On reading"]));
  });

  it("puts an item aside and brings it back", async () => {
    el = await render(<><Following /><Toaster /></>);
    await type(field("address"), "b.org/feed");
    await submit(el.querySelector("form"));
    await see("On reading");
    await press("Not for me");
    await vi.waitFor(async () => { await flush(1); expect(el.textContent).not.toContain("On reading"); });
    await click(byText(document.body, "button", "Undo"));
    await see("On reading");
  });
});
