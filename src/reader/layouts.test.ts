// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHONE_BAR_MAX, defaultLayouts, move, placementFor, presetLayout, sidePx, sizeFor, toggle, visibleTabs, deviceWidth } from "./layouts";
import { DEFAULT_SETTINGS, mergeLayouts, mergeSettings } from "../lib/repo";

describe("layouts", () => {
  it("sizes by window width", () => {
    expect([sizeFor(375), sizeFor(639), sizeFor(640), sizeFor(1023), sizeFor(1024)]).toEqual(["phone", "phone", "middle", "middle", "wide"]);
  });

  it("follows the PLAN's presets", () => {
    expect(presetLayout("wide", "research")).toMatchObject({ side: 0.38, onOpen: "open", tabs: ["ask", "search", "notepad", "highlights"], contents: true, minimap: true });
    expect(presetLayout("middle", "notes")).toMatchObject({ below: 0.5, onOpen: "open", tabs: ["notepad", "highlights", "ask", "search"] });
    expect(presetLayout("wide", "focus")).toMatchObject({ onOpen: "closed", hideBars: true, contents: false, minimap: false });
    expect(defaultLayouts().phone.panel).toBe("sheet");
  });

  it("places the panel, moving it when the text would be under ~600px", () => {
    const wide = defaultLayouts().wide;
    expect(placementFor("wide", wide, 1366, 1024)).toBe("right");
    expect(placementFor("wide", { ...wide, panel: "left" }, 1366, 1024)).toBe("left");
    expect(placementFor("wide", { ...wide, side: 0.45 }, 1100, 900)).toBe("below");
    expect(placementFor("wide", { ...wide, side: 0.45 }, 1100, 500)).toBe("over");
    expect(placementFor("middle", defaultLayouts().middle, 834, 1194)).toBe("below");
    expect(placementFor("phone", defaultLayouts().phone, 390, 844)).toBe("sheet");
    expect(placementFor("phone", defaultLayouts().phone, 844, 390)).toBe("over"); // held sideways
    expect(sidePx({ ...wide, side: 0.2 }, 1100)).toBe(280); // never under 280px
  });

  it("moves and toggles list items, keeping at least one tab and at most so many phone buttons", () => {
    expect(move(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(move(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(toggle(["a"], "a", ["a", "b"], { min: 1 }).error).toBeTruthy();
    expect(toggle(["c"], "a", ["a", "b", "c"]).list).toEqual(["a", "c"]);
    expect(toggle(["a", "b", "c", "d"], "e", ["a", "b", "c", "d", "e"], { max: 4 }).error).toBeTruthy();
    expect(visibleTabs({ ...defaultLayouts().wide, tabs: ["ask"] }, 2)).toEqual(["ask", "chart"]);
  });

  it("repo merges saved layouts per size and drops bad values", () => {
    const merged = mergeLayouts(defaultLayouts(), { wide: { side: 9, panel: "below", tabs: ["ask", "nope", "ask"], bar: ["listen"] }, phone: { look: "studio", bar: ["listen", "ways", "ask", "notes", "aa", "search"] } });
    expect(merged.wide).toMatchObject({ side: 0.45, panel: "right", tabs: ["ask"], bar: ["listen"] });
    expect(merged.phone.look).toBe("auto");
    expect(merged.phone.bar).toHaveLength(PHONE_BAR_MAX);
    expect(merged.middle).toEqual(defaultLayouts().middle);
    expect(mergeSettings(DEFAULT_SETTINGS, {}).layouts).toEqual(defaultLayouts());
    expect(mergeSettings(DEFAULT_SETTINGS, { layouts: "junk" }).layouts).toEqual(defaultLayouts());
  });

  it("gives a saved layout nobody changed the buttons its preset has now, and leaves a hand-made one alone", () => {
    const merged = mergeLayouts(defaultLayouts(), { phone: { ...defaultLayouts().phone, bar: ["listen", "ask", "notes", "aa"] }, wide: { ...defaultLayouts().wide, preset: "custom", bar: ["ask"] } });
    expect(merged.phone.bar).toEqual(["listen", "ways", "ask", "notes", "aa"]);
    expect(merged.wide.bar).toEqual(["ask"]);
  });
});

describe("how wide this device counts", () => {
  const device = (coarse: boolean, width: number, height: number) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarse && query.includes("coarse"), media: query }));
    vi.stubGlobal("screen", { width, height });
  };
  afterEach(() => vi.unstubAllGlobals());

  it("is a phone's shorter side, so that turning it keeps the look", () => {
    device(true, 844, 390);
    expect(deviceWidth(844)).toBe(390);
  });
  it("is the window on a tablet and with a mouse", () => {
    device(true, 1180, 820);
    expect(deviceWidth(1180)).toBe(1180);
    device(false, 1280, 600);
    expect(deviceWidth(1280)).toBe(1280);
  });
});
