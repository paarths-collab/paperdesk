// Colours that code has to know about: the highlighters and the genre covers. (Page, text and button
// colours are CSS variables in src/palette.css.) Hues are kept in OKLCH, where equal steps look equal,
// so ten highlighters can share one brightness on any page and still be told apart.

/** OKLCH (lightness 0–1, chroma, hue in degrees) to #rrggbb. Chroma is lowered until the colour fits sRGB. */
export function oklch(L: number, C: number, h: number): string {
  const at = (c: number) => {
    const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  };
  let c = C;
  while (c > 0 && at(c).some((v) => v < -0.0005 || v > 1.0005)) c -= 0.002;
  const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  return "#" + at(Math.max(c, 0)).map((v) => Math.round(255 * gamma(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, "0")).join("");
}

// ── Highlighters ──────────────────────────────────────────────────────
interface Hue {
  id: string;
  name: string;
  /** Hue on light pages, and on dark ones where it differs (a dark yellow turns olive unless it leans to gold). */
  h: number;
  dark?: number;
  /** How strong the colour is next to the others (1 = same). */
  c: number;
  /** Hue and strength on eye safe pages, for the colours that are mostly blue light elsewhere. */
  warm?: [h: number, c: number];
  /** Lightness nudge: yellow reads best a little brighter than the rest, slate a little darker. */
  l?: number;
}
const HUES: Hue[] = [
  { id: "yellow", name: "Yellow", h: 98, dark: 88, c: 1.5, l: 0.035 },
  { id: "orange", name: "Orange", h: 66, dark: 62, c: 1.15 },
  { id: "coral", name: "Coral", h: 28, dark: 24, c: 1.1, l: -0.015 },
  { id: "pink", name: "Pink", h: 343, c: 1.05, warm: [352, 1.05] },
  { id: "purple", name: "Lavender", h: 302, c: 1.05, l: -0.01, warm: [318, 0.62] },
  { id: "blue", name: "Blue", h: 256, c: 1.05, warm: [242, 0.56] },
  { id: "cyan", name: "Sky", h: 212, c: 0.95, l: 0.01, warm: [184, 0.78] },
  { id: "mint", name: "Mint", h: 163, c: 1.1, warm: [150, 1.05] },
  { id: "lime", name: "Lime", h: 126, dark: 128, c: 1.35, l: 0.02 },
  { id: "slate", name: "Slate", h: 258, c: 0.2, l: -0.045, warm: [70, 0.2] },
];

export const HL_COLORS: { id: string; name: string }[] = HUES.map(({ id, name }) => ({ id, name }));
/** The six that start with a meaning (meanings.ts), in the order of the highlight menu. */
export const DEFAULT_COLORS = ["yellow", "blue", "coral", "mint", "purple", "orange"];
export const MAX_COLORS = 6;
export const HL_ALIAS: Record<string, string> = { green: "mint" };
export const canonColor = (id: string) => HL_ALIAS[id] || id;

/** Per page colour: is it a dark page, the lightness and chroma of the marker, and the same for its swatch. */
interface Page { dark: boolean; warm?: boolean; fill: [number, number]; dot: [number, number] }
export const HL_PAGES: Record<string, Page> = {
  white: { dark: false, fill: [0.895, 0.085], dot: [0.78, 0.14] },
  paper: { dark: false, fill: [0.885, 0.088], dot: [0.78, 0.14] },
  cream: { dark: false, fill: [0.865, 0.088], dot: [0.76, 0.135] },
  amber: { dark: false, warm: true, fill: [0.83, 0.086], dot: [0.72, 0.125] },
  gray: { dark: true, fill: [0.5, 0.085], dot: [0.8, 0.12] },
  dusk: { dark: true, fill: [0.43, 0.085], dot: [0.76, 0.125] },
  night: { dark: true, fill: [0.41, 0.082], dot: [0.76, 0.13] },
  black: { dark: true, fill: [0.41, 0.082], dot: [0.76, 0.13] },
  ember: { dark: true, warm: true, fill: [0.4, 0.078], dot: [0.72, 0.115] },
};

/** One highlighter on one page colour: `fill` goes behind the words, `dot` is its swatch. */
export function hlTone(theme: string, id: string): { fill: string; dot: string } {
  const page = HL_PAGES[theme] || HL_PAGES.paper;
  const hue = HUES.find((x) => x.id === canonColor(id)) || HUES[0];
  const [h, c] = (page.warm && hue.warm) || [page.dark ? hue.dark ?? hue.h : hue.h, hue.c];
  const paint = ([L, C]: [number, number]) => oklch(L + (hue.l || 0), C * c, h);
  return { fill: paint(page.fill), dot: paint(page.dot) };
}

/** CSS variables for code-free use: --hl-<id> (behind words) and --sw-<id> (swatch) on the current page, and
 *  --tone-mark-<page>, each page's yellow, for the page colour previews. main.tsx puts this in the document. */
export function highlightVarsCss(): string {
  const vars = (theme: string) => HUES.flatMap(({ id }) => { const t = hlTone(theme, id); return [`--hl-${id}:${t.fill}`, `--sw-${id}:${t.dot}`]; })
    .concat(Object.entries(HL_ALIAS).flatMap(([a, id]) => [`--hl-${a}:var(--hl-${id})`, `--sw-${a}:var(--sw-${id})`])).join(";");
  const marks = Object.keys(HL_PAGES).map((t) => `--tone-mark-${t}:${hlTone(t, "yellow").fill}`).join(";");
  return `:root{${marks};${vars("paper")}}\n` + Object.keys(HL_PAGES).map((t) => `:root[data-theme="${t}"]{${vars(t)}}`).join("\n");
}

/** The saved colour list, cleaned: known ids only, at most 6, the default six when empty. */
export function validColors(list: unknown): string[] {
  const known = Array.isArray(list) ? [...new Set(list.map(canonColor))].filter((id) => HUES.some((x) => x.id === id)) : [];
  return known.length ? known.slice(0, MAX_COLORS) : [...DEFAULT_COLORS];
}

/** Tap a colour: add it to the menu or take it out, keeping between 1 and 6. The new list, or the reason not. */
export function toggleColor(list: unknown, id: string): { colors: string[]; error?: undefined } | { error: string; colors?: undefined } {
  const c = validColors(list);
  if (c.includes(id)) return c.length > 1 ? { colors: c.filter((x) => x !== id) } : { error: "Keep at least one colour" };
  return c.length < MAX_COLORS ? { colors: [...c, id] } : { error: `Pick up to ${MAX_COLORS} colours. Remove one first.` };
}

// ── Genre covers ──────────────────────────────────────────────────────
// One family of deep inks: white text is readable on every one (5:1 or better).
export const GENRE_COLORS: Record<string, string> = {
  "Technology & AI": "#1d5c9b", "Business & Startups": "#0e6f81", "Money & Economics": "#307041", "Psychology & Mind": "#854078",
  "Philosophy & Life": "#a53c57", History: "#7c442e", Science: "#2f3b7c", "Politics & Society": "#a7412a", Health: "#127367",
  "Reading & Writing": "#986106", Fiction: "#644395", General: "#575e69",
};
export const genreColor = (genre: string) => GENRE_COLORS[genre] || GENRE_COLORS.General;
