// @vitest-environment jsdom
// Paperdesk in the phone's share menu, and the shortcuts on its icon.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import manifestText from "../../public/manifest.webmanifest?raw";
import worker from "../../public/sw.js?raw";
import { linkIn, sharedRoute, sharedThings } from "./capture-logic";
import { Capture } from "./Capture";
import { Continue, toContinue } from "./Continue";
import { hrefFor, parseHash } from "./router";
import { byText, cleanup, click, flush, makeDoc, render } from "./test-utils";

const manifest = JSON.parse(manifestText) as { share_target: { action: string; method: string; params: Record<string, string> }; shortcuts: { name: string; url: string }[] };
const LINK = "https://news.example/story";
const things = (shared: Record<string, string>) => sharedThings(new URLSearchParams(shared));

describe("what another app shared", () => {
  it("becomes a place in the app, whatever the phone fills in", () => {
    expect(sharedRoute("")).toBeNull();
    expect(sharedRoute("?utm_source=x&url=https://news.example")).toBeNull();
    const { params, method } = manifest.share_target;
    expect(method).toBe("GET");
    for (const [what, name] of Object.entries(params)) {
      const route = parseHash(sharedRoute(`?${new URLSearchParams({ [name]: "Tea & cake #1", other: "x" })}`)!);
      expect([route.name, Object.fromEntries(route.params)]).toEqual(["capture", { from: "share", [what]: "Tea & cake #1" }]);
    }
    expect(sharedRoute("?share-title=&share-text=%20&share-url=")).toBe("#/capture?from=share");
  });

  it("has its link found, wherever it is", () => {
    const found: [string, string][] = [
      [LINK, LINK],
      [`Look at this: ${LINK}.`, LINK],
      [`“${LINK}”`, LINK],
      [`(see ${LINK})`, LINK],
      ["https://en.example/wiki/Paper_(craft)", "https://en.example/wiki/Paper_(craft)"],
      ["(https://en.example/wiki/Paper_(craft)).", "https://en.example/wiki/Paper_(craft)"],
      ["www.news.example/story", "https://www.news.example/story"],
      [`"Some words" ${LINK}#:~:text=Some%20words`, LINK],
      [`${LINK}?a=1&b=2#part\nSent from my phone`, `${LINK}?a=1&b=2#part`],
      ["Nothing here", ""],
      ["ftp://files.example/a and javascript:alert(1)", ""],
    ];
    for (const [words, link] of found) expect(linkIn(words), words).toBe(link);
  });

  it("is a link, words, or both", () => {
    expect(things({ title: "Story", text: LINK })).toEqual({ link: { part: "link", url: LINK, title: "Story", html: "", shared: true } });
    expect(things({ url: LINK })).toEqual({ link: { part: "link", url: LINK, title: "", html: "", shared: true } });
    expect(things({ text: `The last boats ${LINK}` })).toMatchObject({ link: { url: LINK, title: "The last boats" } });
    expect(things({ title: LINK })).toMatchObject({ link: { url: LINK, title: "" } });
    expect(things({ title: "Poem", text: "First line\nSecond line" })).toEqual({ words: { part: "page", url: "", title: "Poem", html: "First line\nSecond line", plain: true } });
    const both = things({ text: `“${"word ".repeat(20).trim()}” ${LINK}` });
    expect(both).toMatchObject({ link: { url: LINK }, words: { part: "selection", url: LINK, plain: true } });
    expect(both.words!.html).not.toContain("http");
    expect(things({ title: "Only a line" })).toEqual({ words: { part: "page", url: "", title: "", html: "Only a line", plain: true } });
    expect(things({})).toEqual({});
  });
});

describe("the share screen", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);
  const open = (shared: Record<string, string>) => render(<Capture route={parseHash(`#/capture?${new URLSearchParams({ from: "share", ...shared })}`)} />);

  it("does nothing by itself: any page could open this address", async () => {
    const el = await open({ title: "Story", text: LINK });
    expect(el.textContent).toContain("Save to Paperdesk");
    expect(el.querySelector(".cap-thing")!.textContent).toBe("Storynews.example");
    for (const work of [deps.fetchPage, deps.findBySource, deps.saveDoc]) expect(work).not.toHaveBeenCalled();
  });

  it("saves a link when asked, and says so", async () => {
    const el = await open({ title: "Story", text: LINK });
    await click(byText(el, "button", "Save for later"));
    await flush();
    expect(deps.fetchPage).toHaveBeenCalledWith(LINK);
    expect(deps.saveDoc).toHaveBeenCalledOnce();
    expect(el.textContent).toContain("Saved");
    expect(byText(el, "a", "Read now")!.getAttribute("href")).toBe("#/read/new1");
  });

  it("offers to try again when that fails", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(Object.assign(new Error("offline"), { code: "no-server" }));
    const el = await open({ text: LINK });
    await click(byText(el, "button", "Read now"));
    await flush();
    expect(el.textContent).toContain("Try again when you’re online.");
    await click(byText(el, "button", "Try again"));
    await flush();
    expect(location.hash).toBe("#/read/new1");
  });

  it("knows a way round a site that turns Paperdesk away: sharing the words themselves", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(Object.assign(new Error("no"), { code: "blocked" }));
    const el = await open({ text: LINK });
    await click(byText(el, "button", "Save for later"));
    await flush();
    expect(el.textContent).toContain("Open it, select the words you want and share those with Paperdesk.");
    expect(byText(el, "a", "Open the page")!.getAttribute("href")).toBe(LINK);
  });

  it("keeps shared words on the device", async () => {
    const el = await open({ title: "Poem", text: "First line\nSecond line" });
    expect(el.querySelector(".cap-words")!.textContent).toBe("First line\nSecond line");
    await click(byText(el, "button", "Save for later"));
    await flush();
    expect(deps.fetchPage).not.toHaveBeenCalled();
    expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({ title: "Poem", siteName: "Shared", url: "", sourceKey: "", text: expect.stringMatching(/First line\s+Second line/) }));
  });

  it("offers the words beside a link on their own", async () => {
    const words = "One day the harbour was quiet, and nobody on the quay looked up from the nets.";
    const el = await open({ title: "Story", text: `${words} ${LINK}` });
    await click(byText(el, "button", "Save only these words"));
    await flush();
    expect(deps.fetchPage).not.toHaveBeenCalled();
    expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({ title: "Story (selected part)", url: LINK, sourceKey: "", text: words }));
  });

  it("says when nothing came with it", async () => {
    expect((await open({})).textContent).toContain("Nothing came with it");
  });
});

describe("the service worker and shared words", () => {
  it("asks the network for the plain app, never for the words", async () => {
    const O = "https://reader.example", asked: string[] = [], handlers: Record<string, (e: object) => void> = {};
    class Request { url: string; method = "GET"; mode = "navigate"; constructor(url: string) { this.url = new URL(url, O).href; } }
    const self = { location: { origin: O }, addEventListener: (type: string, f: (e: object) => void) => { handlers[type] = f; } };
    new Function("self", "caches", "fetch", "Request", worker)(self, { open: async () => ({ match: async () => undefined, put: async () => {} }) }, async (r: Request) => { asked.push(r.url); return new Response("app"); }, Request);
    let answer: Promise<Response> | undefined;
    for (const path of ["/?share-text=secret%20words", "/?share-title=a&share-url=https%3A%2F%2Fnews.example", "/?other=1"]) {
      handlers.fetch({ request: new Request(path), respondWith: (r: Promise<Response>) => { answer = r; } });
      expect(await (await answer)!.text()).toBe("app");
    }
    expect(asked).toEqual([`${O}/`, `${O}/`, `${O}/?other=1`]);
  });
});

describe("shortcuts on the app’s icon", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);
  it("all lead somewhere", () => {
    expect(manifest.shortcuts.map((s) => [s.name, parseHash(s.url.slice(1)).name])).toEqual([["Continue reading", "continue"], ["Add something to read", "add"], ["Practice", "practice"]]);
  });

  it("continues what is under way, not what was only looked into since", () => {
    const read = makeDoc({ id: "read", openedAt: 5, progress: 0.2 }), looked = makeDoc({ id: "looked", openedAt: 9 });
    expect(toContinue([read, looked])?.id).toBe("read");
    // A long book a hundredth read is under way as well.
    expect(toContinue([looked, makeDoc({ id: "novel", openedAt: 3, progress: 0.015, words: 100_000 })])?.id).toBe("novel");
    expect(toContinue([looked])?.id).toBe("looked");
  });

  it("continue with what was opened last and isn’t finished", async () => {
    const docs = [makeDoc({ id: "older", openedAt: 5, progress: 0.4 }), makeDoc({ id: "newer", openedAt: 9, progress: 0.1 }), makeDoc({ id: "done", openedAt: 20, done: true }), makeDoc({ id: "unopened" })];
    expect(toContinue(docs)?.id).toBe("newer");
    expect(toContinue([docs[2], docs[3]])).toBeUndefined();
    vi.mocked(deps.listDocs).mockResolvedValueOnce(docs);
    await render(<Continue />);
    expect(location.hash).toBe("#/read/newer");
    await render(<Continue />);
    expect(location.hash).toBe(hrefFor.home());
  });
});
