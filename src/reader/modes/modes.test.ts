// The colours of the reading aids are written out in modes.css for every page colour, so they are checked for every
// one: what is marked can be read and seen, and what is dimmed can still be found. Ratios are WCAG 2.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HL_COLORS, HL_PAGES, hlTone } from "../../lib/palette";
import { VIEW_TONES } from "../appearance";

const css = readFileSync(new URL("./modes.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
type RGB = [number, number, number];

/** What ::highlight(name) gets on this page colour, as the browser works it out: the more exact rule wins, then the later one. */
function drawn(name: string, theme: string, contrast = "normal"): string {
  let best = -1, value = "";
  for (const { selector, body } of rules) {
    if (!selector.endsWith(`::highlight(${name})`) || !/data-(theme|contrast)/.test(selector)) continue;
    const themes = [...selector.matchAll(/data-theme="(\w+)"/g)].map((m) => m[1]), strength = /data-contrast="(\w+)"/.exec(selector)?.[1];
    if ((themes.length && !themes.includes(theme)) || (strength && strength !== contrast)) continue;
    const weight = +!!themes.length + +!!strength;
    if (weight >= best) { best = weight; value = body; }
  }
  return value;
}
const hex = (s: string): RGB => (s.length === 4 ? [1, 2, 3].map((i) => parseInt(s[i] + s[i], 16)) : [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))) as RGB;
const mix = (a: RGB, b: RGB, share: number) => a.map((v, i) => v * share + b[i] * (1 - share)) as RGB;
const tint = (body: string) => { const [r, g, b, a] = /rgba\(([\d.,]+)\)/.exec(body)![1].split(",").map(Number); return { ink: [r, g, b] as RGB, share: a }; };
const linear = (c: RGB) => c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
const light = (c: RGB) => { const [r, g, b] = linear(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: RGB, b: RGB) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
/** How different two colours look (distance in OKLab), as in palette.test.ts. */
function apart(a: RGB, b: RGB): number {
  const lab = (c: RGB) => {
    const [r, g, bl] = linear(c);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]));
}

const pages = [...new Map(Object.values(VIEW_TONES).flatMap((m) => Object.values(m).flat().map(([id, bg, ink]) => [id, { bg: hex(bg), ink: hex(ink) }] as const)))];
const strongInk = (theme: string): RGB => (theme === "ember" ? hex("#ffe3b8") : HL_PAGES[theme].dark ? [255, 255, 255] : [0, 0, 0]);

describe.each(pages)("the reading aids on the page colour %s", (theme, { bg, ink }) => {
  it("mark what is being read so that it can be seen and still be read well", () => {
    const under = (name: string) => { const { ink: over, share } = tint(drawn(name, theme)); return mix(over, bg, share); };
    for (const name of ["kit-guide", "kit-finger"]) {
      expect(apart(under(name), bg), name).toBeGreaterThan(0.06);
      expect(contrast(ink, under(name)), name).toBeGreaterThan(HL_PAGES[theme].dark ? 4.5 : 7);
    }
    expect(apart(under("kit-finger"), under("kit-guide"))).toBeGreaterThan(0.04);
  });
  it("don’t look like one of the person’s own highlights", () => {
    const { ink: over, share } = tint(drawn("kit-guide", theme)), under = mix(over, bg, share);
    // Slate is a grey itself, and on a dark page one grey looks like another. It isn't one of the six to begin with.
    const own = HL_COLORS.filter(({ id }) => id !== "slate" || !HL_PAGES[theme].dark);
    for (const { id } of own) expect(apart(hex(hlTone(theme, id).fill), under), id).toBeGreaterThan(0.06);
  });
  it("dim the rest to about 3:1, and less for people who asked for strong contrast", () => {
    const dim = (c?: string) => contrast(hex(/color:(#\w+)/.exec(drawn("kit-dim", theme, c))![1]), bg);
    expect(dim()).toBeGreaterThan(3);
    expect(dim()).toBeLessThan(3.5);
    expect(dim("strong")).toBeGreaterThan(4.5);
    expect(dim("strong")).toBeLessThan(contrast(strongInk(theme), bg) / 1.8);
  });
  it("fade the person’s highlights towards the page", () => expect(tint(drawn("kit-veil", theme))).toEqual({ ink: bg, share: 0.6 }));
  it("keep the rest of a word readable behind its bold beginning", () => {
    const share = (selector: string) => +/--rm-rest:color-mix\(in srgb,[^ ]+ (\d+)%/.exec(rules.find((r) => r.selector === selector)!.body)![1] / 100;
    expect(contrast(mix(ink, bg, share('[data-modes~="bionic"]')), bg)).toBeGreaterThan(4.9);
    expect(contrast(mix(ink, bg, share('[data-modes~="bionic"][data-contrast="soft"]')), bg)).toBeGreaterThan(3.9);
    expect(contrast(mix(strongInk(theme), bg, share('[data-modes~="bionic"][data-contrast="strong"]')), bg)).toBeGreaterThan(6);
  });
});
