import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VIEW_FONTS } from "./appearance";
import { TYPEFACES } from "./typefaces";

const file = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");

describe("typefaces", () => {
  /** The families that fonts.css brings along, with the addresses their files are loaded from. */
  const imports = [...file("fonts.css").matchAll(/@import "(@[^/]+\/[^/"]+)(?:\/([^"]+))?"/g)];
  const brought = imports.map(([, pack, css]) => file(`../node_modules/${pack}/${css || "index.css"}`));
  const families = new Set(brought.flatMap((css) => [...css.matchAll(/font-family:\s*['"]([^'"]+)/g)].map((m) => m[1])));

  it("come with the app: every one you can choose, and nothing from another site", () => {
    expect(brought.length).toBeGreaterThan(15);
    for (const css of brought) expect(css).not.toMatch(/url\(["']?(https?:)?\/\//);
    for (const [id] of [...VIEW_FONTS.pocket, ...VIEW_FONTS.studio]) expect(families, id).toContain(TYPEFACES[id]);
    for (const name of ["Lora Variable", "IBM Plex Mono"]) expect(families).toContain(name);
  });

  it("come with their licence, as it asks", () => {
    const text = file("../public/typefaces.txt");
    for (const [, pack] of imports) expect(text, pack).toContain(file(`../node_modules/${pack}/LICENSE`).split("\n")[0].slice(0, 60));
    expect(text).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("have the same names in each look's styles as in the settings", () => {
    const common = file("reader/reader.css");
    for (const look of ["pocket", "studio"] as const) {
      const css = file(`reader/${look}.css`);
      for (const [id] of VIEW_FONTS[look]) {
        const rule = new RegExp(`:root\\[data-look(?:="${look}")?\\]\\[data-font="${id}"\\]\\{--read-font:"([^"]+)"`);
        expect((rule.exec(css) || rule.exec(common))?.[1], `${look} ${id}`).toBe(TYPEFACES[id]);
      }
    }
  });

  it("keep their optical sizes, so headings and small text look as they were drawn", () => {
    const sized = brought.filter((css) => /opsz/.test(css)).map((css) => /font-family:\s*['"]([^'"]+)/.exec(css)![1]);
    expect(new Set(sized)).toEqual(new Set(["Fraunces Variable", "Literata Variable", "Source Serif 4 Variable"]));
  });
});

describe("getting typefaces ready", () => {
  const load = vi.fn((_style: string, _text: string) => Promise.resolve([]));
  let ready: typeof import("./typefaces");
  const html = { dataset: {} as Record<string, string> };
  beforeEach(async () => {
    load.mockReset().mockResolvedValue([]);
    html.dataset = {};
    vi.stubGlobal("document", { fonts: { load }, documentElement: html });
    vi.resetModules();
    ready = await import("./typefaces");
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const asked = () => load.mock.calls.map((c) => c[0]);

  it("fetches regular, italic and bold of the one you read in, once, and only the file with a to z", () => {
    ready.readyTypefaces("pocket", "atkinson");
    ready.readyTypefaces("pocket", "atkinson");
    const name = '16px "Atkinson Hyperlegible Next Variable"';
    expect(asked().filter((s) => s.includes("Atkinson"))).toEqual([`400 ${name}`, `italic 400 ${name}`, `700 ${name}`]);
    expect(asked().some((s) => s.includes("Lora"))).toBe(true);
    expect(asked().some((s) => s.includes("Fraunces"))).toBe(false); // the phone look has no use for it
    expect(new Set(load.mock.calls.map((c) => c[1]))).toEqual(new Set(["a"]));
  });

  it("asks again for one that couldn't be fetched without a connection", async () => {
    load.mockRejectedValue(new Error("offline"));
    ready.readyTypefaces("studio", "literata");
    await Promise.resolve();
    load.mockReset().mockResolvedValue([]);
    ready.readyTypefaces("studio", "literata");
    expect(asked().some((s) => s.includes("Literata"))).toBe(true);
  });

  it("starts at once on a page that opens at an item, and waits for a quiet moment on the app's own screens", () => {
    vi.useFakeTimers();
    ready.startTypefaces();
    expect(load).not.toHaveBeenCalled();
    ready.readyTypefaces("studio", "sans", true);
    expect(load).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(asked().some((s) => s.includes("Inter Variable"))).toBe(true);
    html.dataset = { look: "pocket", font: "lexend" };
    ready.startTypefaces();
    expect(asked().some((s) => s.includes("Lexend"))).toBe(true);
  });

  it("does nothing where a browser can't", () => {
    vi.stubGlobal("document", { documentElement: html });
    expect(() => ready.readyTypefaces("studio", "spectral")).not.toThrow();
  });
});
