// @vitest-environment jsdom
// A scanned PDF with no words yet is not a finished one, and what there is to do about it is on the page.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScanPages } from "../ui/ocr/ScanPages";
import { besideName } from "./beside/open";
import { showPart, type Shown } from "./test-reader";

// (jsdom's files don't survive the database, so what was noted about the pages is stood in for.)
const read = vi.hoisted(() => new Set<string>());
vi.mock("../lib/ocr/store", async (real) => ({ ...(await real<typeof import("../lib/ocr/store")>()), getMeta: async (id: string) => (read.has(id) ? { pages: 2, lang: "eng", scans: [1], wanted: [1], read: [1] } : undefined) }));

let s: Shown | null = null;
afterEach(async () => { await s?.close(); s = null; vi.unstubAllGlobals(); });

describe("pages that are pictures", () => {
  it("are not read by having no words, and offer to be read where the words will be", async () => {
    s = await showPart(<ScanPages />, { html: "", doc: { id: "scan-1", extractor: "pdf", words: 0 } });
    await s.act(() => { window.dispatchEvent(new Event("scroll")); });
    await vi.waitFor(() => expect(document.querySelector(".ocr-empty button")?.textContent).toBe("Read the pages"));
    expect(s.api.progress ?? 0).toBe(0);
  });
  it("are offered in the menu only while one is unread", async () => {
    read.add("scan-2");
    s = await showPart(<ScanPages />, { doc: { id: "scan-2", extractor: "pdf" } });
    await vi.waitFor(async () => { await s!.act(() => {}); expect(s!.r.can("scan")).toBe(false); });
  });
});

describe("opening something beside", () => {
  it("is named for what it does: on a phone it takes the text’s place", () => {
    const screen = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    screen(true);
    expect(besideName()).toBe("Open beside");
    screen(false);
    expect(besideName()).toBe("Open and come back");
  });
});
