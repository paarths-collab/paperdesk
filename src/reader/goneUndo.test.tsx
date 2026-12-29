// @vitest-environment jsdom
// Undo of a removal after that highlight or word was deleted for good in another tab: deletion for good wins. With the
// real screen, engine and database.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { db } from "../lib/db";
import { deleteForGood } from "../lib/forever";
import { GONE, isGone } from "../lib/gone";
import { listHighlights, listWords, putHighlight, saveDoc } from "../lib/repo";
import { saveCards } from "../lib/study";
import type { Card, Highlight } from "../lib/types";
import type { KitApi } from "./kit";
import { chapters, layOut } from "./nav/test-page";
import { installDomStubs, installHighlightAPI, settle } from "./test-env";

const shaped = vi.hoisted(() => ({ api: null as KitApi | null, page: null as ReturnType<typeof import("./nav/test-page").layOut> | null }));
vi.mock("./kit", async (original) => {
  const kit = await original<typeof import("./kit")>();
  return { ...kit, create: (o: Parameters<typeof kit.create>[0]) => { const api = kit.create(o); shaped.api = api; shaped.page = layOut(api); return api; } };
});

import { ReaderScreen } from "./ReaderScreen";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement, root: Root;
const wait = (ms: number) => act(async () => { await settle(ms); });
const html = chapters(2);
const plain = new DOMParser().parseFromString(html, "text/html").body.textContent!;
const row = (id: string, start: number, more: Partial<Highlight> = {}): Highlight => ({ id, docId: "d1", color: "yellow", note: "", start, end: start + 14, text: plain.slice(start, start + 14), prefix: plain.slice(start - 32, start), suffix: plain.slice(start + 14, start + 46), section: "", created: 1, updatedAt: 1, deleted: false, ...more });
const stored = async (id: string) => (await db().highlights.get(id))!;
const press = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(500); };
const toast = () => document.querySelector(".kit-toast")?.textContent ?? "";
const until = async (ready: () => boolean | Promise<boolean>) => { for (let i = 0; i < 40 && !(await ready()); i++) await wait(100); };
const elsewhere = async (id: string) => { await act(async () => { await deleteForGood([{ table: "highlights", id }]); }); await wait(300); expect(isGone(await stored(id))).toBe(true); };

beforeEach(async () => {
  installDomStubs();
  installHighlightAPI();
  await Promise.all(db().tables.map((t) => t.clear()));
  await saveDoc({
    id: "d1", folderId: "", kind: "article", title: "A long one", author: "", siteName: "", url: "", sourceKey: "", html, text: plain, words: plain.split(/\s+/).length,
    leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
  history.replaceState(null, "", "#/read/d1");
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  await wait(100);
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function open() {
  await act(async () => { root.render(<ReaderScreen docId="d1" />); });
  await until(() => !!shaped.api && !shaped.api.isDestroyed() && shaped.api.highlights.length + shaped.api.words.length > 0);
}

describe("Undo after “Delete for good” elsewhere", () => {
  it("a highlight stays deleted, leaves the page again, and so does what it had made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await putHighlight(row("h1", 100));
    await saveCards([{ id: "h1:card", front: "?", back: "!", docId: "d1", highlightId: "h1", source: "auto", created: Date.now() } as Card]);
    await open();
    await act(async () => { shaped.api!.remove("h1"); });
    await until(async () => !!(await db().cards.get("h1:card"))?.deleted);
    await elsewhere("h1");
    await act(async () => { shaped.api!.undo(); });
    await until(() => toast().includes(GONE));
    await wait(500);
    expect(toast()).toContain(`${GONE}.`);
    expect(shaped.api!.highlights).toEqual([]);
    expect(await listHighlights("d1")).toEqual([]);
    expect(isGone(await stored("h1"))).toBe(true);
    expect((await db().cards.get("h1:card"))!.deleted).toBe(true);
    // Nothing is left to undo or redo of it.
    expect(shaped.api!.canUndo() || shaped.api!.canRedo()).toBe(false);
  }, 20_000);

  it("a saved word stays deleted and leaves the page again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await putHighlight(row("w1", 300, { lookup: { meaning: "A meaning", sentence: "A sentence" } }));
    await open();
    const spot = shaped.page!.box(304, 305);
    await act(async () => { for (const kind of ["pointerdown", "pointerup"]) shaped.api!.root.querySelector("p")!.dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX: 100, clientY: spot.top })); });
    await wait(500);
    await press(document.querySelector(".kit-pop [data-x='remove']"));
    await until(async () => (await listWords("d1")).length === 0);
    await elsewhere("w1");
    await press([...document.querySelectorAll(".kit-toast button")].find((b) => b.textContent === "Undo"));
    await until(() => toast().includes(GONE));
    expect(toast()).toContain(`${GONE}.`);
    expect(shaped.api!.words).toEqual([]);
    expect(isGone(await stored("w1"))).toBe(true);
  }, 20_000);
});
