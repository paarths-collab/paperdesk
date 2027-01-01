// @vitest-environment jsdom
// A page on its way from the browser to Paperdesk, with the extension's real scripts (background.js, bridge.js) and
// the app's real capture screen: that they understand each other, and that nobody else gets a page or slips one in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import bridge from "../../extension/bridge.js?raw";
import * as deps from "./deps";
import { Capture } from "./Capture";
import { fakeBrowser, ID, start, type Sender, type World } from "./extension-fake";
import { hrefFor, parseHash } from "./router";
import { byText, cleanup, click, flush, makeDoc, render } from "./test-utils";

const HERE = location.origin;
const PAGE = { url: "https://news.example/story", title: "Story", part: "page", html: "<article><p>Words</p></article>", plain: false };

/** A page's own messages carry their window and address; jsdom leaves both out. */
const post = (data: unknown, source: unknown = window, origin = HERE) => {
  const e = new MessageEvent("message", { data: structuredClone(data), origin });
  Object.defineProperty(e, "source", { value: source });
  window.dispatchEvent(e);
};

let world: World;
/** The popup asks the background to save (or connect, or show). */
const popup = (message: object) => world.send("popup", message, { id: ID, url: `chrome-extension://${ID}/popup.html` });
const save = async (then: string, part = "page") => (await popup({ type: "save", tab: 1, part, then })) as { key?: string; problem?: string };
/** Paperdesk's tab, as the background sees a message from it. */
const fromTab = (over: Partial<Sender> = {}): Sender => ({ id: ID, frameId: 0, tab: { id: world.list.at(-1)!.id }, url: world.list.at(-1)!.url, ...over });
const take = (key: string, over?: Partial<Sender>) => world.send("bridge", { type: "take", key }, fromTab(over));
/** What the popup would show; `null` when it isn't open. */
const heard: Record<string, unknown>[] = [];
const openPopup = () => world.api("popup").runtime.onMessage.addListener((news, _sender, answer) => { if (news?.to !== "popup") return; heard.push(news); answer(true); });

beforeEach(async () => {
  world = fakeBrowser({ origin: HERE, page: PAGE });
  await start("background", world);
  heard.length = 0;
  vi.spyOn(window, "postMessage").mockImplementation(((data: unknown) => void setTimeout(() => post(data))) as typeof window.postMessage);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); location.hash = ""; });

describe("the background gives a page away", () => {
  it("once, and only to the tab that was opened for it", async () => {
    const { key } = await save("read");
    const tab = world.list.at(-1)!;
    expect(tab).toMatchObject({ url: `${HERE}/#/capture?from=extension&key=${key}&then=read`, active: true });
    const others: Partial<Sender>[] = [{ tab: { id: 1 } }, { frameId: 2 }, { url: "https://evil.example/" }, { url: HERE.replace(/\d*$/, "9") + "/" }];
    for (const other of others) expect(await take(key!, other), JSON.stringify(other)).toEqual({ gone: true });
    expect(await take("x".repeat(32))).toEqual({ gone: true });
    expect(await take("not a key")).toEqual({ gone: true });
    expect(await take(key!)).toEqual({ page: PAGE });
    expect(await take(key!)).toEqual({ gone: true });
  });

  it("not after ten minutes, and forgets it then", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { key } = await save("read"), tab = fromTab();
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect(await world.send("bridge", { type: "take", key }, tab)).toEqual({ gone: true });
    await save("read");
    expect(Object.keys(world.storage.session.values)).toEqual([expect.not.stringContaining(key!)]);
  });

  it("also when it is too heavy for the browser’s own store", async () => {
    world.storage.session.set.mockImplementationOnce(async () => { throw new Error("QUOTA_BYTES exceeded"); });
    const { key } = await save("read");
    expect(await take(key!)).toEqual({ page: PAGE });
    expect(await take(key!)).toEqual({ gone: true });
  });

  it("only when its own popup asked: a page can’t start anything", async () => {
    const page = fromTab({ url: HERE + "/", tab: { id: 1 } });
    for (const type of ["save", "connect", "show"]) await expect(world.send("bridge", { type, tab: 1, then: "read", part: "page", origin: "https://evil.example" }, page)).rejects.toThrow();
    await expect(world.send("popup", { type: "save", tab: 1 }, { id: "another-extension", url: `chrome-extension://${ID}/popup.html` })).rejects.toThrow();
    expect(world.list).toHaveLength(1);
  });

  it("says so when a page can’t be read or is too big", async () => {
    world.page = null;
    expect((await save("read")).problem).toMatch(/Reload it and try again/);
    world.page = { tooBig: true };
    expect((await save("read")).problem).toMatch(/too big to hand over/);
    expect(world.list).toHaveLength(1);
  });
});

describe("the background hears how it went", () => {
  const news = (key: string, news: object, over?: Partial<Sender>) => world.send("bridge", { type: "result", key, news }, fromTab(over));

  it("tells the popup, and closes the tab that was only there to save", async () => {
    openPopup();
    const { key } = await save("later"), tab = world.list.at(-1)!;
    expect(tab.active).toBe(false);
    await news(key!, { state: "saved", id: "d1", title: "Story", note: "" });
    expect(heard).toEqual([{ to: "popup", key, state: "saved", id: "d1", title: "Story", note: "" }]);
    expect(world.tabs.remove).toHaveBeenCalledWith(tab.id);
    expect(world.storage.session.values).toEqual({});
  });

  it("waits with closing while the item is on its way to other devices", async () => {
    openPopup();
    const { key } = await save("later");
    await news(key!, { state: "saved", id: "d1", title: "Story", more: true });
    expect(heard).toHaveLength(1);
    expect(world.tabs.remove).not.toHaveBeenCalled();
    await news(key!, { state: "sent" });
    expect(heard).toHaveLength(1);
    expect(world.tabs.remove).toHaveBeenCalledOnce();
  });

  it("leaves a tab alone that somebody is looking at", async () => {
    openPopup();
    const { key } = await save("later"), tab = world.list.at(-1)!;
    tab.active = true;
    await news(key!, { state: "saved", id: "d1", title: "Story" });
    expect(world.tabs.remove).not.toHaveBeenCalled();
  });

  it("without a popup: a tick on the button, or the tab itself when it failed", async () => {
    const good = await save("later");
    await news(good.key!, { state: "saved", id: "d1", title: "Story" });
    expect(world.badge.text).toBe("✓");
    const bad = await save("later"), tab = world.list.at(-1)!;
    await news(bad.key!, { state: "failed", note: "No article." });
    expect(world.tabs.update).toHaveBeenCalledWith(tab.id, { active: true });
    expect(world.tabs.remove).toHaveBeenCalledOnce(); // only the first one
  });

  it("from nobody else", async () => {
    openPopup();
    const { key } = await save("later");
    await news(key!, { state: "saved", id: "d1" }, { tab: { id: 1 } });
    await news(key!, { state: "saved", id: "d1" }, { url: "https://evil.example/" });
    expect(heard).toEqual([]);
    expect(world.tabs.remove).not.toHaveBeenCalled();
  });

  it("asks for the person when Paperdesk doesn’t fetch the page", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    openPopup();
    const { key } = await save("later");
    await vi.advanceTimersByTimeAsync(9_000);
    expect(heard).toEqual([{ to: "popup", key, state: "waiting" }]);
    expect(await popup({ type: "show", key })).toEqual({ gone: false });
    expect(world.list.at(-1)!.active).toBe(true);
    expect(await popup({ type: "show", key: "x".repeat(32) })).toEqual({ gone: true });
  });
});

describe("connecting", () => {
  const answers = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => { if (body instanceof Error) throw body; return new Response(typeof body === "string" ? body : JSON.stringify(body)); }));
  const connect = (origin: string, seen = false) => { world.allowed.add(`${origin.replace(/:\d+$/, "")}/*`); return popup({ type: "connect", origin, seen }); };

  it("takes only a Paperdesk, and gives back the permission for anything else", async () => {
    answers({ name: "Another app" });
    expect((await connect("https://wrong.example")).problem).toMatch(/isn’t Paperdesk/);
    answers("<h1>Hello</h1>");
    expect((await connect("https://wrong.example")).problem).toMatch(/isn’t Paperdesk/);
    answers(new Error("no such host"));
    expect((await connect("https://wrong.example")).problem).toMatch(/Nothing answered/);
    expect(fetch).toHaveBeenCalledWith("https://wrong.example/manifest.webmanifest", expect.objectContaining({ credentials: "omit", redirect: "error" })); // no cookies, and this very address
    expect([...world.allowed]).toEqual([`${HERE.replace(/:\d+$/, "")}/*`]);
    expect(world.storage.local.values).toEqual({ origin: HERE });
  });

  it("moves to a new address: the old one is no longer allowed, and its script goes along", async () => {
    answers({ name: "Paperdesk" });
    expect(await connect("https://desk.example")).toEqual({ origin: "https://desk.example", problem: "" });
    expect([...world.allowed]).toEqual(["https://desk.example/*"]);
    expect(world.scripts()).toMatchObject([{ matches: ["https://desk.example/*"], js: ["bridge.js"] }]);
    expect(await popup({ type: "connect", origin: "https://refused.example" })).toMatchObject({ problem: expect.stringMatching(/Without that permission/) });
  });

  it("goes on by itself when the browser’s question closed the popup, and opens it again", async () => {
    answers({ name: "Paperdesk" });
    world.allowed.add("https://desk.example/*");
    world.storage.session.values.wanted = { origin: "https://desk.example", seen: false };
    await world.onAdded.call({ origins: ["https://desk.example/*"] });
    expect(world.storage.session.values).toEqual({ went: { origin: "https://desk.example", problem: "" }, link: undefined });
    expect(world.openPopup).toHaveBeenCalledOnce();
  });

  it("checks once when both ask, and gives both the same answer", async () => {
    answers({ name: "Another app" });
    const [a, b] = await Promise.all([connect("https://wrong.example"), connect("https://wrong.example")]);
    expect(a).toEqual(b);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("puts its script back after an update", async () => {
    await world.onInstalled.call({ reason: "update" });
    expect(world.scripts()).toMatchObject([{ id: "bridge", matches: [`${HERE.replace(/:\d+$/, "")}/*`] }]);
    expect(world.menu).toHaveBeenCalledWith(expect.objectContaining({ title: "Save link to Paperdesk", contexts: ["link"] }));
  });
});

describe("a link from the browser’s menu", () => {
  const info = { linkUrl: "https://news.example/other", linkText: "The other story" };
  const link = { url: info.linkUrl, title: info.linkText };

  it("is saved by the popup, which shows how it goes", async () => {
    await world.onClicked.call(info, { id: 1 });
    expect(world.openPopup).toHaveBeenCalledOnce();
    expect(world.storage.session.values).toEqual({ link });
    const { key } = await popup({ type: "save", tab: 1, then: "later", link });
    expect(await take(key)).toEqual({ page: { part: "link", ...link } });
  });

  it("is saved without it where a browser won’t open the popup", async () => {
    world.openPopup.mockRejectedValue(new Error("needs a click"));
    await world.onClicked.call(info, { id: 1 });
    expect(world.list.at(-1)).toMatchObject({ active: false, url: expect.stringContaining("&then=later") });
    expect(world.badge.text).toBe("…");
    delete world.storage.local.values.origin;
    await world.onClicked.call(info, { id: 1 });
    expect(world.list.at(-1)!.url).toBe(`chrome-extension://${ID}/popup.html?tab=1`);
  });
});

describe("from the extension to the library", () => {
  let closeTab = () => {};
  /** Runs the extension's script in this window, as in the tab the background opened last. */
  function runBridge() {
    const tab = world.list.at(-1)!;
    vi.stubGlobal("chrome", world.api("bridge", () => ({ id: ID, frameId: 0, tab: { id: tab.id }, url: tab.url })));
    const listen = vi.spyOn(window, "addEventListener");
    new Function(bridge)();
    const [type, hear] = listen.mock.calls[0];
    listen.mockRestore();
    closeTab = () => { window.removeEventListener(type, hear as EventListener); delete (globalThis as { paperdeskBridge?: boolean }).paperdeskBridge; };
  }
  /** The tab with both in it: the extension's script and the app's screen. */
  async function openTab() {
    location.hash = new URL(world.list.at(-1)!.url).hash;
    runBridge();
    const el = await render(<Capture route={parseHash(location.hash)} />);
    await act(async () => { await vi.waitFor(() => { if (/Getting the page|Saving|Reading the page/.test(el.textContent!)) throw new Error("not yet"); }, { timeout: 3000 }); });
    return el;
  }
  afterEach(() => closeTab());

  it("saves for later at once, says so in the popup, and leaves", async () => {
    openPopup();
    const { key } = await save("later"), tab = world.list.at(-1)!;
    const el = await openTab();
    expect(deps.extractArticle).toHaveBeenCalledWith(PAGE.html, PAGE.url, true);
    expect(vi.mocked(deps.saveDoc).mock.calls).toEqual([[expect.objectContaining({ url: PAGE.url, sourceKey: "url:news.example/story", folderId: "" })]]);
    expect(el.textContent).toContain("Saved");
    await vi.waitFor(() => expect(heard).toEqual([expect.objectContaining({ key, state: "saved", id: "new1" })]));
    await vi.waitFor(() => expect(world.tabs.remove).toHaveBeenCalledWith(tab.id));
    expect(location.hash).toBe("#/capture"); // the used key is out of the address
  });

  it("opens it in the chosen way instead", async () => {
    await save("read");
    await openTab().catch(() => {});
    expect(location.hash).toBe("#/read/new1");
  });

  it("shows it first when nobody chose a way", async () => {
    await save("");
    const el = await openTab();
    expect(el.querySelector(".preview")).not.toBeNull();
    expect(deps.saveDoc).not.toHaveBeenCalled();
    await click(byText(el, ".side button", "Discard"));
    expect(location.hash).toBe(hrefFor.library());
  });

  it("notices what is in the library already", async () => {
    openPopup();
    vi.mocked(deps.findBySource).mockResolvedValueOnce(makeDoc({ id: "old", title: "Story" }));
    await save("later");
    const el = await openTab();
    expect(el.textContent).toContain("Already in your library");
    expect(deps.saveDoc).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(heard).toEqual([expect.objectContaining({ state: "known", id: "old" })]));
  });

  it("keeps the page for another try when a part of the app didn’t load", async () => {
    await save("later");
    vi.mocked(deps.extractArticle).mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module: x.js"));
    const el = await openTab();
    expect(el.textContent).toContain("Check your connection, then try again.");
    expect(el.textContent).not.toContain("reload");
    await click(byText(el, "button", "Try again"));
    await act(() => flush());
    expect(el.textContent).toContain("Saved");
    expect(deps.saveDoc).toHaveBeenCalledTimes(1);
  });

  it("saves what looks like a double all the same, and says so with a way to the other one", async () => {
    openPopup();
    vi.mocked(deps.findDoubles).mockResolvedValueOnce([{ doc: makeDoc({ id: "old", title: "Story" }), why: "title" }]);
    await save("later");
    const el = await openTab();
    expect(deps.saveDoc).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain("Saved");
    expect(el.textContent).toContain("This looks like “Story”, which you already have");
    expect(byText(el, "a", "Open that one")!.getAttribute("href")).toBe("#/read/old");
    await vi.waitFor(() => expect(heard).toEqual([expect.objectContaining({ state: "saved", note: expect.stringContaining("This looks like “Story”") })]));
  });

  it("says what went wrong, here and in the popup", async () => {
    openPopup();
    vi.mocked(deps.extractArticle).mockRejectedValueOnce(Object.assign(new Error("none"), { code: "no-article" }));
    await save("later");
    const el = await openTab();
    expect(el.textContent).toMatch(/That didn’t work.*Select the words you want/s);
    await vi.waitFor(() => expect(heard).toEqual([expect.objectContaining({ state: "failed", note: expect.stringMatching(/Select the words/) })]));
  });

  it("finds nothing behind a key that was used", async () => {
    const { key } = await save("later");
    await take(key!);
    const el = await openTab();
    expect(el.textContent).toContain("The page didn’t arrive");
    expect(deps.saveDoc).not.toHaveBeenCalled();
  });

  it("speaks only on the connected Paperdesk, and only to its own window", async () => {
    const { key } = await save("later"), say = vi.mocked(window.postMessage);
    runBridge();
    await flush();
    expect(say.mock.calls).toEqual([[{ type: "paperdesk-extension", version: "1.0.0" }, HERE]]);
    say.mockClear();
    const ready = { type: "paperdesk-ready", key };
    post(ready, {}); // another window
    post(ready, window, "https://evil.example");
    post("paperdesk-ready");
    post({ type: "something-else", key });
    world.storage.local.values.origin = "http://localhost:9"; // the same host, but not the connected port
    post(ready);
    post({ type: "paperdesk-extension?" });
    await flush();
    await flush();
    expect(say).not.toHaveBeenCalled();
    expect(world.storage.session.values).toHaveProperty([`order:${key}`, "content"]); // still waiting for its own tab
  });
});
