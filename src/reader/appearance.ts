// Appearance: puts the person's settings on <html> as data attributes and CSS variables, for the
// reader views (Pocket, Studio) and the rest of the app. Ported from makeSettings()/apply() and
// boot.js in the prototypes. Each view has page colours of its own for each mode.
import { deviceWidth } from "./layouts";
import { DEFAULT_COMFORT, mergeComfort } from "../lib/reading";
import type { Settings } from "../lib/types";
import { readyTypefaces } from "./typefaces";

export type View = "pocket" | "studio" | "app";
export type ResolvedMode = "light" | "dark" | "eyesafe";
/** [id, background, ink, label] */
export type Tone = [string, string, string, string];

/** The page colours, as in palette.css: [background, ink, label]. */
const PAGES: Record<string, [string, string, string]> = {
  white: ["#ffffff", "#1a1b19", "White"],
  paper: ["#f7f7f5", "#1a1b19", "Paper"],
  cream: ["#faf4e4", "#2a2417", "Cream"],
  gray: ["#3b3e47", "#f1f3f7", "Slate"],
  black: ["#0e0f0e", "#e6e7e2", "Black"],
  night: ["#131514", "#ebebe6", "Night"],
  dusk: ["#1b1d2b", "#e8e8f3", "Dusk"],
  amber: ["#f4e8d0", "#33280f", "Linen"],
  ember: ["#1a120a", "#e9c997", "Ember"],
};
const pages = (...ids: string[]): Tone[] => ids.map((id) => [id, ...PAGES[id]]);

/** The page colours offered per view and mode; the first is the default. */
export const VIEW_TONES: Record<View, Record<ResolvedMode, Tone[]>> = {
  pocket: { light: pages("white", "cream"), dark: pages("black", "gray"), eyesafe: pages("amber", "ember") },
  studio: { light: pages("white", "paper", "cream"), dark: pages("night", "dusk"), eyesafe: pages("amber", "ember") },
  app: { light: pages("white", "cream"), dark: pages("night", "dusk"), eyesafe: pages("amber", "ember") },
};

/** Typefaces whose letters are easy to tell apart, in both views. */
export const EASY_FONTS: [string, string][] = [["atkinson", "Atkinson Hyperlegible"], ["lexend", "Lexend"], ["dyslexic", "OpenDyslexic"]];
/** [id, label] — the first is the view's default. */
export const VIEW_FONTS: Record<"pocket" | "studio", [string, string][]> = {
  pocket: [["spectral", "Spectral"], ["sourceserif", "Source Serif"], ["literata", "Literata"], ["sans", "Inter"], ...EASY_FONTS],
  studio: [["spectral", "Spectral"], ["literata", "Literata"], ["fraunces", "Fraunces"], ["sans", "Inter"], ...EASY_FONTS],
};

export const MODE_HINTS: Record<View, Record<Settings["mode"], string>> = {
  pocket: {
    light: "Bright page for daytime reading.",
    dark: "Dark page for low light.",
    eyesafe: "Warm, low-glare colours with less blue light. For late reading, dim the screen too.",
    auto: "Follows your device: light by day, dark when it switches.",
  },
  studio: {
    light: "Bright, quiet page for daytime reading.",
    dark: "Dark page, easy in low light.",
    eyesafe: "Warm, low-glare colours with less blue light. Linen for day; Ember, with the screen dimmed, for late reading.",
    auto: "Follows your device: light by day, dark when it switches.",
  },
  app: {
    light: "Light pages.",
    dark: "Dark pages for low light.",
    eyesafe: "Warm, low-glare colours with less blue light.",
    auto: "Follows your device: light by day, dark when it switches.",
  },
};

export const SIZE_MIN = 15;
export const SIZE_MAX = 36;

const systemDark = () => {
  try { return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches; } catch { return false; }
};

/** The mode actually shown: "auto" follows the device. */
export function resolveMode(mode: Settings["mode"] | undefined): ResolvedMode {
  if (mode === "light" || mode === "dark" || mode === "eyesafe") return mode;
  return systemDark() ? "dark" : "light";
}

/** The page colour for a view in a mode: the saved one when it belongs to that view, else its first. */
export function themeFor(settings: Partial<Settings>, view: View, mode: ResolvedMode = resolveMode(settings.mode)): string {
  const list = VIEW_TONES[view][mode];
  const saved = settings.tones?.[view]?.[mode];
  return list.some((t) => t[0] === saved) ? (saved as string) : list[0][0];
}

export function fontFor(settings: Partial<Settings>, view: "pocket" | "studio"): string {
  const list = VIEW_FONTS[view];
  const saved = settings.font?.[view];
  return list.some((f) => f[0] === saved) ? (saved as string) : list[0][0];
}

export function clampSize(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(SIZE_MIN, Math.min(SIZE_MAX, v)) : 19;
}

const LOOKS = ["pocket", "studio"] as const;
/** A typeface chosen goes for both looks, where both have it: turning a phone changes the look, not the letters. */
export function bothFonts(font: Settings["font"], id: string): Settings["font"] {
  const next = { ...font };
  for (const view of LOOKS) if (VIEW_FONTS[view].some((f) => f[0] === id)) next[view] = id;
  return next;
}
/** The same for a page colour. */
export function bothTones(tones: Settings["tones"], mode: ResolvedMode, id: string): Settings["tones"] {
  const next = { ...tones };
  for (const view of LOOKS) if (VIEW_TONES[view][mode].some((t) => t[0] === id)) next[view] = { ...tones[view], [mode]: id };
  return next;
}

let last: [Settings, View] | null = null;
let watching = false;

/**
 * Sets on <html>: data-view ("reader" | "app"), data-look ("pocket" | "studio", removed for the app),
 * data-mode (auto resolved), data-mode-pref, data-theme, data-font (reader only), data-leading,
 * data-width, data-justify, data-para, data-contrast, and the --fs / --dim / --letter / --word variables.
 * Also the theme-color meta.
 */
export function applyAppearance(settings: Settings, view: View): void {
  if (typeof document === "undefined") return;
  last = [settings, view];
  const html = document.documentElement;
  const mode = resolveMode(settings.mode);
  const theme = themeFor(settings, view, mode);
  // data-view is "reader" or "app" (the shell's styles key on it); data-look says which reading look.
  html.dataset.view = view === "app" ? "app" : "reader";
  if (view === "app") delete html.dataset.look;
  else html.dataset.look = view;
  html.dataset.mode = mode;
  html.dataset.modePref = settings.mode || "auto";
  html.dataset.theme = theme;
  const look = view === "app" ? pickLook(settings.look, deviceWidth()) : view, font = fontFor(settings, look);
  if (view === "app") delete html.dataset.font;
  else html.dataset.font = font;
  readyTypefaces(look, font, view === "app");
  html.dataset.leading = ["tight", "normal", "loose"].includes(settings.leading) ? settings.leading : "normal";
  html.dataset.width = ["narrow", "normal", "wide"].includes(settings.width) ? settings.width : "normal";
  html.dataset.justify = settings.justify ? "on" : "off";
  html.style.setProperty("--fs", clampSize(settings.size) + "px");
  html.style.setProperty("--dim", String(Math.max(0, Math.min(0.6, Number(settings.dim) || 0))));
  const { letter, word, para, contrast } = mergeComfort(DEFAULT_COMFORT, settings.comfort);
  html.dataset.para = para;
  html.dataset.contrast = contrast;
  // Without extra space they are left out, so the typeface's own joined letters (fi, fl) stay.
  for (const [name, em] of [["--letter", letter], ["--word", word]] as const) em ? html.style.setProperty(name, em + "em") : html.style.removeProperty(name);
  // The browser's own bars (iOS status bar, Android toolbar) take the page colour.
  const bg = VIEW_TONES[view][mode].find((t) => t[0] === theme)?.[1];
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && bg) meta.content = bg;
  // Auto follows the device as it switches between light and dark.
  if (!watching && typeof matchMedia === "function") {
    try {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        // Only while the same view is still on screen (the shell may have moved on since).
        const h = document.documentElement, v = last && last[1];
        const still = v === "app" ? h.dataset.view === "app" : h.dataset.view === "reader" && h.dataset.look === v;
        if (last && still && last[0].mode === "auto") applyAppearance(last[0], last[1]);
      });
      watching = true;
    } catch { /* old browsers: auto is read on each apply */ }
  }
}

export const APPEARANCE_KEY = "reader:appearance";

/** What index.html's first-paint script reads from localStorage["reader:appearance"]. */
export interface MirroredAppearance {
  v: 1;
  mode: Settings["mode"];
  size: number;
  leading: Settings["leading"];
  width: Settings["width"];
  justify: boolean;
  look: Settings["look"];
  tones: Settings["tones"];
  font: Settings["font"];
  dim: number;
  comfort: Settings["comfort"];
}

/** Writes localStorage "reader:appearance" so the next page load paints in the right colours. */
export function mirrorAppearance(settings: Settings): void {
  const m: MirroredAppearance = {
    v: 1,
    mode: settings.mode,
    size: clampSize(settings.size),
    leading: settings.leading,
    width: settings.width,
    justify: !!settings.justify,
    look: settings.look,
    // The app's own page, checked: a page it no longer offers would flash before the real one.
    tones: { ...settings.tones, app: { light: themeFor(settings, "app", "light"), dark: themeFor(settings, "app", "dark"), eyesafe: themeFor(settings, "app", "eyesafe") } },
    font: settings.font,
    dim: Number(settings.dim) || 0,
    comfort: mergeComfort(DEFAULT_COMFORT, settings.comfort),
  };
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(m)); } catch { /* private mode or full: first paint uses defaults */ }
}

export const POCKET_BELOW = 640;

/** Which reading look to show: the chosen one, or by width (< 640px Pocket, else Studio). */
export function pickLook(look: Settings["look"] | undefined, width: number): "pocket" | "studio" {
  if (look === "pocket" || look === "studio") return look;
  return width < POCKET_BELOW ? "pocket" : "studio";
}
