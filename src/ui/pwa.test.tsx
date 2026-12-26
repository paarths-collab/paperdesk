// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { byText, cleanup, click, flush, render } from "./test-utils";

/** A browser with a worker in charge of the page, and a newer one that waits and answers `same` when it is asked. */
async function open({ same, controlled = true, installing = false }: { same: boolean | null; controlled?: boolean; installing?: boolean }) {
  const told: unknown[] = [];
  const next = Object.assign(new EventTarget(), {
    state: installing ? "installing" : "installed",
    postMessage: (data: { type: string }, ports?: MessagePort[]) => { told.push(data); if (data.type === "IS_THIS_YOU" && same !== null) ports![0].postMessage(same); },
  });
  const become = (state: string) => act(async () => { next.state = state; next.dispatchEvent(new Event("statechange")); await new Promise((done) => setTimeout(done, 20)); });
  const sw = Object.assign(new EventTarget(), { controller: controlled ? {} : null, register: async () => Object.assign(new EventTarget(), { waiting: installing ? null : next, installing: installing ? next : null, update: async () => {} }) });
  Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
  vi.resetModules();
  const { registerServiceWorker, UpdateToast } = await import("./pwa");
  let quiet: (on: boolean) => void = () => {};
  function Screen() {
    const [reading, setReading] = useState(false);
    quiet = setReading;
    return <UpdateToast quiet={reading} />;
  }
  const el = await render(<Screen />);
  const read = (on: boolean) => act(async () => { quiet(on); });
  await act(async () => { registerServiceWorker(); await new Promise((done) => setTimeout(done, 20)); });
  return { el, told, become, read };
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

it("lies over nothing while someone reads, and remembers \u201cNot now\u201d", async () => {
  const { el, read } = await open({ same: false });
  await read(true);
  expect(el.textContent).toBe("");
  await read(false);
  expect(el.textContent).toContain("Update available");
  await click(el.querySelector('button[aria-label="Not now"]')!);
  await read(true);
  await read(false);
  expect(el.textContent).toBe("");
});

it.each(["activating", "activated"])("reloads at once when another window already let the new version take over (%s)", async (state) => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const { el, told, become } = await open({ same: false });
  await become(state);
  await click(byText(el, "button", "Reload"));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(told).not.toContainEqual({ type: "SKIP_WAITING" });
  vi.unstubAllGlobals();
});

it("reloads by itself when no change of worker follows", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const { el, told } = await open({ same: false });
  vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true });
  await click(byText(el, "button", "Reload"));
  expect(told.at(-1)).toEqual({ type: "SKIP_WAITING" });
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(reload).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(reload).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

it("takes the message away when a still newer version replaces the one that waited", async () => {
  const { el, become } = await open({ same: false });
  await become("redundant");
  expect(el.textContent).toBe("");
});

it("offers nothing that was replaced while it was being asked", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 200 });
  const { el, become } = await open({ same: null });
  await become("redundant");
  await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
  await flush();
  expect(el.textContent).toBe("");
});

it("hears of a version that was already on its way when it registered", async () => {
  const { el, become } = await open({ same: false, installing: true });
  expect(el.textContent).toBe("");
  await become("installed");
  expect(el.textContent).toContain("Update available");
});
