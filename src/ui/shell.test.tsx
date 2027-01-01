// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { normalizeCard } from "../lib/studyRows";
import { KEYS } from "./prefs";
import { parseHash } from "./router";
import { Shell } from "./Shell";
import { byText, cleanup, click, makeFolder, render } from "./test-utils";

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(KEYS.sideFolded, "0");
  vi.mocked(deps.listFolders).mockResolvedValue([
    makeFolder({ id: "p", name: "Psychology" }), makeFolder({ id: "a", name: "Attachment", parentId: "p" }), makeFolder({ id: "e", name: "Education" }),
  ]);
  vi.mocked(deps.docFolders).mockResolvedValue([{ id: "1", folderId: "p" }, { id: "2", folderId: "a" }, { id: "3", folderId: "" }]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const show = (hash = "#/inbox") => render(<Shell route={parseHash(hash)}><p>page</p></Shell>);
const count = (el: HTMLElement, name: string) => byText(el, ".fnode", name)!.querySelector(".fcount")!.textContent;
const current = (el: HTMLElement) => [...el.querySelectorAll('.nav [aria-current="page"]')].map((a) => a.textContent!.replace(/\d+$/, ""));

describe("the sidebar", () => {
  it("starts expanded when there is room and keeps the compact Create menu", async () => {
    localStorage.removeItem(KEYS.sideFolded);
    const el = await show("#/");
    expect(el.querySelector(".nav-tools .nav-jump")).toBeTruthy();
    expect(el.querySelector(".shell.slim")).toBeNull();
    expect(current(el)).toEqual(["Home"]);
    await click(el.querySelector('[aria-label="Create"]'));
    expect(el.querySelector('.rail-create a[href="#/notes?new=1"]')).toBeTruthy();
    expect(el.querySelector('.rail-create a[href="#/add"]')).toBeTruthy();
    // The three rarer ways in stand under one entry.
    expect([...el.querySelectorAll(".rail-create details a")].map((x) => x.getAttribute("href")).length).toBe(3);
    expect(el.querySelectorAll(".rail-create .menu > a, .rail-create .menu > button, .rail-create .menu > details").length).toBeLessThanOrEqual(5);
  });
  it("lists the folders with how many items each holds, folders inside included", async () => {
    const el = await show();
    expect([...el.querySelectorAll(".ftree > li > .fnode .fname")].map((n) => n.textContent)).toEqual(["Education", "Psychology"]);
    expect(count(el, "All items")).toBe("3");
    expect(count(el, "Psychology")).toBe("2");
    expect(count(el, "Education")).toBe("0");
    expect(count(el, "Not in a folder")).toBe("1");
  });

  it("marks where you are, and keeps the folder an item was opened from", async () => {
    expect(current(await show())).toContain("All items");
    cleanup();
    const inFolder = current(await show("#/?folder=p"));
    expect(inFolder).toContain("Psychology");
    expect(inFolder).not.toContain("All items");
    cleanup();
    expect(current(await show("#/item/1?folder=p"))).toContain("Psychology");
    cleanup();
    expect(current(await show("#/?folder=long-gone"))).toContain("All items");
    cleanup();
    expect(current(await show("#/settings"))).toEqual(["Settings"]);
  });

  it("makes a folder from any screen", async () => {
    const el = await show("#/notes");
    await click(byText(el, ".fside button", "New folder"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("New folder");
    expect(el.querySelector('.nav [role="dialog"]')).toBeNull(); // inside the nav it would open under the page
  });

  it("folds to a slim rail, hides the folders, and remembers both", async () => {
    const el = await show();
    await click(el.querySelector('[aria-label="Hide folders"]'));
    expect(el.querySelector(".fside")).toBeNull();
    await click(el.querySelector('[aria-label="Fold the sidebar"]'));
    expect(el.querySelector(".shell")!.classList.contains("slim")).toBe(true);
    expect([...el.querySelectorAll(".nav .tab")].map((t) => t.textContent)).toEqual(["Home", "Library", "Explore", "Notes", "Highlights", "Practice", "Actions", "Insights"]);
    cleanup();
    const again = await show();
    expect(again.querySelector(".shell")!.classList.contains("slim")).toBe(true);
    await click(again.querySelector('[aria-label="Show the sidebar"]'));
    expect(localStorage.getItem(KEYS.sideFolded)).toBe("0");
    expect(again.querySelector(".fside")).toBeNull();
    await click(again.querySelector('[aria-label="Show folders"]'));
    expect(again.querySelector(".fside")).not.toBeNull();
  });

  it("shows how many flashcards are due, and nothing when none are", async () => {
    expect((await show()).querySelector(".tab-due")).toBeNull();
    cleanup();
    vi.mocked(deps.listCards).mockResolvedValue([1, 2].map((id) => normalizeCard({ id: String(id), front: "Q", back: "A", due: 1 })));
    const el = await show("#/practice");
    expect(byText(el, ".tab", "Practice")!.querySelector(".tab-due")!.getAttribute("aria-label")).toBe("2 due");
    expect(current(el)).toEqual(["Practice2"].map((t) => t.replace(/\d+$/, "")));
  });

  it("says when the last backup was, and makes one", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const el = await show();
    const card = el.querySelector(".nav-card")!;
    expect(card.textContent).toContain("No backup yet.");
    await click(byText(card, "button", "Back up now"));
    expect(deps.exportFiles).toHaveBeenCalledTimes(1);
    expect(card.textContent).toContain("Last backup just now.");
    expect(Number(localStorage.getItem(KEYS.lastExport))).toBeGreaterThan(0);
  });
});
