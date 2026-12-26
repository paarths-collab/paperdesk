// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import * as deps from "./deps";
import { acceptCapture, bookmarkletCode, parseClipboardCapture, SHORTCUT_SCRIPT } from "./capture-logic";
import { Capture } from "./Capture";
import { parseHash } from "./router";
import { byText, cleanup, click, flush, makeDoc, render, result } from "./test-utils";
import { captureNow } from "./capture/save";

const opener = { postMessage: vi.fn() };
const page = { type: "reader-capture", html: "<html><body><p>Hi</p></body></html>", url: "https://news.example/story", title: "Story" };

describe("acceptCapture", () => {
  it("accepts the page only from the opener, with an address on the sender's own origin", () => {
    expect(acceptCapture({ origin: "https://news.example", source: opener, data: page }, opener)).toEqual({ html: page.html, url: page.url, title: "Story" });
    // Another window
    expect(acceptCapture({ origin: "https://news.example", source: {}, data: page }, opener)).toBeNull();
    // No opener at all
    expect(acceptCapture({ origin: "https://news.example", source: null, data: page }, null)).toBeNull();
    // A site claiming to be a page on another site
    expect(acceptCapture({ origin: "https://evil.example", source: opener, data: page }, opener)).toBeNull();
    // Wrong shapes
    expect(acceptCapture({ origin: "https://news.example", source: opener, data: "reader-ready" }, opener)).toBeNull();
    expect(acceptCapture({ origin: "https://news.example", source: opener, data: { ...page, type: "other" } }, opener)).toBeNull();
    expect(acceptCapture({ origin: "https://news.example", source: opener, data: { ...page, html: "" } }, opener)).toBeNull();
    expect(acceptCapture({ origin: "null", source: opener, data: { ...page, url: "file:///x.html" } }, opener)).toBeNull();
  });
});

describe("bookmarklet and Shortcut", () => {
  it("is valid JavaScript that only answers Paperdesk's own window", () => {
    const code = bookmarkletCode("https://reader.example");
    expect(code.startsWith("javascript:")).toBe(true);
    const src = decodeURIComponent(code.slice("javascript:".length));
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('var O="https://reader.example"');
    expect(src).toContain("e.origin===O&&e.source===w");
    expect(src).toContain("w.postMessage(m,O)");
    expect(src).toContain('O+"/#/capture"');
  });

  it("reads back a page the Shortcut copied", () => {
    const text = "<!-- reader-url: https://news.example/s -->\n<html><head><title>T</title></head><body><p>x</p></body></html>";
    expect(parseClipboardCapture(text)).toMatchObject({ url: "https://news.example/s", title: "T" });
    expect(parseClipboardCapture("just some words")).toBeNull();
    expect(parseClipboardCapture('<html><head><link rel="canonical" href="https://c.example/p"></head><body><p>x</p></body></html>')?.url).toBe("https://c.example/p");
    expect(() => new Function("completion", SHORTCUT_SCRIPT)).not.toThrow();
  });
});

describe("Capture screen", () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); Object.defineProperty(window, "opener", { value: null, configurable: true }); });

  async function withOpener() {
    Object.defineProperty(window, "opener", { value: opener, configurable: true });
    return render(<Capture route={parseHash("#/capture")} />);
  }
  const send = (data: unknown, origin: string, source: unknown) =>
    act(async () => {
      const ev = new MessageEvent("message", { data, origin });
      Object.defineProperty(ev, "source", { value: source });
      window.dispatchEvent(ev);
    });

  it("tells its opener it's ready, then takes the page only from the opener on the page's origin", async () => {
    const el = await withOpener();
    expect(opener.postMessage).toHaveBeenCalledWith("reader-ready", "*");
    expect(el.textContent).toContain("Waiting for the page");

    await send(page, "https://evil.example", opener); // origin doesn't match the page's address
    await send(page, "https://news.example", window); // not the opener
    await flush();
    expect(deps.extractArticle).not.toHaveBeenCalled();

    await send(page, "https://news.example", opener);
    await flush();
    expect(deps.extractArticle).toHaveBeenCalledWith(page.html, page.url, true);
    expect(el.querySelector(".preview")).not.toBeNull();
    expect(el.querySelector(".preview .kick")?.textContent).toContain("Captured");

    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ url: "https://news.example/story", sourceKey: "url:news.example/story" });
  });

  it("stores the language of what was captured", async () => {
    vi.mocked(deps.extractArticle).mockResolvedValue(result({ lang: "hi" }));
    await captureNow({ part: "page", url: "https://news.example/story", title: "Story", html: "<p>Hi</p>" });
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ lang: "hi" });
  });

  it("says when a captured page is already saved", async () => {
    vi.mocked(deps.findBySource).mockResolvedValue(makeDoc({ id: "s1", title: "Story" }));
    const el = await withOpener();
    await send(page, "https://news.example", opener);
    await flush();
    expect(el.textContent).toContain("Already in your library: “Story”");
    expect(deps.extractArticle).not.toHaveBeenCalled();
  });

  it("pastes a page the Shortcut copied", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { readText: vi.fn(async () => "<!-- reader-url: https://news.example/story -->\n<html><body><p>Hi</p></body></html>") },
      configurable: true,
    });
    const el = await render(<Capture route={parseHash("#/capture?from=clipboard")} />);
    expect(el.textContent).toContain("Your Shortcut copied the page");
    await click(byText(el, "button", "Paste captured page"));
    expect(deps.extractArticle).toHaveBeenCalledWith(expect.stringContaining("<p>Hi</p>"), "https://news.example/story", true);
  });
});
