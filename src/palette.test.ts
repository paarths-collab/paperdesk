// The colours in palette.css, appearance.ts, index.html and the manifest have to agree, and text has to stay
// readable on every page colour. Ratios are WCAG 2: 4.5 is the floor for small text, 7 for the article itself.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { GENRE_COLORS, HL_COLORS, HL_PAGES, hlTone } from "./lib/palette";
import { VIEW_TONES } from "./reader/appearance";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("./palette.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** The variables <html data-theme="…" data-mode="…"> ends up with: matching blocks, in file order. */
function varsFor(theme: string, mode: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const hit = selectors.split(",").map((x) => x.trim()).some((x) => x === ":root" || x === `:root[data-theme="${theme}"]` || x === `:root[data-mode="${mode}"]`);
    if (hit) for (const [, k, v] of body.matchAll(/(--[a-z-]+|color-scheme):\s*([^;]+);/g)) out[k] = v.trim();
  }
  return out;
}
const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const linear = (hex: string) => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
const luminance = (hex: string) => { const [r, g, b] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
/** How different two colours look (distance in OKLab). */
function apart(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = linear(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]));
}

const pages = [...new Map(Object.values(VIEW_TONES).flatMap((modes) => Object.entries(modes).flatMap(([mode, tones]) => tones.map((tone) => [tone[0], { mode, tone }] as const))))];

describe.each(pages)("page colour %s", (theme, { mode, tone }) => {
  const v = varsFor(theme, mode);
  it("matches the preview and browser-bar colour in appearance.ts", () => {
    expect([v["--bg"], v["--ink"]]).toEqual([tone[1], tone[2]]);
    expect(v["color-scheme"]).toBe(HL_PAGES[theme].dark ? "dark" : "light");
  });
  it("keeps every kind of text readable", () => {
    for (const under of ["--bg", "--surface", "--nav-bg", "--chip"]) {
      expect(contrast(v["--ink"], v[under]), `ink on ${under}`).toBeGreaterThan(6.5);
      expect(contrast(v["--muted"], v[under]), `muted on ${under}`).toBeGreaterThan(4.2);
    }
    for (const under of ["--bg", "--surface"]) {
      expect(contrast(v["--muted"], v[under]), `muted on ${under}`).toBeGreaterThan(5);
      for (const text of ["--accent", "--danger", "--ok"]) expect(contrast(v[text], v[under]), `${text} on ${under}`).toBeGreaterThan(4.5);
    }
    expect(contrast(v["--on-accent"], v["--accent"])).toBeGreaterThan(4.5);
    expect(contrast(v["--kit-fg"], v["--kit-bg"])).toBeGreaterThan(7);
    expect(contrast(v["--player-dim"], v["--player-bg"])).toBeGreaterThan(4.5);
  });
  it("marks words without hiding them, in ten colours you can tell apart", () => {
    const fills = HL_COLORS.map((c) => hlTone(theme, c.id).fill);
    for (const fill of fills) {
      expect(contrast(v["--ink"], fill)).toBeGreaterThan(HL_PAGES[theme].dark ? 4.5 : 7);
      expect(apart(fill, v["--bg"])).toBeGreaterThan(0.08);
    }
    fills.forEach((a, i) => fills.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(0.045)));
    expect(v["--note-mark"]).toBe(hlTone(theme, "yellow").fill);
  });
});

describe("the light app and reader, which use the orange of feed.css", () => {
  const feed = read("./ui/feed.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...feed.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /--accent:/.test(body));
  const varsIn = (body: string) => Object.fromEntries([...body.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
  it("has one rule for each", () => {
    expect(rules.map(([, sel]) => /data-view="reader"/.test(sel))).toEqual([true, false]);
  });
  it.each(rules.map(([, sel, body]) => [/reader/.test(sel) ? "reader" : "app", body]))("keeps small text readable in the %s", (_, body) => {
    const v = { ...varsFor("white", "light"), ...varsIn(body) };
    const full = (c: string) => (/^#[0-9a-f]{3}$/i.test(c) ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c);
    for (const under of ["#ffffff", "#f7f7f5", v["--accent-soft"]]) {
      expect(contrast(full(v["--accent"]), full(under)), `accent on ${under}`).toBeGreaterThan(4.5);
      expect(contrast(full(v["--muted"]), full(under)), `muted on ${under}`).toBeGreaterThan(4.5);
    }
    expect(contrast(full(v["--on-accent"]), full(v["--accent"]))).toBeGreaterThan(4.5);
    // Only ever a shape or a big sign: 3 is the floor.
    expect(contrast("#ffffff", v["--bright"])).toBeGreaterThan(3);
  });
});

it("keeps blue out of the eye safe pages", () => {
  for (const [theme] of VIEW_TONES.app.eyesafe) {
    const v = varsFor(theme, "eyesafe");
    for (const name of ["--bg", "--surface", "--ink", "--muted", "--rule", "--line", "--accent", "--kit-bg", "--player-bg"]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(v[name].slice(i, i + 2), 16));
      expect(r >= g && g > b, `${theme} ${name} ${v[name]}`).toBe(true);
    }
  }
});

it("starts the browser bar and the installed app on the default page colour", () => {
  const paper = VIEW_TONES.app.light[0][1];
  expect(read("../index.html")).toContain(`<meta name="theme-color" content="${paper}">`);
  expect(JSON.parse(read("../public/manifest.webmanifest"))).toMatchObject({ background_color: paper, theme_color: paper });
});

// The built page's stylesheet arrives after the first paint (scripts/late-styles.mjs): until then index.html's head
// has to give the page its colours.
describe("the page before its stylesheet", () => {
  const head = read("../index.html").split("</head>")[0];
  const early = /<style>([\s\S]*?)<\/style>/.exec(head)?.[1].replace(/\/\*[\s\S]*?\*\//g, "") ?? "";
  const rules = [...early.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
  /** What <html data-theme="…" data-mode="…"> is painted in: the matching rules, in file order. */
  const painted = (theme: string, mode: string) => {
    const out: Record<string, string> = {};
    for (const { selector, body } of rules) {
      const list = selector.replace(/^:where\((.*)\)$/, "$1").split(",").map((x) => x.trim());
      if (list.some((x) => x === `html[data-theme=${theme}]` || x === `html[data-mode=${mode}]`)) for (const [, k, v] of body.matchAll(/([a-z-]+):\s*([^;]+)/g)) out[k] = v.trim();
    }
    return [out.background, out.color];
  };
  const wanted = (theme: string, mode: string) => { const v = varsFor(theme, mode); return [v["--bg"], v["--ink"]]; };

  it("has the colours of palette.css for every page, and for a saved one that is no longer offered", () => {
    for (const [theme, { mode }] of pages) expect(painted(theme, mode), theme).toEqual(wanted(theme, mode));
    for (const mode of ["light", "dark", "eyesafe"]) expect(painted("gone", mode), mode).toEqual(wanted("gone", mode));
  });

  it("gives way to the app's own rules, wherever its stylesheet ends up", () => {
    expect(rules.length).toBeGreaterThan(0);
    for (const { selector } of rules) expect(selector).toMatch(/^:where\(.*\)$/);
  });

  it.each([
    ["follows a dark device", { mode: "auto" }, "", true, "night"],
    ["follows a dark device in the reader", { mode: "auto" }, "#/read/essay", true, "black"],
    ["follows a light device", { mode: "auto" }, "", false, "white"],
    ["is white when nothing was chosen, as the app then is", null, "", true, "white"],
  ])("%s", (_, saved, hash, dark, theme) => {
    const set: Record<string, string> = {};
    const html = { setAttribute: (k: string, v: string) => { set[k] = v; }, style: { setProperty: () => {} } };
    vm.runInNewContext(read("../public/boot.js"), {
      document: { documentElement: html, addEventListener: () => {} }, location: { hash }, window: { innerWidth: 390, matchMedia: () => ({ matches: dark }) },
      localStorage: { getItem: () => saved && JSON.stringify(saved) },
    });
    expect(set["data-theme"]).toBe(theme);
    expect(painted(set["data-theme"], set["data-mode"])).toEqual(wanted(set["data-theme"], set["data-mode"]));
  });
});

it("keeps white titles readable on every genre cover", () => {
  for (const [genre, colour] of Object.entries(GENRE_COLORS)) expect(contrast("#ffffff", colour), genre).toBeGreaterThan(5);
});
