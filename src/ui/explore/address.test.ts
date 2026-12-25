// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { parseHash } from "../router";
import { asks, linkTo, viewOf, type View } from "./address";
import { addRecent, clearRecent, recentSearches, removeRecent } from "./recent";

const back = (view: Partial<View>) => viewOf(parseHash(linkTo(view)).params);

describe("the address of a search", () => {
  it("says what is looked for, and only that", () => {
    expect(linkTo({})).toBe("#/explore");
    expect(linkTo({ q: "  deep work ", kind: "all", scope: { folder: "" } })).toBe("#/explore?q=deep+work");
    const view: View = { q: '"पढ़ना" & more?', kind: "inside", scope: { item: "a/b?c" } };
    expect(back(view)).toEqual(view);
    expect(back({ kind: "highlights", scope: { meaning: "coral", tag: "mind & body" } })).toEqual({ q: "", kind: "highlights", scope: { meaning: "coral", tag: "mind & body" } });
  });
  it("shows everything when it doesn't know the kind", () => {
    expect(viewOf(new URLSearchParams("q=tea&kind=films"))).toEqual({ q: "tea", kind: "all", scope: {} });
  });
  it("takes a sentence, but not a whole page", () => {
    expect(viewOf(new URLSearchParams({ q: " A page of words." + " more".repeat(400) })).q).toMatch(/^A page of words\..{280,284}$/);
  });
  it("is about something when there are words or a part of the library", () => {
    expect([asks(back({})), asks(back({ kind: "notes" })), asks(back({ q: "tea" })), asks(back({ scope: { genre: "Food" } }))]).toEqual([false, false, true, true]);
    expect(['"', '""', "→", '"d'].map((q) => asks(back({ q })))).toEqual([false, false, true, true]); // a phrase that only begins
  });
});

describe("recent searches", () => {
  beforeEach(() => localStorage.clear());
  it("keeps the last few, the newest first, each once", () => {
    for (const q of ["tea", "lamp room", "Tea "]) addRecent(q);
    expect(recentSearches()).toEqual(["Tea", "lamp room"]);
    for (let i = 0; i < 12; i++) addRecent(`${i} words`);
    expect(recentSearches()).toHaveLength(8);
    expect(recentSearches()[0]).toBe("11 words");
  });
  it("takes a search that went on from the last one as the same", () => {
    addRecent("atten"); addRecent("attention"); addRecent("attention span");
    expect(recentSearches()).toEqual(["attention span"]);
    addRecent("span"); addRecent("attention");
    expect(recentSearches()).toEqual(["attention", "span", "attention span"]);
  });
  it("forgets one or all of them, and isn't bothered by what else is stored there", () => {
    for (const q of ["a", "", "tea", "lamp"]) addRecent(q);
    expect(recentSearches()).toEqual(["lamp", "tea"]);
    expect(removeRecent("lamp")).toEqual(["tea"]);
    clearRecent();
    expect(recentSearches()).toEqual([]);
    localStorage.setItem("reader:explore-recent", "{broken");
    expect(recentSearches()).toEqual([]);
    localStorage.setItem("reader:explore-recent", '[1, "tea", null]');
    expect(recentSearches()).toEqual(["tea"]);
  });
});
