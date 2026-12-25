// @vitest-environment jsdom
// Settings → Reading with the real database behind it: what is pressed is what is saved.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../lib/db";
import { DEFAULT_COMFORT, DEFAULT_MODES } from "../../lib/reading";
import { DEFAULT_SETTINGS, getSettings, setSettings } from "../../lib/repo";
import { listPresets, savePreset } from "../../lib/study";
import type { Settings } from "../../lib/types";
import { useLoadedSettings } from "../common";
import { cleanup, render } from "../test-utils";
import { ReadingSection } from "./ReadingSection";

let el: HTMLElement;
const Page = () => { const settings = useLoadedSettings(); return settings && <ReadingSection settings={settings} />; };
const words = (x: Element | null | undefined) => (x?.textContent ?? "").replace(/\s+/g, " ").trim();
const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const named = (name: string) => [...el.querySelectorAll<HTMLElement>("button, summary, a")].find((b) => (b.getAttribute("aria-label") ?? words(b)).startsWith(name));
const press = async (name: string) => { const b = named(name); if (!b) throw new Error(`No button “${name}”`); await act(async () => { b.click(); }); await wait(); };
const enter = async (q: string, value: string) => {
  const field = el.querySelector<HTMLInputElement>(q)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
  await wait();
};
const show = async (settings: Partial<Settings> = {}) => { await setSettings({ ...DEFAULT_SETTINGS, setupAt: 1, ...settings }); el = await render(<Page />); await wait(); };
const example = () => el.querySelector<HTMLElement>(".wy-example")!;

beforeEach(async () => { window.innerWidth = 1280; await db().presets.clear(); });
afterEach(cleanup);

describe("Settings → Reading", () => {
  it("switches the aids on that every item opens with", async () => {
    await show();
    expect(el.querySelector('input[aria-label="When it moves by itself"]')).toBeNull();
    await press("Phrase"); await press("Spotlight");
    expect((await getSettings()).modes).toEqual({ ...DEFAULT_MODES, guide: "phrase", spotlight: true });
    expect(named("Spotlight")!.getAttribute("aria-pressed")).toBe("true");
    await enter('input[aria-label="Words at a time"]', "5"); await enter('input[aria-label="When it moves by itself"]', "180");
    expect((await getSettings()).modes).toMatchObject({ phrase: 5, wpm: 180 });
    expect(named("Set up again")!.getAttribute("href")).toBe("#/setup");
  });

  it("shows comfort at once in a small example", async () => {
    await show();
    await press("Lexend"); await press("Loose"); await enter('input[aria-label="Text size"]', "24");
    expect(await getSettings()).toMatchObject({ font: { pocket: "lexend", studio: "lexend" }, leading: "loose", size: 24 });
    expect(example().style.fontFamily).toContain("Lexend Variable");
    expect([example().style.fontSize, example().dataset.leading]).toEqual(["24px", "loose"]);
    await press("Spacing and contrast"); await enter('input[aria-label="Word spacing"]', "0.2"); await press("Strong");
    expect((await getSettings()).comfort).toEqual({ ...DEFAULT_COMFORT, word: 0.2, contrast: "strong" });
    expect([example().style.wordSpacing, example().dataset.contrast]).toEqual(["0.2em", "strong"]);
    await press("Back to usual spacing");
    expect((await getSettings()).comfort).toEqual({ ...DEFAULT_COMFORT, contrast: "strong" });
  });

  it("chooses a typeface for both looks, where both have it", async () => {
    await show({ font: { pocket: "sourceserif", studio: "literata" } });
    // Fraunces is only there in Studio.
    await press("Fraunces");
    expect((await getSettings()).font).toEqual({ pocket: "sourceserif", studio: "fraunces" });
    await press("Spectral");
    expect((await getSettings()).font).toEqual({ pocket: "spectral", studio: "spectral" });
  });

  it("renames own presets, and deletes them with a way back", async () => {
    await savePreset({ name: "Train", minutes: 10, created: 1 }); await savePreset({ name: "Garden", created: 2 });
    await show();
    await press("Rename “Train”");
    expect(document.activeElement).toBe(el.querySelector(".wy-set input"));
    await enter(".wy-set input", "garden"); await press("Save");
    expect(words(el.querySelector("[role=alert]"))).toBe("You already have “Garden”.");
    await enter(".wy-set input", "Bus"); await press("Save");
    expect((await listPresets()).map((p) => [p.name, p.minutes])).toEqual([["Bus", 10], ["Garden", 0]]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Rename “Bus”");
    await press("Delete “Bus”");
    expect((await listPresets()).map((p) => p.name)).toEqual(["Garden"]);
    expect(words(document.activeElement)).toBe("Undo");
    expect(el.textContent).toContain("“Bus” is deleted.");
    await press("Undo");
    expect((await listPresets()).map((p) => p.name)).toEqual(["Bus", "Garden"]);
  });

  it("says where own presets come from while there are none", async () => {
    await show();
    expect(el.textContent).toContain("None yet. While you read, open “Ways to read”, set the page as you like it, and choose “Save as my own”.");
  });
});

describe("the example", () => {
  it("has the same spacing and contrast as the article", () => {
    const css = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\s+/g, "");
    const reader = css("../../reader/reader.css"), mine = css("./reading.css");
    for (const para of ["tight", "loose"]) {
      const size = reader.match(new RegExp(`\\[data-para="${para}"\\]\\.rd\\.article-bodyp\\{margin-bottom:([^}]+)\\}`))![1];
      expect(mine).toContain(`.wy-example[data-para="${para}"]p{margin-bottom:${size}}`);
    }
    expect(reader).toContain('[data-contrast="soft"].rd.article-body{color:color-mix(insrgb,var(--ink)80%,var(--bg))}');
    expect(mine).toContain('[data-contrast="soft"]{color:color-mix(insrgb,var(--text)80%,var(--paper))}');
    // On which pages strong ink is black, white, or the warm colour.
    const strong = (text: string, colour: string) => [...text.matchAll(/([^{}]*\[data-contrast="strong"\][^{}]*)\{color:([^}]+)\}/g)].filter((m) => m[2] === colour).flatMap((m) => [...m[1].matchAll(/data-(?:theme|tone)="(\w+)"/g)].map((t) => t[1]));
    for (const colour of ["#000", "#fff", "#ffe3b8"]) expect(strong(mine, colour)).toEqual(strong(reader, colour));
    expect(strong(mine, "#fff")).toEqual(["gray", "black", "night", "dusk"]);
  });
});
