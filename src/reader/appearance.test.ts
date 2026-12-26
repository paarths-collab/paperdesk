// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_READING } from "../lib/reading";
import type { Settings } from "../lib/types";

const DEFAULT_TONES: Settings["tones"] = {
  pocket: { light: "white", dark: "black", eyesafe: "amber" }, studio: { light: "white", dark: "night", eyesafe: "amber" }, app: { light: "white", dark: "night", eyesafe: "amber" },
};
import { APPEARANCE_KEY, VIEW_TONES, applyAppearance, bothFonts, bothTones, mirrorAppearance, pickLook, themeFor, type View, type ResolvedMode } from "./appearance";
import { stubMatchMedia } from "./test-env";

const base: Settings = {
  mode: "light",
  size: 19,
  leading: "normal",
  width: "normal",
  justify: false,
  look: "auto",
  tones: {
    pocket: { light: "white", dark: "black", eyesafe: "amber" },
    studio: { light: "paper", dark: "night", eyesafe: "ember" },
    app: { light: "paper", dark: "night", eyesafe: "amber" },
  },
  font: { pocket: "sourceserif", studio: "literata" },
  dim: 0,
  colors: ["yellow", "mint", "blue", "pink", "purple"],
  ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false },
  updatedAt: 0,
  ...DEFAULT_READING,
};
const ds = () => document.documentElement.dataset;

beforeEach(() => {
  stubMatchMedia(() => false);
  const h = document.documentElement;
  for (const k of Object.keys(h.dataset)) delete h.dataset[k];
  h.removeAttribute("style");
  document.head.innerHTML = '<meta name="theme-color" content="#000">';
});

describe("applyAppearance", () => {
  it("puts the reader's settings on <html>", () => {
    applyAppearance({ ...base, tones: { ...base.tones, pocket: { ...base.tones.pocket, light: "cream" } }, size: 21, leading: "loose", width: "wide", justify: true, dim: 0.2 }, "pocket");
    expect(ds()).toMatchObject({ view: "reader", look: "pocket", mode: "light", modePref: "light", theme: "cream", font: "sourceserif", leading: "loose", width: "wide", justify: "on" });
    expect(document.documentElement.style.getPropertyValue("--fs")).toBe("21px");
    expect(document.documentElement.style.getPropertyValue("--dim")).toBe("0.2");
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content).toBe("#faf4e4");
  });

  const views: View[] = ["pocket", "studio", "app"];
  const modes: ResolvedMode[] = ["light", "dark", "eyesafe"];
  for (const view of views)
    for (const mode of modes)
      it(`uses each page colour offered for ${view} in ${mode}`, () => {
        for (const [tone] of VIEW_TONES[view][mode]) {
          const s: Settings = { ...base, mode, tones: { ...base.tones, [view]: { ...base.tones[view], [mode]: tone } } };
          applyAppearance(s, view);
          expect(ds().mode).toBe(mode);
          expect(ds().theme).toBe(tone);
          expect(ds().view).toBe(view === "app" ? "app" : "reader");
          if (view === "app") expect(ds().look).toBeUndefined();
          else expect(ds().look).toBe(view);
        }
      });

  it("falls back to the view's own page colour when the saved one belongs to another view", () => {
    const s: Settings = { ...base, tones: { ...base.tones, pocket: { ...base.tones.pocket, light: "paper" } } };
    applyAppearance(s, "pocket");
    expect(ds().theme).toBe("white");
    expect(themeFor(s, "studio", "light")).toBe("paper");
  });

  it("keeps per-view page colours apart (Pocket black, Studio dusk)", () => {
    const s: Settings = { ...base, mode: "dark", tones: { ...base.tones, studio: { ...base.tones.studio, dark: "dusk" } } };
    applyAppearance(s, "pocket");
    expect(ds().theme).toBe("black");
    applyAppearance(s, "studio");
    expect(ds().theme).toBe("dusk");
  });

  it("auto follows the device", () => {
    stubMatchMedia((q) => q.includes("dark"));
    applyAppearance({ ...base, mode: "auto" }, "studio");
    expect(ds()).toMatchObject({ mode: "dark", modePref: "auto", theme: "night" });
    stubMatchMedia(() => false);
    applyAppearance({ ...base, mode: "auto" }, "studio");
    expect(ds()).toMatchObject({ mode: "light", theme: "paper" });
  });

  it("uses each view's fonts, and none for the app", () => {
    applyAppearance({ ...base, font: { pocket: "literata", studio: "fraunces" } }, "studio");
    expect(ds().font).toBe("fraunces");
    applyAppearance({ ...base, font: { pocket: "fraunces", studio: "fraunces" } }, "pocket");
    expect(ds().font).toBe("spectral"); // Fraunces isn't a Pocket font
    applyAppearance(base, "app");
    expect(ds().font).toBeUndefined();
  });

  it("keeps the size in range and the switches tidy", () => {
    applyAppearance({ ...base, size: 60, justify: false, leading: "weird" as Settings["leading"] }, "pocket");
    expect(document.documentElement.style.getPropertyValue("--fs")).toBe("36px");
    expect(ds()).toMatchObject({ justify: "off", leading: "normal" });
  });
});

describe("reading comfort", () => {
  const style = () => document.documentElement.style;
  it("gives letters, words and paragraphs more room, and takes it away again", () => {
    applyAppearance({ ...base, comfort: { letter: 0.03, word: 0.12, para: "loose", contrast: "soft" } }, "studio");
    expect(ds()).toMatchObject({ para: "loose", contrast: "soft" });
    expect([style().getPropertyValue("--letter"), style().getPropertyValue("--word")]).toEqual(["0.03em", "0.12em"]);
    applyAppearance(base, "studio");
    expect(ds()).toMatchObject({ para: "normal", contrast: "normal" });
    expect(style().getPropertyValue("--letter")).toBe("");
  });

  it("offers the typefaces with clearer letters in both looks", () => {
    for (const view of ["pocket", "studio"] as const) {
      applyAppearance({ ...base, font: { ...base.font, [view]: "atkinson" } }, view);
      expect(ds().font).toBe("atkinson");
    }
  });

  it("is there from the first paint (boot.js does the same as applyAppearance)", () => {
    const s: Settings = { ...base, look: "studio", font: { ...base.font, studio: "lexend" }, comfort: { letter: 0.05, word: 0.2, para: "tight", contrast: "strong" } };
    applyAppearance(s, "studio");
    const h = document.documentElement, want = { data: { ...ds() }, style: h.getAttribute("style") };
    mirrorAppearance(s);
    for (const k of Object.keys(h.dataset)) delete h.dataset[k];
    h.removeAttribute("style");
    location.hash = "#/read/x";
    // eslint-disable-next-line no-new-func
    new Function(readFileSync("public/boot.js", "utf8"))();
    location.hash = "";
    delete want.data.modePref; // only the app needs it
    expect({ ...ds() }).toEqual(want.data);
    const pairs = (css: string | null) => (css ?? "").split(";").map((x) => x.replace(/\s/g, "")).filter(Boolean).sort();
    expect(pairs(h.getAttribute("style"))).toEqual(pairs(want.style));
  });
});

describe("mirrorAppearance", () => {
  it("writes what the first-paint script reads", () => {
    mirrorAppearance({ ...base, mode: "eyesafe", look: "studio" });
    const m = JSON.parse(localStorage.getItem(APPEARANCE_KEY)!);
    // The app's page is written as it will be shown: a saved one that is no longer offered becomes the default.
    const tones = { ...base.tones, app: { ...base.tones.app, light: "white" } };
    expect(m).toMatchObject({ v: 1, mode: "eyesafe", look: "studio", size: 19, leading: "normal", width: "normal", justify: false, tones, font: base.font, dim: 0 });
    expect(m.colors).toBeUndefined();
  });
});

describe("a typeface or page colour chosen while reading", () => {
  it("goes for both looks where both have it, and else for the one that has it", () => {
    const font = { pocket: "spectral", studio: "fraunces" };
    expect(bothFonts(font, "dyslexic")).toEqual({ pocket: "dyslexic", studio: "dyslexic" });
    expect(bothFonts(font, "sourceserif")).toEqual({ pocket: "sourceserif", studio: "fraunces" });
    const tones = DEFAULT_TONES;
    expect([bothTones(tones, "light", "cream").pocket.light, bothTones(tones, "light", "cream").studio.light]).toEqual(["cream", "cream"]);
    expect([bothTones(tones, "light", "paper").pocket.light, bothTones(tones, "light", "paper").studio.light]).toEqual([tones.pocket.light, "paper"]);
  });
});

describe("pickLook", () => {
  it("goes by width on auto: under 640px Pocket, else Studio", () => {
    expect(pickLook("auto", 375)).toBe("pocket");
    expect(pickLook("auto", 639)).toBe("pocket");
    expect(pickLook("auto", 640)).toBe("studio");
    expect(pickLook("auto", 1280)).toBe("studio");
    expect(pickLook(undefined, 500)).toBe("pocket");
  });
  it("a chosen look wins at any width", () => {
    expect(pickLook("pocket", 1600)).toBe("pocket");
    expect(pickLook("studio", 320)).toBe("studio");
  });
});
