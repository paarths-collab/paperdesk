// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Names } from "../../lib/find";
import { folderHref } from "../Folders";
import { parseHash } from "../router";
import { jumps, placesOf, type Jump } from "./jump";

const NOW = Date.UTC(2026, 0, 20), DAY = 86_400_000;
type Item = Names["items"][number];
const item = (id: string, title: string, more: Partial<Item> = {}): Item => ({ id, title, author: "", kind: "article", openedAt: 0, ...more });
const NAMES: Names = {
  items: [
    item("lamp", "The lamp room", { author: "Ann Writer", kind: "book", openedAt: NOW - 3 * DAY }),
    item("light", "Lamplight in winter", { openedAt: NOW - DAY }),
    item("hindi", "पढ़ने की आदत"),
    item("old", "A history of lamps", { openedAt: NOW - 200 * DAY }),
    item("cafe", "Café notes from Zürich"),
  ],
  notes: [{ id: "n1", title: "Lamp oil", about: "The lamp room" }, { id: "n2", title: "", about: "" }],
  folders: [{ id: "f1", name: "Winter reading", path: "Winter reading" }, { id: "f2", name: "Lamps", path: "Winter reading / Lamps" }],
};
const places = placesOf(NAMES, "", NOW);
const name = (j: Jump) => j.name.map((p) => p.text).join("");
const found = (q: string) => jumps(q, places).found;

describe("what the quick switch lists", () => {
  it("starts with what was opened last, and the screens", () => {
    const { recent, screens, found } = jumps("", places);
    expect(recent.map(name)).toEqual(["Lamplight in winter", "The lamp room", "A history of lamps"]);
    expect(recent[1]).toMatchObject({ href: "#/read/lamp", icon: "book", about: "Ann Writer · Book" });
    expect(screens.map(name)).toEqual(["Home", "Library", "Notes", "Highlights", "Practice", "Actions", "Insights", "Explore", "Add", "Settings"]);
    expect(found).toEqual([]);
  });
  it("leaves out the item that is on the screen", () => {
    expect(jumps("", placesOf(NAMES, "light", NOW)).recent.map(name)).toEqual(["The lamp room", "A history of lamps"]);
  });
  it("has the screens before the library has been read", () => {
    expect(jumps("", null).screens).toHaveLength(10);
    expect(jumps("prac", null).found.map(name)).toEqual(["Practice"]);
  });
  it("finds a name by the beginnings of its words, in any order, whatever the accents", () => {
    expect(name(found("room lam")[0])).toBe("The lamp room");
    expect(found("room lam")[0].name.filter((p) => p.mark).map((p) => p.text)).toEqual(["lamp room"]);
    expect(name(found("zurich caf")[0])).toBe("Café notes from Zürich");
    expect(name(found("पढ")[0])).toBe("पढ़ने की आदत");
    expect(name(found("writer")[0])).toBe("The lamp room"); // by its author
    expect(found("nothing called this")).toEqual([]);
  });
  it("puts a whole name first, and of two that fit equally the one that was opened last", () => {
    expect(name(found("lamps")[0])).toBe("Lamps");
    const two = placesOf({ ...NAMES, items: [item("a", "Slow reading"), item("b", "Slow walking", { openedAt: NOW - DAY })] }, "", NOW);
    expect(jumps("slow", two).found.map(name)).toEqual(["Slow walking", "Slow reading"]);
  });
  it("knows folders, notes, and screens by what they are for", () => {
    expect(found("lamps").find((j) => j.icon === "folder")).toMatchObject({ href: folderHref("f2"), about: "Folder in Winter reading" });
    expect(parseHash(folderHref("f2")).name).toBe("library");
    expect(found("lamp oil")[0]).toMatchObject({ href: "#/notes/n1", about: "Notepad of The lamp room" });
    expect(found("untitled note")[0]).toMatchObject({ href: "#/notes/n2", about: "Note" });
    expect(found("flashcards")[0]).toMatchObject({ href: "#/practice" });
    expect(found("backup")[0]).toMatchObject({ href: "#/settings?section=backup", about: "Settings" });
    expect(found("dark")[0]).toMatchObject({ href: "#/settings?section=appearance" });
    expect(found("trash")[0]).toMatchObject({ href: "#/recovery" });
  });
  it("keeps the list short", () => {
    const many = placesOf({ items: Array.from({ length: 50 }, (_, i) => item(`i${i}`, `Lamp ${i}`, { openedAt: NOW - i * DAY })), notes: [], folders: [] }, "", NOW);
    expect(jumps("", many).recent).toHaveLength(6);
    expect(jumps("lamp", many).found).toHaveLength(8);
  });
});
