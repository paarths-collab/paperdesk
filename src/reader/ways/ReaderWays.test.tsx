// @vitest-environment jsdom
// The whole reading screen with the real database: what a visit leaves behind, and the settings cards of both looks.
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../ui/NotesEditor", () => ({ NotesEditor: () => null }));
import { db } from "../../lib/db";
import { DEFAULT_COMFORT, DEFAULT_MODES } from "../../lib/reading";
import { DEFAULT_SETTINGS, getSettings, setSettings } from "../../lib/repo";
import { savePreset } from "../../lib/study";
import type { Settings } from "../../lib/types";
import { APPEARANCE_KEY } from "../appearance";
import { ReaderScreen } from "../ReaderScreen";
import { installDomStubs, installHighlightAPI, settle } from "../test-env";
import { DOC } from "../test-reader";
import { FOR_NOW } from "./aids";

let box: HTMLElement, root: Root;
/** A text of its own for every test: what a visit has going on (a kept session, say) is remembered by the text. */
let texts = 0;
const words = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q);
/** A button by its label or its words, without the emoji before them. */
const named = (name: string) => [...document.querySelectorAll<HTMLElement>("button, summary")].find((b) => !b.closest("[inert]") && (b.getAttribute("aria-label") ?? words(b).replace(/^\P{L}+/u, "")).startsWith(name));
const doing = async (fn: () => unknown) => { await act(async () => { await fn(); }); await act(async () => { await settle(60); }); };
const press = (name: string) => { const b = named(name); if (!b) throw new Error(`No button “${name}”`); return doing(() => b.click()); };
const key = (k: string, at: EventTarget = document) => doing(() => at.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const html = () => document.documentElement;
/** Only what can differ from one save to the next. */
const plain = ({ updatedAt: _, ...s }: Settings) => s;

async function open(width: number, settings: Partial<Settings> = {}) {
  window.innerWidth = width;
  await setSettings({ ...DEFAULT_SETTINGS, setupAt: 1, ...settings });
  const id = `d${++texts}`;
  await db().docs.put({ ...DOC, id });
  location.hash = `#/read/${id}`;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await doing(() => root.render(<ReaderScreen docId={id} />));
  await doing(() => settle(60));
  expect($("article p")).not.toBeNull();
}
beforeEach(async () => { installDomStubs(); installHighlightAPI(); await db().presets.clear(); await db().kept.clear(); });
afterEach(async () => { await doing(() => root?.unmount()); box.remove(); location.hash = ""; });

describe("a mood in the reading screen", () => {
  it("changes only the visit, until it is kept: then exactly those settings are saved", async () => {
    await open(375, { modes: { ...DEFAULT_MODES, wpm: 180, ruler: true }, size: 22 });
    const before = plain(await getSettings());
    await key("w"); await press("Busy"); await key("w"); await press("Spotlight"); await key("Escape", document.activeElement!);
    expect(plain(await getSettings())).toEqual(before);
    await press("Busy, just for now"); await press("Keep");
    expect(plain(await getSettings())).toEqual({ ...before, preset: "busy", modes: { ...DEFAULT_MODES, wpm: 180, ruler: true, guide: "sentence", spotlight: true } });
    expect($(".wy-visit")).toBeNull();
    // What Busy switches on is still on, so it is the one marked, whatever else is on beside it.
    await key("w");
    expect(words($('.rx-tile[aria-pressed="true"] b'))).toBe("Busy");
    await key("Escape", document.activeElement!);
    // The way back.
    await press("Undo");
    expect(plain(await getSettings())).toEqual(before);
  });

  it("goes back to the usual settings without a trace", async () => {
    await open(1280);
    const before = plain(await getSettings());
    await key("w"); await press("Distracted"); await press("Back to my usual");
    expect(plain(await getSettings())).toEqual(before);
    expect($(".wy-visit")).toBeNull();
    await key("w");
    expect($('.rx-tile[aria-pressed="true"]')).toBeNull();
  });

  it("shows its spacing now, and not in the first moment of the next start", async () => {
    await savePreset({ name: "Big gaps", modes: { ...DEFAULT_MODES }, comfort: { ...DEFAULT_COMFORT, word: 0.4 } });
    await open(1280);
    const first = () => JSON.parse(localStorage.getItem(APPEARANCE_KEY)!).comfort.word;
    expect(first()).toBe(0);
    await key("w"); await press("Big gaps");
    expect(html().style.getPropertyValue("--word")).toBe("0.4em");
    expect(first()).toBe(0);
    await press("Keep");
    expect(first()).toBe(0.4);
  });

  it("keeps the spacing and the questions of an own preset too", async () => {
    await savePreset({ name: "Study evening", modes: { ...DEFAULT_MODES }, comfort: { ...DEFAULT_COMFORT, word: 0.2 }, questions: true });
    await open(1280, { recall: { ...DEFAULT_SETTINGS.recall, questions: false } });
    await key("w"); await press("Study evening");
    expect(html().style.getPropertyValue("--word")).toBe("0.2em");
    await press("Keep");
    const now = await getSettings();
    expect([now.comfort.word, now.recall.questions, now.preset]).toEqual([0.2, true, (await db().presets.toArray())[0].id]);
    // It is marked as the one in use from now on.
    await key("w");
    expect(words($('.rx-tile[aria-pressed="true"] b'))).toBe("Study evening");
  });
});

describe("what a mood began", () => {
  const focus = () => html().dataset.focus === "on";
  const running = () => $(".sn-pill") !== null;
  const player = () => $(".ln-phone") !== null;
  const back = async (mood: string) => { await key("w"); await press("Back to my usual"); await key("Escape", document.activeElement!); expect($(`[aria-label="${mood}, just for now"]`)).toBeNull(); };

  it("leaves the aids from the setup on, also from one mood to the next, and Keep after Focused switches none off", async () => {
    const mine = { ...DEFAULT_MODES, guide: "sentence" as const, spotlight: true, ruler: true };
    await open(1280, { modes: mine });
    await key("w"); await press("Busy"); await key("w"); await press("Focused"); await key("w"); await press("Keep");
    expect((await getSettings()).modes).toEqual(mine);
  });

  it("Focused clears the page on a phone, and Back to my usual brings the bars again", async () => {
    await open(375);
    await key("w"); await press("Focused");
    expect(focus()).toBe(true);
    await back("Focused");
    expect(focus()).toBe(false);
  });

  it("leaves focus mode on when the person had it on before", async () => {
    await open(375);
    await key("f"); await key("w"); await press("Focused");
    await back("Focused");
    expect(focus()).toBe(true);
  });

  it("Studying says on a phone what it does", async () => {
    await open(375);
    await key("w"); await press("Studying");
    expect($(".kit-toast")?.textContent).toBe("A question comes after each longer section.");
  });

  it("ends Busy's minutes with the mood, and with the next mood", async () => {
    await open(375);
    await key("w"); await press("Busy");
    expect(running()).toBe(true);
    await back("Busy");
    expect(running()).toBe(false);
    await key("w"); await press("Busy"); await key("w"); await press("Studying");
    expect(running()).toBe(false);
  });

  it("leaves a session the person started themselves", async () => {
    await open(375);
    await key("w"); await press("Busy");
    // Asking for more makes it theirs.
    await press("Short session:"); await press("5 more minutes");
    await back("Busy");
    expect(running()).toBe(true);
  });

  it("leaves the session of a mood that was kept to run, whatever mood comes next", async () => {
    await open(375);
    await key("w"); await press("Busy"); await press("Busy, just for now"); await press("Keep");
    await key("w"); await press("Studying");
    expect(running()).toBe(true);
    await back("Studying");
    expect(running()).toBe(true);
  });

  it("keeps an aid switched by hand during a mood for the next one, and leaves behind what only the mood brought", async () => {
    await open(375);
    const on = (name: string) => named(name)!.getAttribute("aria-checked");
    await key("w"); await press("Distracted"); await key("Escape", document.activeElement!);
    await key("w"); await press("Reading ruler"); await press("Studying");
    await key("w");
    expect([on("Reading ruler"), on("Spotlight")]).toEqual(["true", "false"]);
  });

  it("stops the voice that Tired started, not one that was reading before", async () => {
    await open(375);
    await key("w"); await press("Tired");
    expect(player()).toBe(true);
    await back("Tired");
    expect(player()).toBe(false);
    // Two presses of Listen close together count as one.
    await doing(() => settle(800));
    await key("l");
    await key("w"); await press("Tired"); await back("Tired");
    expect(player()).toBe(true);
  });

  it("leaves one button for the voice while the player is there", async () => {
    await open(375);
    expect($(".tabbar [data-listen]")).not.toBeNull();
    await key("w"); await press("Tired");
    expect($(".tabbar [data-listen]")).toBeNull();
  });

  it("closes the panel that a mood opened, not one that was open", async () => {
    await open(1280);
    const panel = () => html().dataset.panel !== "closed";
    await key("w"); await press("Revising"); await key("Escape", document.activeElement!);
    expect(panel()).toBe(true);
    await back("Revising");
    expect(panel()).toBe(false);
  });
});

describe("the reading settings", () => {
  it("offer every typeface, spacing and contrast in Studio", async () => {
    await open(1280);
    expect($(".wy-fonts")).toBeNull();
    await key("t");
    const card = $('[role=dialog][aria-label="Reading settings"]')!;
    expect(document.activeElement).toBe(card);
    expect([...card.querySelectorAll(".wy-names button")].map(words)).toEqual(["Spectral", "Literata", "Fraunces", "Inter", "Atkinson Hyperlegible", "Lexend", "OpenDyslexic"]);
    await press("Lexend");
    expect([(await getSettings()).font.studio, html().dataset.font]).toEqual(["lexend", "lexend"]);
    await press("Strong"); await press("Spacing and contrast");
    expect((await getSettings()).comfort.contrast).toBe("strong");
    // Esc closes it and nothing else.
    await key("Escape", card);
    expect(card.classList.contains("is-open")).toBe(false);
  });

  it("lay the page out once for a change, however often the saved settings come back", async () => {
    await open(1280);
    const writes = vi.spyOn(Storage.prototype, "setItem"), copies = () => writes.mock.calls.filter(([k]) => k === "reader:appearance").length;
    await key("t"); await press("Lexend");
    expect(copies()).toBe(1);
    await press("Strong");
    expect(copies()).toBe(2);
    writes.mockRestore();
  });

  it("open a list of typefaces and a page for spacing in Pocket, one step at a time", async () => {
    await open(375, { font: { pocket: "spectral", studio: "spectral" } });
    await key("t"); await press("Typeface: Spectral");
    expect(words(document.activeElement)).toBe("Typeface");
    await press("OpenDyslexic");
    // For both looks, so that the letters are still there when the phone is turned.
    expect((await getSettings()).font).toEqual({ pocket: "dyslexic", studio: "dyslexic" });
    await key("Escape", document.activeElement!);
    expect(words(document.activeElement)).toBe("OpenDyslexic");
    await press("Spacing and contrast: usual"); await press("Loose");
    expect((await getSettings()).comfort.para).toBe("loose");
    expect(html().dataset.para).toBe("loose");
    await press("Back to usual spacing");
    expect((await getSettings()).comfort).toEqual(DEFAULT_COMFORT);
    await key("Escape", document.activeElement!);
    expect($(".sheet.is-open")).not.toBeNull();
    await key("Escape", document.activeElement!);
    expect($(".sheet.is-open")).toBeNull();
  });

  it("save new spacing for good under a mood, and say so when it goes away with a preset that brought its own", async () => {
    await savePreset({ name: "Big gaps", modes: { ...DEFAULT_MODES, guide: "sentence" }, comfort: { ...DEFAULT_COMFORT, word: 0.2 } });
    await open(375);
    const said = () => words($(".sheet.is-open .wy-spacing > .hint")), saved = async () => (await getSettings()).comfort;
    const away = async () => { await key("Escape", document.activeElement!); await key("Escape", document.activeElement!); };
    await key("w"); await press("Busy");
    await key("t"); await press("Spacing and contrast: usual");
    expect(said()).toBe("");
    await press("Loose"); await away();
    expect(await saved()).toEqual({ ...DEFAULT_COMFORT, para: "loose" });

    await key("w"); await press("Big gaps");
    await key("t"); await press("Spacing and contrast: changed");
    expect(said()).toBe(FOR_NOW);
    await press("Tight"); await away();
    expect([html().dataset.para, await saved()]).toEqual(["tight", { ...DEFAULT_COMFORT, para: "loose" }]);
    await press("Big gaps, just for now"); await press("Back to my usual");
    expect([html().dataset.para, html().style.getPropertyValue("--word")]).toEqual(["loose", ""]);
  });

  it("make way for Ways to read, which leads back to them", async () => {
    await open(1280);
    await key("t"); await key("w");
    expect($(".sheet.is-open")).toBeNull();
    await press("Text, spacing and colours");
    expect($(".rx-sheet")).toBeNull();
    expect($(".sheet.is-open")).not.toBeNull();
  });
});
