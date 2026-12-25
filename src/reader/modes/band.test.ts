import { describe, expect, it } from "vitest";
import { bringBy, glideBy, inReach, restOf, type View } from "./band";

const view: View = { top: 60, bottom: 700, height: 800 };
const box = (top: number, height = 60) => ({ top, bottom: top + height });

describe("keeping what is being read in the comfortable part of the window", () => {
  it("leaves the page alone while the next sentence is in the band", () => {
    for (const top of [90, 200, 300, 400, 420]) expect(glideBy(box(top), view, 1)).toBe(0);
  });
  it("moves on in one go once it is below the band, so a few sentences follow without moving", () => {
    const by = glideBy(box(440), view, 1);
    expect(440 - by).toBe(240);
    expect(glideBy(box(440 - by + 60), view, 1)).toBe(0);
  });
  it("never moves the page backwards on the way forward: a heading at the top is fine", () => {
    expect(glideBy(box(75), view, 1)).toBe(0);
    expect(glideBy(box(20), view, 1)).toBeLessThan(0);
  });
  it("shows the lines before it on the way back", () => {
    expect(glideBy(box(230), view, -1)).toBe(0);
    const by = glideBy(box(100), view, -1);
    expect(100 - by).toBe(360);
  });
  it("shows all of a long paragraph when it fits, and its beginning when it doesn't", () => {
    const long = box(500, 560), dy = glideBy(long, view, 1);
    expect(long.top - dy).toBeGreaterThanOrEqual(view.top);
    expect(long.bottom - dy).toBeLessThanOrEqual(view.bottom);
    const taller = box(500, 1500);
    expect(taller.top - glideBy(taller, view, 1)).toBe(74);
  });
  it("brings whole paragraphs to the same height every time, going on and going back", () => {
    for (const top of [90, 300, 640, 1200, -300]) expect(top - bringBy(box(top, 120), view)).toBe(240);
    expect(500 - bringBy(box(500, 560), view)).toBe(126);
  });
  it("copes with a window that is hardly taller than its bars", () => {
    const low: View = { top: 60, bottom: 140, height: 220 };
    expect(box(180, 30).top - glideBy(box(180, 30), low, 1)).toBe(74);
  });
});

describe("a paragraph taller than the window", () => {
  const tall = box(74, 1500);
  it("is read a windowful at a time, with two lines to find the place again", () => {
    const by = restOf(tall, view, 1, 30);
    expect(by).toBe(700 - 60 - 28 - 60);
    expect(restOf(box(74 - 890, 1500), view, 1, 30)).toBe(0);
  });
  it("goes back the same way", () => expect(restOf(box(-400, 1500), view, -1, 30)).toBeLessThan(0));
  it("is not a matter for anything that fits", () => expect(restOf(box(500, 300), view, 1, 30)).toBe(0));
});

it("knows when the page has been scrolled on without it", () => {
  expect(inReach(box(300), view)).toBe(true);
  expect(inReach(box(-100), view)).toBe(false);
  expect(inReach(box(650), view)).toBe(false);
  expect(inReach(box(-100, 900), view)).toBe(true);
});
