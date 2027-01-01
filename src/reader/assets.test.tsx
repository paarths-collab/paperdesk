// @vitest-environment jsdom
import { act, useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pngOf, zipFile } from "../lib/import/testing";
import type { Doc } from "../lib/types";
import { usePictures } from "./assets";
import type { KitApi } from "./kit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const synced = vi.hoisted(() => ({ enabled: true }));
vi.mock("../lib/autoSync", () => ({ useSyncStatus: () => synced }));
// The originals on this device (jsdom's files can't go through the test database).
const kept = vi.hoisted(() => ({}) as Record<string, File>);
vi.mock("../lib/study", () => ({ getFile: async (id: string) => kept[id] && { docId: id, blob: kept[id] } }));

const HTML = `<figure><img data-asset="a/map.png" alt="A map" width="600" height="400"><figcaption>The island</figcaption></figure>
<p>Words with a small <img data-asset="a/key.png" alt="key" width="20" height="20"> in them.</p>
<figure><img data-asset="a/two.png" alt="" width="300" height="200"><img data-asset="a/map.png" alt="The map again" width="600" height="400"></figure>
<p><img data-asset="" src="data:image/svg+xml;base64,PHN2Zy8+" alt="drawn"> <img src="data:image/png;base64,AAAA" alt="inside"></p>`;
const FILES = { "a/map.png": pngOf(600, 400), "a/key.png": pngOf(20, 20), "a/two.png": pngOf(300, 200) };

/** Tells the pictures when they come near the window, as the browser would. */
let watching: { tell: (el: Element, near: boolean) => void } | undefined;
class Watch {
  seen = new Set<Element>();
  constructor(call: IntersectionObserverCallback) { watching = { tell: (el, near) => { if (this.seen.has(el)) call([{ target: el, isIntersecting: near } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); } }; }
  observe(el: Element) { this.seen.add(el); }
  disconnect() { this.seen.clear(); }
}

function Page({ doc, html = HTML }: { doc: Doc; html?: string }) {
  const root = useRef<HTMLElement>(null), [engine, setEngine] = useState<KitApi | null>(null);
  useLayoutEffect(() => setEngine({ root: root.current! } as KitApi), []);
  usePictures(engine, doc);
  return <article ref={root} dangerouslySetInnerHTML={{ __html: html }} />;
}

const doc = (more: Partial<Doc> = {}) => ({ id: "d1", ...more }) as Doc;
let host: HTMLElement, root: Root, urls: string[], gone: string[];
const show = async (d: Doc) => { await act(async () => { root.render(<Page doc={d} />); }); await wait(); };
const wait = () => act(() => new Promise((r) => setTimeout(r, 120)));
const img = (name: string, n = 0) => host.querySelectorAll<HTMLImageElement>(`img[data-asset="a/${name}.png"]`)[n];
beforeEach(() => {
  synced.enabled = true; delete kept.d1; urls = []; gone = []; watching = undefined;
  vi.stubGlobal("IntersectionObserver", Watch);
  URL.createObjectURL = vi.fn((b: Blob) => { urls.push(b.type); return `blob:${urls.length}`; });
  URL.revokeObjectURL = vi.fn((u: string) => { gone.push(u); });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("pictures that stayed in the original file", () => {
  it("are read when they come near the window, and let go when they are far away", async () => {
    kept.d1 = zipFile(FILES, "book.epub");
    await show(doc());
    // The place is kept: something of the right size, with nothing to see.
    expect(decodeURIComponent(img("map").src)).toBe('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>');
    expect(urls).toEqual([]);
    watching!.tell(img("map"), true);
    watching!.tell(img("two"), true);
    await wait();
    expect([img("map").src, img("two").src]).toEqual(["blob:1", "blob:2"]);
    expect(urls).toEqual(["image/png", "image/png"]);
    expect(img("map", 1).src).toMatch(/^data:/);
    watching!.tell(img("map"), false);
    expect(img("map").src).toMatch(/^data:/);
    expect(gone).toEqual(["blob:1"]);
    watching!.tell(img("map"), true);
    await wait();
    expect(img("map").src).toBe("blob:3");
  });

  it("change nothing in the text, and leave the other pictures alone", async () => {
    kept.d1 = zipFile(FILES, "book.epub");
    const text = Object.assign(document.createElement("div"), { innerHTML: HTML }).textContent;
    await show(doc());
    expect(host.textContent).toBe(text);
    expect(host.querySelector<HTMLImageElement>('img[alt="drawn"]')!.src).toBe("data:image/svg+xml;base64,PHN2Zy8+");
    expect(host.querySelector<HTMLImageElement>('img[alt="inside"]')!.src).toBe("data:image/png;base64,AAAA");
    expect(host.querySelector("[data-away]")).toBeNull();
  });

  it("don't stop at one that is missing or passed by", async () => {
    kept.d1 = zipFile({ "a/two.png": pngOf(300, 200) }, "book.epub");
    await show(doc());
    for (const [p, near] of [[img("map"), true], [img("key"), true], [img("key"), false], [img("two"), true]] as const) watching!.tell(p, near);
    await wait();
    expect(img("two").src).toBe("blob:1");
    expect(img("map").src).toMatch(/^data:/);
    await act(async () => root.render(null));
    expect(gone).toEqual(["blob:1"]);
  });

  it("say where they are when the file isn't on this device", async () => {
    await show(doc());
    const said = () => [...host.querySelectorAll("[data-away]")].map((e) => e.getAttribute("data-away"));
    expect(said()).toEqual([
      "A map\nThis picture is in the original file on your other device. To see the pictures here, upload the same file on this device too.",
      "The map again\nThese 2 pictures are in the original file on your other device.",
    ]);
    expect(img("map").hasAttribute("src")).toBe(false);
    // Without sync there may be no other device.
    synced.enabled = false;
    await show(doc({ title: "again" }));
    expect(said()[1]).toBe("The map again\nThese 2 pictures are in the original file, which isn’t on this device.");
    expect(host.querySelectorAll("[data-away]")).toHaveLength(2);
  });
});
