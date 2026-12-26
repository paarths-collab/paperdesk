// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { byText, cleanup, click, flush, render } from "./test-utils";

/** A browser with a worker in charge of the page, and a newer one that waits and answers `same` when it is asked. */
async function open({ same, controlled = true }: { same: boolean | null; controlled?: boolean }) {
  const told: unknown[] = [];
  const next = { postMessage: (data: { type: string }, ports?: MessagePort[]) => { told.push(data); if (data.type === "IS_THIS_YOU" && same !== null) ports![0].postMessage(same); } };
  const sw = Object.assign(new EventTarget(), { controller: controlled ? {} : null, register: async () => Object.assign(new EventTarget(), { waiting: next, installing: null, update: async () => {} }) });
  Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
  vi.resetModules();
  const { registerServiceWorker, UpdateToast } = await import("./pwa");
  const el = await render(<UpdateToast />);
  await act(async () => { registerServiceWorker(); await new Promise((done) => setTimeout(done, 20)); });
  return { el, told };
}

beforeEach(() => { document.head.innerHTML = '<script src="/boot.js"></script><script src="/assets/index-1.js"></script><link rel="stylesheet" href="/assets/index-2.css"><link rel="icon" href="/icons/icon.svg">'; });
afterEach(() => { cleanup(); document.head.innerHTML = ""; vi.useRealTimers(); });

it("offers a new version to a page that isn't it yet", async () => {
  const { el, told } = await open({ same: false });
  expect(told).toEqual([{ type: "IS_THIS_YOU", files: ["/assets/index-1.js", "/assets/index-2.css"] }]);
  expect(el.textContent).toContain("Update available");
  await click(byText(el, "button", "Reload"));
  expect(told.at(-1)).toEqual({ type: "SKIP_WAITING" });
});

it("says nothing when the page is the new version already, or when the app was only just installed", async () => {
  expect((await open({ same: true })).el.textContent).toBe("");
  cleanup();
  const first = await open({ same: false, controlled: false });
  expect(first.el.textContent).toBe("");
  expect(first.told).toEqual([]);
});

it("offers it as well when the waiting one is too old to answer", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 200 });
  const { el } = await open({ same: null });
  await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
  await flush();
  expect(el.textContent).toContain("Update available");
});
