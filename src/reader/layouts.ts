// Custom layouts (PLAN section 5): a few safe settings per screen size, presets, and where the side
// panel goes. Pure functions, so they can be tested without a page. The saved copy lives in
// Settings.layouts (repo.ts merges and validates it); whether the panel is open right now is kept on
// each device (localStorage), never synced.
import type { Layouts, PanelTabId, ScreenLayout, ScreenSize, Settings } from "../lib/types";

export type { Layouts, PanelTabId, ScreenLayout, ScreenSize };

export const SIZES: ScreenSize[] = ["phone", "middle", "wide"];
export const SIZE_LABEL: Record<ScreenSize, string> = { phone: "Phone (under 640px)", middle: "Middle (640–1023px, e.g. iPad upright)", wide: "Wide (1024px and up)" };
export const SIZE_SHORT: Record<ScreenSize, string> = { phone: "phone", middle: "middle", wide: "wide" };

/**
 * The width that decides the look and the screen size. A phone on its side is still a phone: with a finger on a
 * small screen, its shorter side counts, so turning it changes the shape of the page and nothing else. (The
 * screen's side, not the window's: an on-screen keyboard makes the window short.)
 */
export function deviceWidth(width = window.innerWidth): number {
  const short = Math.min(window.screen?.width || width, window.screen?.height || width);
  return short < 640 && window.matchMedia?.("(pointer: coarse)").matches ? Math.min(width, short) : width;
}
export const sizeFor = (width: number): ScreenSize => (width < 640 ? "phone" : width < 1024 ? "middle" : "wide");

export const TAB_IDS: PanelTabId[] = ["notepad", "highlights", "ask", "search"];
export const TAB_LABEL: Record<PanelTabId | "chart", string> = { notepad: "Notepad", highlights: "Highlights", ask: "Ask AI", search: "Search", chart: "Charts" };

/** Bar buttons that can be shown, per size. Aa, the panel button and the ⋯ menu always stay. */
export const BAR_CHOICES: Record<ScreenSize, string[]> = {
  phone: ["listen", "ways", "ask", "notes", "aa", "search"],
  middle: ["listen", "progress", "ask", "search"],
  wide: ["listen", "progress", "ask", "search"],
};
export const BAR_LABEL: Record<string, string> = { listen: "Listen", ways: "Ways to read", ask: "Ask AI", notes: "Notes", aa: "Reading settings (Aa)", search: "Search", progress: "Progress" };
export const PHONE_BAR_MAX = 5;

export const PANEL_CHOICES: Record<ScreenSize, ScreenLayout["panel"][]> = { phone: ["sheet"], middle: ["below", "over"], wide: ["right", "left", "over"] };
export const PANEL_LABEL: Record<ScreenLayout["panel"], string> = { sheet: "Sheet", below: "Below", over: "Overlay", right: "Right", left: "Left" };

export type PresetId = Exclude<ScreenLayout["preset"], "custom">;
export const PRESETS: Record<ScreenSize, PresetId[]> = { phone: ["default", "focus"], middle: ["default", "focus", "research", "notes"], wide: ["default", "focus", "research", "notes"] };
export const PRESET_LABEL: Record<ScreenLayout["preset"], string> = { default: "Default", focus: "Focus", research: "Research", notes: "Notes", custom: "Custom" };

const TABS = (...t: PanelTabId[]) => t;
const BASE: Record<ScreenSize, ScreenLayout> = {
  phone: { preset: "default", look: "auto", panel: "sheet", side: 0.3, below: 0.4, sheet: "half", onOpen: "closed", textWidth: "", tabs: TABS("notepad", "highlights", "ask", "search"), bar: ["listen", "ways", "ask", "notes", "aa"], hideBars: true, contents: false, minimap: false },
  middle: { preset: "default", look: "auto", panel: "below", side: 0.3, below: 0.4, sheet: "half", onOpen: "closed", textWidth: "", tabs: TABS("notepad", "highlights", "ask", "search"), bar: ["listen", "progress"], hideBars: false, contents: false, minimap: false },
  wide: { preset: "default", look: "auto", panel: "right", side: 0.3, below: 0.4, sheet: "half", onOpen: "last", textWidth: "", tabs: TABS("notepad", "highlights", "ask", "search"), bar: ["listen", "progress"], hideBars: false, contents: false, minimap: true },
};

/** A preset for one size (the PLAN's table). */
export function presetLayout(size: ScreenSize, preset: PresetId): ScreenLayout {
  const b: ScreenLayout = { ...BASE[size], tabs: [...BASE[size].tabs], bar: [...BASE[size].bar], preset };
  if (preset === "focus") return { ...b, onOpen: "closed", hideBars: true, contents: false, minimap: false, bar: size === "phone" ? ["notes", "aa"] : [] };
  if (size === "phone") return b;
  if (preset === "research") return { ...b, onOpen: "open", side: 0.38, below: 0.4, tabs: TABS("ask", "search", "notepad", "highlights"), contents: size === "wide", minimap: size === "wide" };
  if (preset === "notes") return { ...b, onOpen: "open", side: 0.45, below: 0.5, tabs: TABS("notepad", "highlights", "ask", "search") };
  return b;
}
export const defaultLayout = (size: ScreenSize) => presetLayout(size, "default");
export const defaultLayouts = (): Layouts => ({ phone: defaultLayout("phone"), middle: defaultLayout("middle"), wide: defaultLayout("wide") });

/** The saved layouts, or the defaults (repo.getSettings always fills them; tests may not). */
export const layoutsOf = (s: Partial<Settings> | null | undefined): Layouts => (s && s.layouts ? s.layouts : defaultLayouts());

/** A change made by hand: the preset becomes "custom" unless the change is the preset itself. */
export function editLayout(layout: ScreenLayout, patch: Partial<ScreenLayout>): ScreenLayout {
  return { ...layout, ...patch, preset: patch.preset ?? "custom" };
}

/** A look or width chosen outside the reader (Settings, setup) holds from then on: a screen size's own gives way. */
export function withoutOwn(layouts: Layouts, key: "look" | "textWidth"): Layouts {
  const none = key === "look" ? "auto" : "";
  return Object.fromEntries(SIZES.map((size) => [size, { ...layouts[size], [key]: none }])) as unknown as Layouts;
}

/** Move one item up (-1) or down (+1) in a list. */
export function move<T>(list: T[], item: T, by: -1 | 1): T[] {
  const i = list.indexOf(item), j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
/** Show or hide one item; the shown ones keep their order, a newly shown one goes where it was in `all`. At least `min` stay. */
export function toggle<T>(shown: T[], item: T, all: T[], opts: { min?: number; max?: number } = {}): { list: T[]; error?: string } {
  if (shown.includes(item)) {
    if (shown.length <= (opts.min ?? 0)) return { list: shown, error: "Keep at least one." };
    return { list: shown.filter((x) => x !== item) };
  }
  if (opts.max && shown.length >= opts.max) return { list: shown, error: `Up to ${opts.max} buttons fit. Hide one first.` };
  const rank = (x: T) => all.indexOf(x);
  const next = [...shown];
  let at = next.findIndex((x) => rank(x) > rank(item));
  if (at < 0) at = next.length;
  next.splice(at, 0, item);
  return { list: next };
}

// ── Where the panel goes ──
export type Placement = "sheet" | "below" | "over" | "right" | "left";
/** The text needs about 600px (about 60 characters a line) next to the panel; the panel is at least 280px. */
export const TEXT_MIN = 600;
export const SIDE_MIN = 280;
export const SIDE_MAX = 0.45;
export const BELOW_MIN = 220;
export const BELOW_MAX = 0.7;
/** Studio's left rail. */
export const RAIL = 60;

export const sidePx = (layout: ScreenLayout, width: number) => Math.round(Math.max(SIDE_MIN, Math.min(width * SIDE_MAX, width * layout.side)));
export const belowPx = (layout: ScreenLayout, height: number) => Math.round(Math.max(BELOW_MIN, Math.min(height * BELOW_MAX, height * layout.below)));

/**
 * Where the panel goes for this window: what the layout asks for, unless the text would get narrower
 * than about 600px (then below on tall windows, else over the text). Phones held sideways (height
 * 500px or less) get a drawer from the side instead of a sheet.
 */
export function placementFor(size: ScreenSize, layout: ScreenLayout, width: number, height: number): Placement {
  if (size === "phone") return height <= 500 && width > height ? "over" : "sheet";
  const want = layout.panel;
  if (want === "below") return height < 520 ? "over" : "below";
  if (want === "right" || want === "left") {
    if (width - RAIL - sidePx(layout, width) >= TEXT_MIN) return want;
    return height >= 640 ? "below" : "over";
  }
  return want === "sheet" ? "over" : want;
}

// ── Open or closed, kept on this device ──
const openKey = (size: ScreenSize) => `reader:panel-open:${size}`;
export function readOpen(size: ScreenSize): boolean | null {
  try {
    const v = localStorage.getItem(openKey(size));
    return v === "1" ? true : v === "0" ? false : null;
  } catch { return null; }
}
export function saveOpen(size: ScreenSize, open: boolean) {
  try { localStorage.setItem(openKey(size), open ? "1" : "0"); } catch { /* private mode: not kept */ }
}
/** Start with the article alone unless a layout or the last visit requested the panel. */
export function startOpen(size: ScreenSize, layout: ScreenLayout): boolean {
  if (layout.onOpen === "open") return true;
  if (layout.onOpen === "closed") return false;
  return readOpen(size) ?? false;
}

/** The tabs to show: the layout's, plus Charts once something is charted. */
export function visibleTabs(layout: ScreenLayout, charts: number): (PanelTabId | "chart")[] {
  const tabs: (PanelTabId | "chart")[] = layout.tabs.length ? [...layout.tabs] : ["notepad"];
  if (charts) tabs.push("chart");
  return tabs;
}
