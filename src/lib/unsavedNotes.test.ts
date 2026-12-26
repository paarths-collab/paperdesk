// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetUnsaved, keepUnsaved, unsavedFor } from "./unsavedNotes";

const doc = { type: "doc", content: [] };
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("unsaved note copies", () => {
  it("keeps a copy and gives it back while it is newer than the stored note", () => {
    expect(keepUnsaved("n1", { doc, text: "draft", quotes: ["h1"] })).toBe(true);
    const got = unsavedFor("n1", 0, "");
    expect(got).toMatchObject({ doc, text: "draft", quotes: ["h1"] });
    forgetUnsaved("n1");
    expect(unsavedFor("n1", 0, "")).toBeNull();
  });

  it("drops an older copy only when the stored words have it", () => {
    keepUnsaved("n1", { doc, text: "old", quotes: [] });
    expect(unsavedFor("n1", Date.now() + 1000, "other words")).toBeNull();
    expect(localStorage.getItem("reader:unsaved-note:n1")).not.toBeNull();
    expect(unsavedFor("n1", Date.now() + 1000, "old and more")).toBeNull();
    expect(localStorage.getItem("reader:unsaved-note:n1")).toBeNull();
  });

  it("ignores broken entries and reports when localStorage refuses", () => {
    localStorage.setItem("reader:unsaved-note:n2", "{not json");
    expect(unsavedFor("n2", 0, "")).toBeNull();
    localStorage.setItem("reader:unsaved-note:n3", JSON.stringify({ text: 1, at: Date.now() }));
    expect(unsavedFor("n3", 0, "")).toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(keepUnsaved("n4", { doc, text: "x", quotes: [] })).toBe(false);
  });
});
