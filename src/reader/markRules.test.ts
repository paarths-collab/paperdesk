// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { HL_COLORS, HL_PAGES, hlTone } from "../lib/palette";
import { keepMarkRules, markRules } from "./markRules";

const html = document.documentElement, sheet = () => document.querySelector('style[data-kit="marks"]')?.textContent ?? "";
const colour = (css: string, name: string) => css.split(`::highlight(kit-${name}){`)[1]?.split("}")[0];
const later = () => new Promise((r) => setTimeout(r, 0));
let end = () => {};
afterEach(() => { end(); for (const a of ["theme", "contrast", "marks"]) delete html.dataset[a]; });

describe("the rules for marked text", () => {
  it("has every highlighter in its strength for each page colour", () => {
    for (const page of Object.keys(HL_PAGES)) for (const { id } of HL_COLORS)
      expect(colour(markRules(page), id), `${id} on ${page}`).toBe(`background-color:${hlTone(page, id).fill}`);
    expect(markRules("no such colour")).toBe(markRules("paper"));
  });

  it("follows the page colour, the contrast and “Hide on the page”, and leaves nothing behind", async () => {
    html.dataset.theme = "white";
    end = keepMarkRules(document);
    expect(sheet()).toBe(markRules("white"));
    html.dataset.theme = "ember";
    await later();
    expect(sheet()).toBe(markRules("ember"));
    html.dataset.contrast = "strong";
    await later();
    expect(sheet()).toBe(markRules("ember", { strong: true }));
    html.dataset.marks = "off";
    await later();
    expect(colour(sheet(), "yellow")).toBeUndefined(); // no rule, no colour
    expect(colour(sheet(), "note")).toBe("text-decoration-line:none");
    expect(colour(sheet(), "meaning")).toBe("text-decoration-line:none"); // saved words too
    delete html.dataset.marks;
    await later();
    expect(colour(sheet(), "yellow")).toBe(`background-color:${hlTone("ember", "yellow").fill}`);
    end();
    expect(document.querySelector('style[data-kit="marks"]')).toBeNull();
  });

  // Ten times slower pages is what it costs (see markRules.ts), and nothing looks wrong when it happens.
  it("never asks for the page colour, or for anything else on <html>, in front of ::highlight()", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css")).map((f) => [f, readFileSync(`src/${f}`, "utf8")]);
    expect(files.length).toBeGreaterThan(10);
    const all = [...files, ...Object.keys(HL_PAGES).map((p) => [p, markRules(p, { strong: true })])];
    for (const [file, css] of all)
      for (const [, selector] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]*::highlight\([^)]*\)[^{};]*)\{/g))
        expect(selector, file).not.toMatch(/\[data-|:root|html/);
  });
});
