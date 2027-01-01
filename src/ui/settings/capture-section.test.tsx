// @vitest-environment jsdom
// Settings → Capture: the ways to save a page, and whether the browser extension is here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
vi.mock("../download", () => ({ downloadBlob: vi.fn() }));
import { act } from "react";
import manifest from "../../../extension/manifest.json";
import { downloadBlob } from "../download";
import { byText, cleanup, click, flush, render } from "../test-utils";
import { Toaster } from "../toast";
import { CaptureSection } from "./CaptureSection";
import { older } from "./ExtensionHelp";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const browser = (userAgent: string, maxTouchPoints = 0) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  Object.defineProperty(navigator, "maxTouchPoints", { value: maxTouchPoints, configurable: true });
};
const names = (el: Element) => [...el.querySelectorAll(".cap-name b")].map((b) => b.textContent);
const hello = (version: string, source: unknown = window, origin = location.origin) => act(async () => {
  const e = new MessageEvent("message", { data: { type: "paperdesk-extension", version }, origin });
  Object.defineProperty(e, "source", { value: source });
  window.dispatchEvent(e);
});

beforeEach(() => browser(CHROME));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("the ways to capture", () => {
  it("start with the extension on a computer, and stay closed until they are wanted", async () => {
    const el = await render(<CaptureSection />);
    expect(names(el)).toEqual(["Browser extension", "Bookmark button", "iPhone and iPad", "Android"]);
    expect(el.querySelectorAll("details[open]")).toHaveLength(0);
  });

  it("start with the phone in somebody’s hand", async () => {
    browser("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36", 5);
    expect(names(await render(<CaptureSection />))).toEqual(["Android", "iPhone and iPad", "Browser extension", "Bookmark button"]);
    cleanup();
    browser("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15", 5); // an iPad
    expect(names(await render(<CaptureSection />))[0]).toBe("iPhone and iPad");
  });
});

describe("the browser extension", () => {
  it("is asked for, and says so when it is here", async () => {
    const ask = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    const el = await render(<CaptureSection />);
    expect(ask).toHaveBeenCalledWith({ type: "paperdesk-extension?" }, location.origin);
    expect(el.textContent).not.toContain("Installed");
    await hello(manifest.version, {}); // another window can't claim it
    await hello(manifest.version, window, "https://evil.example");
    expect(el.textContent).not.toContain("Installed");
    await hello(manifest.version);
    expect(el.querySelector(".cap-badge")!.textContent).toBe("Installed");
    expect(el.textContent).toContain(`or ${manifest.commands._execute_action.suggested_key.default}.`);
    expect(el.textContent).not.toContain("There is a newer version");
  });

  it("points out a newer version, which nothing else would", async () => {
    const el = await render(<CaptureSection />);
    await hello("0.9.12");
    expect(el.textContent).toContain("There is a newer version of the extension.");
    expect(el.textContent).toContain("chrome://extensions");
    cleanup();
    browser("Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0");
    const fox = await render(<CaptureSection />);
    await hello("0.9.12");
    expect(fox.textContent).toMatch(/There is a newer version.*Load Temporary Add-on/);
    expect(fox.textContent).not.toContain("chrome://");
    expect([older("0.9.12", "1.0.0"), older("1.9.0", "1.10.0"), older("1.0", "1.0.1")]).toEqual([true, true, true]);
    expect([older("1.0.0", "1.0.0"), older("1.10.0", "1.9.9"), older("2.0", "1.9.9")]).toEqual([false, false, false]);
  });

  it("explains itself for the browser at hand, and for the other one", async () => {
    const el = await render(<CaptureSection />);
    expect(el.textContent).toContain("chrome://extensions");
    expect(el.textContent).toContain("Extract All");
    await click(byText(el, "button", "Firefox"));
    expect(el.textContent).toContain("about:debugging#/runtime/this-firefox");
    expect(el.textContent).toContain("Firefox forgets it when you close Firefox");
    cleanup();
    browser(CHROME + " Edg/159.0.0.0");
    expect((await render(<CaptureSection />)).textContent).toContain("edge://extensions");
  });

  it("comes from Paperdesk itself, and says so when it isn’t there", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("PK", { headers: { "content-type": "application/zip" } })));
    const el = await render(<><CaptureSection /><Toaster /></>);
    await click(byText(el, "button", "Download the extension"));
    await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.anything(), "paperdesk-extension.zip"));
    expect(fetch).toHaveBeenCalledWith("/extension/paperdesk-extension.zip");
    vi.mocked(downloadBlob).mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }))); // the app's own page
    await click(byText(el, "button", "Download the extension"));
    await flush();
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(el.querySelector("[role=alert]")!.textContent).toContain("couldn’t be downloaded");
  });
});
