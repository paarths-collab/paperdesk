// @vitest-environment jsdom
// The app's side of a hand-over: what #/capture accepts, and how it goes on after saving (?then=).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act, useEffect } from "react";
import * as deps from "./deps";
import { setAutoSync } from "../lib/autoSync";
import { db } from "../lib/db";
import { acceptHandOver, MAX_CAPTURE } from "./capture-logic";
import { Capture } from "./Capture";
import { useSent } from "./capture/sent";
import { parseHash } from "./router";
import { byText, cleanup, click, flush, makeDoc, render, result } from "./test-utils";

const KEY = "k".repeat(32), HERE = location.origin;
const page = { url: "https://news.example/story", title: "Story", part: "page", html: "<p>Hi</p>" };

describe("acceptHandOver", () => {
  const here = { window, origin: HERE };
  const from = (data: unknown, over = {}) => ({ source: window, origin: HERE, data, ...over });
  const good = { type: "paperdesk-page", key: KEY, page };

  it("takes a page, a part of one or a link, when they come from this very window with this key", () => {
    expect(acceptHandOver(from(good), KEY, here)).toEqual({ ...page, plain: false });
    expect(acceptHandOver(from({ ...good, page: { ...page, part: "selection", plain: true } }), KEY, here)).toMatchObject({ part: "selection", plain: true });
    expect(acceptHandOver(from({ ...good, page: { url: page.url, title: "T".repeat(900), part: "link", html: "<p>never used</p>" } }), KEY, here)).toEqual({ part: "link", url: page.url, title: "T".repeat(500), html: "" });
    expect(acceptHandOver(from({ type: "paperdesk-gone", key: KEY }), KEY, here)).toBe("gone");
  });

  it("refuses everything else", () => {
    const refused: [string, Parameters<typeof acceptHandOver>[0], string?][] = [
      ["another window", from(good, { source: {} })],
      ["no window", from(good, { source: null })],
      ["another site", from(good, { origin: "https://evil.example" })],
      ["another key", from({ ...good, key: "x".repeat(32) })],
      ["no key", from({ ...good, key: undefined })],
      ["a key that isn’t one, even if both agree", from({ ...good, key: "" }), ""],
      ["“gone” for another key", from({ type: "paperdesk-gone", key: "x".repeat(32) })],
      ["the bookmarklet’s message", from({ ...good, type: "reader-capture" })],
      ["words", from("paperdesk-page")],
      ["nothing", from(null)],
      ["no page", from({ ...good, page: null })],
      ["an unknown part", from({ ...good, page: { ...page, part: "everything" } })],
      ["an address that isn’t a web page", from({ ...good, page: { ...page, url: "javascript:alert(1)" } })],
      ["a file", from({ ...good, page: { ...page, url: "file:///etc/passwd" } })],
      ["an empty page", from({ ...good, page: { ...page, html: " " } })],
      ["a page that is too big", from({ ...good, page: { ...page, html: "x".repeat(MAX_CAPTURE + 1) } })],
    ];
    for (const [what, e, key = KEY] of refused) expect(acceptHandOver(e, key, here), what).toBeNull();
  });
});

describe("after somebody pressed Save in the extension", () => {
  const send = (data: unknown) => act(async () => {
    const e = new MessageEvent("message", { data, origin: HERE });
    Object.defineProperty(e, "source", { value: window });
    window.dispatchEvent(e);
  });
  let said: { type: string; news?: object }[];
  async function arrive(then: string, what: object = page) {
    location.hash = `#/capture?from=extension&key=${KEY}&then=${then}`;
    const el = await render(<Capture route={parseHash(location.hash)} />);
    await send({ type: "paperdesk-page", key: KEY, page: what });
    await flush();
    return el;
  }
  const news = () => said.filter((n) => n.type === "paperdesk-result").map((n) => n.news);
  beforeEach(() => { said = []; vi.spyOn(window, "postMessage").mockImplementation(((note: never) => void said.push(note)) as typeof window.postMessage); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); Object.defineProperty(navigator, "userActivation", { value: undefined, configurable: true }); location.hash = ""; });

  it("reads now, or one sentence at a time", async () => {
    await arrive("read");
    expect(location.hash).toBe("#/read/new1");
    cleanup();
    await arrive("sentence");
    expect(location.hash).toBe("#/read/new1?do=sentence");
  });

  it("listens: with one press first, because browsers stay silent until then", async () => {
    const el = await arrive("listen");
    expect(el.textContent).toContain("Ready to listen");
    expect(deps.saveDoc).toHaveBeenCalledOnce();
    await click(byText(el, "button", "Start listening"));
    expect(location.hash).toBe("#/read/new1?do=listen");
    cleanup();
    Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: true }, configurable: true });
    await arrive("listen");
    expect(location.hash).toBe("#/read/new1?do=listen");
  });

  it("opens what is already in the library instead of saving it twice", async () => {
    vi.mocked(deps.findBySource).mockResolvedValueOnce(makeDoc({ id: "old" }));
    await arrive("read");
    expect(location.hash).toBe("#/read/old");
    expect(deps.saveDoc).not.toHaveBeenCalled();
  });

  it("keeps selected words as an item of their own", async () => {
    vi.mocked(deps.findBySource).mockResolvedValue(makeDoc({ id: "old" }));
    await arrive("later", { ...page, part: "selection" });
    expect(deps.extractPasted).toHaveBeenCalledWith(page.html, page.url);
    expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({ title: "Story (selected part)", sourceKey: "", url: page.url }));
    vi.mocked(deps.findBySource).mockResolvedValue(undefined);
  });

  it("says when less was there than hoped for", async () => {
    vi.mocked(deps.extractArticle).mockResolvedValueOnce(result({ previewOnly: true }) as never);
    vi.mocked(deps.saveDoc).mockResolvedValueOnce(makeDoc({ id: "p", previewOnly: true }));
    expect((await arrive("later")).textContent).toMatch(/Saved.*Only a preview was visible/s);
    cleanup();
    vi.mocked(deps.saveDoc).mockResolvedValueOnce(makeDoc({ id: "f", words: 3 }));
    expect((await arrive("later")).textContent).toContain("Only 3 words were found on this page.");
    expect(news()).toMatchObject([{ state: "saved", id: "p", note: expect.stringContaining("preview") }, { state: "saved", id: "f", note: expect.stringContaining("3 words") }]);
  });

  it("fetches a link through Paperdesk, and leads to the page when the site says no", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(Object.assign(new Error("no"), { code: "blocked" }));
    const el = await arrive("later", { ...page, part: "link", html: "" });
    expect(deps.fetchPage).toHaveBeenCalledWith(page.url);
    expect(el.textContent).toContain("This site didn’t let Paperdesk download the page.");
    expect(byText(el, "a", "Open the page")!.getAttribute("href")).toBe(page.url);
    expect(news()).toMatchObject([{ state: "failed", note: expect.stringContaining("Open it in your browser") }]);
  });

  it("gives up in plain words when nothing arrives", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const el = await render(<Capture route={parseHash(`#/capture?from=extension&key=${KEY}&then=later`)} />);
    expect(el.textContent).toContain("Getting the page from your browser");
    await act(async () => { vi.advanceTimersByTime(11_000); });
    vi.useRealTimers();
    expect(el.textContent).toContain("The page didn’t arrive");
    expect(said.every((n) => n.type === "paperdesk-ready")).toBe(true);
  });

  it("never saves at once for the other ways in: anybody could write such an address", async () => {
    Object.defineProperty(window, "opener", { value: { postMessage: vi.fn() }, configurable: true });
    for (const address of [`#/capture?then=later&key=${KEY}`, `#/capture?from=clipboard&then=later&key=${KEY}`, `#/capture?from=share&url=https%3A%2F%2Fnews.example%2Fs&then=later&key=${KEY}`]) {
      const el = await render(<Capture route={parseHash(address)} />);
      await send({ type: "paperdesk-page", key: KEY, page });
      await flush();
      expect(deps.saveDoc, address).not.toHaveBeenCalled();
      expect(el.querySelector(".preview"), address).toBeNull();
      cleanup();
    }
    Object.defineProperty(window, "opener", { value: null, configurable: true });
  });
});

describe("waiting until a new item has left for the other devices", () => {
  let sent: ReturnType<typeof useSent>;
  const Probe = () => { const now = useSent(); useEffect(() => { sent = now; }); return null; };
  afterEach(() => { cleanup(); setAutoSync(false); });

  it("is not needed without Sync", async () => {
    await render(<Probe />);
    expect(sent("a")).toBeNull();
  });

  it("ends when the server has it", async () => {
    setAutoSync(true);
    await render(<Probe />);
    await db().outbox.put({ key: "docs:a", table: "docs", id: "a", v: "1" });
    let done = false;
    const wait = sent("a")!.then(() => { done = true; });
    await new Promise((ok) => setTimeout(ok, 500));
    expect(done).toBe(false);
    await db().outbox.delete("docs:a");
    await wait;
    expect(done).toBe(true);
  });
});
