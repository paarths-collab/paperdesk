// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../lib/db";
import { selectWords, showPart, type Shown } from "../test-reader";
import { AtOnce, STILL } from "./AtOnce";

let s: Shown;
const wait = (ms: number) => s.act(() => new Promise((r) => setTimeout(r, ms)));
/** Selects and lets go, as a mouse (or a finger) does. */
const select = async (words: string, pointerType = "mouse") => {
  await s.act(() => {
    document.dispatchEvent(new Event("pointerdown"));
    selectWords(s.page, words);
    document.dispatchEvent(Object.assign(new Event("pointerup"), { pointerType }));
  });
};
const colours = () => s.r.list.map((h) => h.color);

beforeEach(async () => { localStorage.clear(); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s.close(); });

describe("highlight as soon as you select", () => {
  it("is off unless asked for", async () => {
    s = await showPart(<AtOnce />);
    await select("a small area bright");
    await wait(30);
    expect(s.r.list).toEqual([]);
  });

  it("marks what was selected with a mouse, and the bar changes or undoes it", async () => {
    s = await showPart(<AtOnce />, { settings: { atOnce: true } });
    await select("a small area bright");
    await wait(30);
    expect(s.r.list.map((h) => h.text)).toEqual(["a small area bright"]);
    expect(colours()).toEqual(["yellow"]);
    expect(window.getSelection()!.toString()).toBe("");
    await s.press("Change");
    await s.press("Action");
    expect(colours()).toEqual(["mint"]);
    // The colour chosen is the one the next selection gets.
    await select("only a few ideas");
    await wait(30);
    expect(colours()).toEqual(["mint", "mint"]);
    await s.press("Undo");
    expect(s.r.list.map((h) => h.text)).toEqual(["a small area bright"]);
  });

  it("leaves a single word, and words already highlighted, alone", async () => {
    s = await showPart(<AtOnce />, { settings: { atOnce: true } });
    await select("spotlight");
    await wait(30);
    expect(s.r.list).toEqual([]);
    await select("a small area bright");
    await wait(30);
    await select("area bright and leaves");
    await wait(30);
    expect(s.r.list).toHaveLength(1);
  });

  it("waits for a finger’s selection to be still", async () => {
    s = await showPart(<AtOnce />, { settings: { atOnce: true } });
    await select("holds only a few", "touch");
    await wait(STILL / 2);
    // A handle is moved: the wait starts again.
    await s.act(() => selectWords(s.page, "holds only a few ideas"));
    await wait(STILL * 0.7);
    expect(s.r.list).toEqual([]);
    await wait(STILL * 0.5);
    expect(s.r.list.map((h) => h.text)).toEqual(["holds only a few ideas"]);
  });
});
