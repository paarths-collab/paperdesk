// @vitest-environment jsdom
// Reading on after a jump to a highlight or a saved word, with the real screen, engine, way back and database: which
// place is kept, and when the way back goes.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { db } from "../lib/db";
import { getPosition, putHighlight, saveDoc, setPosition } from "../lib/repo";
import type { KitApi } from "./kit";
import { chapters, layOut } from "./nav/test-page";
import { installDomStubs, installHighlightAPI, settle } from "./test-env";

// The real engine, given a shape as soon as it is made (jsdom has no layout) and then put at the saved place.
// (`above`: how far above the saved place the page first stands, as a turned page that holds it mid-way does.)
const shaped = vi.hoisted(() => ({ above: 0, api: null as KitApi | null, page: null as ReturnType<typeof import("./nav/test-page").layOut> | null }));
vi.mock("./kit", async (original) => {
  const kit = await original<typeof import("./kit")>();
  return {
    ...kit,
    create: (o: Parameters<typeof kit.create>[0]) => {
      const api = kit.create(o);
      shaped.api = api;
      shaped.page = layOut(api);
      // (A page has a height: the screen asks whether the held place is in sight.)
      Object.defineProperty(api.root, "clientHeight", { configurable: true, get: () => 1000 });
      if (o.position) api.restore(o.position);
      if (shaped.above) shaped.page.scroll(shaped.page.y - shaped.above);
      return api;
    },
  };
});

import { ReaderScreen } from "./ReaderScreen";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement, root: Root;
const wait = (ms: number) => act(async () => { await settle(ms); });
/** Time passes with someone there, a few seconds at a time. */
async function read(seconds: number) {
  for (let s = 0; s < seconds; s += 5) await act(async () => { window.dispatchEvent(new Event("pointermove")); await vi.advanceTimersByTimeAsync(5000); });
}
const scroll = async (to: number) => { await act(async () => { shaped.page!.scroll(to); }); await wait(500); };
const pill = () => document.querySelector(".nv-back");
const press = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(500); };
const saved = async () => (await getPosition("d1"))!.offset;
const at = (words: string) => shaped.api!.text().indexOf(words);

const html = chapters(6);
const plain = new DOMParser().parseFromString(html, "text/html").body.textContent!;
const chapter = (n: number) => plain.indexOf(`Chapter ${n}`);

async function open(savedAt: number, target: number, far = true) {
  await setPosition({ docId: "d1", offset: savedAt, snippet: plain.slice(savedAt, savedAt + 40), progress: 0.2, updatedAt: Date.now() });
  await putHighlight({ id: "w1", docId: "d1", color: "yellow", note: "", start: target, end: target + 14, text: plain.slice(target, target + 14), prefix: plain.slice(target - 32, target), suffix: plain.slice(target + 14, target + 46), section: "", created: 1, updatedAt: 1, deleted: false });
  history.replaceState(null, "", "#/read/d1?h=w1");
  await act(async () => { root.render(<ReaderScreen docId="d1" />); });
  for (let i = 0; i < 40 && !(far ? pill() : shaped.page!.y && !location.hash.includes("?")); i++) await wait(100);
  if (far) expect(pill()).not.toBeNull();
  else { await wait(500); expect(pill()).toBeNull(); }
}
const backUp = () => press([...document.querySelectorAll(".nv-back button")].find((b) => b.textContent!.includes("Back to where you were")));

beforeEach(async () => {
  shaped.above = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 20, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  installDomStubs();
  installHighlightAPI();
  await Promise.all(db().tables.map((t) => t.clear()));
  await saveDoc({
    id: "d1", folderId: "", kind: "article", title: "A long one", author: "", siteName: "", url: "", sourceKey: "", html, text: plain, words: plain.split(/\s+/).length,
    leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  // jsdom draws its frames by a timer: one still waiting would stop all later frames when the fake clock goes.
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("reading on after a jump", () => {
  it("further on than the reading place: it becomes the place, and the way back goes", async () => {
    const was = chapter(2) + 300, there = chapter(5) + 400;
    await open(was, there);
    // Only looking: the place left is still the saved one.
    await read(10);
    expect(await saved()).toBe(was);
    await read(40);
    expect(pill()).toBeNull();
    await wait(500);
    expect(Math.abs((await saved()) - there)).toBeLessThan(200);
    // From here on it is saved as usual.
    await scroll(shaped.page!.y + 900);
    expect(await saved()).toBeGreaterThan(there + 600);
  });

  it("earlier than the reading place: the later place and the way back stay, until the contents lead further on", async () => {
    const was = chapter(3) + 300;
    // (On a phone, where the contents open as a sheet.)
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    await open(was, chapter(2) + 200);
    await read(45);
    await scroll(shaped.page!.y + 300);
    expect(pill()).not.toBeNull();
    expect(await saved()).toBe(was);
    await act(async () => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true })); });
    await wait(500);
    await press([...document.querySelectorAll(".nv-list .nv-go")].find((b) => b.textContent!.includes("Chapter 5")));
    expect(await saved()).toBe(was);
    await read(45);
    await wait(500);
    expect(pill()).toBeNull();
    expect(Math.abs((await saved()) - at("Chapter 5"))).toBeLessThan(200);
  });

  it.each([["further on", 2, 5], ["earlier", 3, 2]])("“Stay here” keeps a jump %s at once", async (_way, from, to) => {
    const there = chapter(to) + 400;
    await open(chapter(from) + 300, there);
    await press(document.querySelector("[aria-label='Stay here']"));
    await wait(500);
    expect(Math.abs((await saved()) - there)).toBeLessThan(200);
  });

  it("going back returns to the place that was kept", async () => {
    const was = chapter(2) + 300;
    await open(was, chapter(5) + 400);
    await press([...document.querySelectorAll(".nv-back button")].find((b) => b.textContent!.includes("Back to where you were")));
    await wait(500);
    expect(pill()).toBeNull();
    expect(Math.abs((await saved()) - was)).toBeLessThan(200);
  });

  it.each([["before", -200], ["after", 200]])("a word close %s the place needs no way back, and reading further back is saved", async (_side, by) => {
    const was = chapter(4) + 1300;
    await open(was, was + by, false);
    await scroll(shaped.page!.y - 2500);
    expect(pill()).toBeNull();
    expect(await saved()).toBeLessThan(was - 1800);
  });

  it("after going back, a little up keeps the place; further back is saved", async () => {
    const was = chapter(3) + 300;
    shaped.above = 300;
    await open(was, chapter(5) + 400);
    await backUp();
    expect(pill()).toBeNull();
    // Back on a page that begins above the place: it is in sight there, and still the saved one.
    expect(await saved()).toBe(was);
    await scroll(shaped.page!.y - 2000);
    expect(await saved()).toBeLessThan(was - 1800);
  });

  it("the same link again after scrolling back by hand offers the way back again", async () => {
    const was = chapter(2) + 300;
    await open(was, chapter(5) + 400);
    // (To the very line it was left from: the title is 200 high, and the line lies 72 down.)
    await scroll(200 + was - 72);
    expect(pill()).toBeNull();
    await act(async () => { location.hash = "#/read/d1?h=w1"; window.dispatchEvent(new Event("hashchange")); });
    for (let i = 0; i < 40 && !pill(); i++) await wait(100);
    expect(pill()).not.toBeNull();
    expect(Math.abs((await saved()) - was)).toBeLessThan(10);
  });
});
