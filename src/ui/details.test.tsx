// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import * as deps from "./deps";
import { coverFromFile, coverSize } from "../lib/cover-image";
import type { Doc } from "../lib/types";
import { Details, publishedLabel } from "./Details";
import { parseHash } from "./router";
import { byText, cleanup, click, makeDoc, makeFolder, makeNote, render, SETTINGS, submit, type } from "./test-utils";

const doc = makeDoc({
  id: "a", title: "Moon notes", author: "Ann Writer", genre: "Science", folderId: "p", tags: ["space"], summary: "About the moon.",
  words: 2300, progress: 0.5, published: "2025-03-14", openedAt: 5,
});
const mark = (over: object) => ({ id: "h1", docId: "a", color: "yellow", note: "", start: 9, end: 12, text: "far", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, ...over });

async function show(hash = "#/item/a", d: Doc | null = doc) {
  vi.mocked(deps.getDoc).mockResolvedValue(d ?? undefined);
  return render(<Details route={parseHash(hash)} />);
}
const field = (el: HTMLElement, id: string) => el.querySelector<HTMLInputElement>(`#${id}`)!;
async function choose(el: Element, value: string) {
  (el as HTMLSelectElement).value = value;
  await act(async () => { el.dispatchEvent(new Event("change", { bubbles: true })); });
}

beforeEach(() => {
  location.hash = "";
  vi.mocked(deps.listFolders).mockResolvedValue([makeFolder({ id: "p", name: "Psychology" }), makeFolder({ id: "e", name: "Education" })]);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

describe("an item's page", () => {
  it("shows its facts, its highlights in reading order, its notepad and related items", async () => {
    vi.mocked(deps.allHighlights).mockResolvedValue([
      mark({}), mark({ id: "h2", start: 1, text: "moon", note: "mine" }), mark({ id: "h3", deleted: true, text: "removed" }), mark({ id: "h4", docId: "b", text: "elsewhere" }),
    ] as never);
    vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ id: "n1", docId: "a", text: "Look this up" })]);
    vi.mocked(deps.listDocs).mockResolvedValue([doc, makeDoc({ id: "b", title: "Tides", genre: "Science" }), makeDoc({ id: "c", title: "Empires", genre: "History" })]);
    const el = await show();
    expect(el.querySelector("h1")!.textContent).toBe("Moon notes");
    expect(el.querySelector(".d-facts")!.textContent).toContain("Psychology");
    expect(el.querySelector(".d-stats")!.textContent).toContain("Highlights2");
    const rows = [...el.querySelectorAll(".d-marks tbody tr")];
    expect(rows.map((r) => r.querySelector("a")!.textContent)).toEqual(["Important moon", "Important far"]); // what it means stands beside its colour
    expect(rows[0].textContent).toContain("mine");
    expect(rows[0].querySelector("a")!.getAttribute("href")).toBe("#/read/a?h=h2");
    expect(el.querySelector(".d-note")!.textContent).toBe("Look this up");
    expect([...el.querySelectorAll(".d-related li b")].map((b) => b.textContent)).toEqual(["Tides"]);
    expect(byText(el, ".d-actions a", "Continue reading")!.getAttribute("href")).toBe("#/read/a");
  });

  it("calls a highlight what the person calls its colour", async () => {
    vi.mocked(deps.getSettings).mockResolvedValue({ ...SETTINGS, meanings: { ...SETTINGS.meanings, coral: { label: "Ask Dr Rao", does: "confusing" } } });
    vi.mocked(deps.allHighlights).mockResolvedValue([mark({ color: "coral" }), mark({ id: "h2", start: 20, color: "green" })] as never);
    const el = await show();
    expect([...el.querySelectorAll(".d-marks a b")].map((b) => b.textContent!.trim())).toEqual(["Ask Dr Rao", "Actionable"]);
  });

  it("goes back to the folder it was opened from", async () => {
    const el = await show("#/item/a?folder=p");
    expect(el.querySelector(".d-back")!.getAttribute("href")).toBe("#/?folder=p");
    expect(byText(el, ".tabs a", "Edit")!.getAttribute("href")).toContain("folder=p");
  });

  it("marks as finished, and starts over when that is undone at the end", async () => {
    const el = await show();
    await click(byText(el, "button", "Mark as finished"));
    expect(deps.updateDoc).toHaveBeenCalledWith("a", { done: true });
    cleanup();
    const end = await show("#/item/a", { ...doc, done: true, progress: 1 });
    await click(byText(end, "button", "Mark as not finished"));
    expect(deps.updateDoc).toHaveBeenLastCalledWith("a", { done: false, progress: 0 });
  });

  it("keeps the card for finishing wherever in the text they are, and takes it away only when marked as not finished", async () => {
    const waiting = { key: "k", docId: "a", kind: "finished-card", updatedAt: 1, deleted: false, data: { said: "Slowing down helps" } };
    vi.mocked(deps.getKept).mockResolvedValue(waiting as never);
    const el = await show("#/item/a", { ...doc, done: true, progress: 0.6 });
    expect(el.querySelector<HTMLInputElement>(".fin input")!.value).toBe("Slowing down helps");
    await click(byText(el, "button", "Mark as not finished"));
    expect(el.querySelector(".fin")).toBeNull();
    expect(deps.keep).toHaveBeenLastCalledWith("a", "finished-card", "", { said: "Slowing down helps", back: true });
    cleanup();
    vi.mocked(deps.getKept).mockResolvedValue({ ...waiting, data: { said: "Slowing down helps", back: true } } as never);
    const later = await show("#/item/a", { ...doc, progress: 0.9 });
    expect(later.querySelector(".fin")).toBeNull();
    await click(byText(later, "button", "Mark as finished"));
    expect(later.querySelector<HTMLInputElement>(".fin input")!.value).toBe("Slowing down helps");
  });

  it("says that a summary is the AI's, for as long as it reads as the AI wrote it", async () => {
    let el = await show("#/item/a", { ...doc, aiSummary: "About the moon." });
    expect(el.querySelector(".d-summary")!.textContent).toContain("Summary written by AI");
    cleanup();
    el = await show("#/item/a", { ...doc, summary: "In my words.", aiSummary: "About the moon." });
    expect(el.querySelector(".d-summary")!.textContent).not.toContain("written by AI");
  });

  it("only links to a web address", async () => {
    const el = await show("#/item/a", { ...doc, url: "javascript:alert(1)" });
    expect(el.innerHTML).not.toContain("javascript:");
  });

  it("offers the original file only when it is on this device", async () => {
    let el = await show();
    expect(byText(el, "button", "Open the original file")).toBeFalsy();
    cleanup();
    vi.mocked(deps.getFile).mockResolvedValue({ docId: "a", name: "a.pdf", type: "application/pdf", size: 1, blob: new Blob(["x"]), addedAt: 1 });
    el = await show();
    expect(byText(el, "button", "Open the original file")).toBeTruthy();
  });

  it("says so when the item is gone", async () => {
    const el = await show("#/item/zz", null);
    expect(el.textContent).toContain("isn’t in your library");
  });
});

describe("the Edit tab", () => {
  it("saves only what changed, as the person's own choice, and moves the item", async () => {
    const el = await show("#/item/a?tab=edit");
    await type(field(el, "e-title"), "  Moon diary ");
    await type(field(el, "e-tags"), "space, #tides, space, ");
    await choose(field(el, "e-folder"), "e");
    await submit(el.querySelector("form"));
    expect(deps.updateDoc).toHaveBeenCalledWith("a", { title: "Moon diary", tags: ["space", "tides"], userSet: { title: true, tags: true } });
    expect(deps.moveDocs).toHaveBeenCalledWith(["a"], "e");
    expect(location.hash).toBe("#/item/a");
  });

  it("keeps an item away from the AI, and lets it back in", async () => {
    const el = await show("#/item/a?tab=edit"), away = () => el.querySelector<HTMLButtonElement>("#e-away")!;
    expect(away().getAttribute("aria-pressed")).toBe("false");
    await click(away());
    await submit(el.querySelector("form"));
    expect(deps.updateDoc).toHaveBeenCalledWith("a", { noAi: true, userSet: {} });
    cleanup();
    const kept = await show("#/item/a", { ...doc, noAi: true });
    expect(kept.querySelector(".d-facts")!.textContent).toContain("AIKept away");
    cleanup();
    const again = await show("#/item/a?tab=edit", { ...doc, noAi: true });
    await click(again.querySelector("#e-away"));
    await submit(again.querySelector("form"));
    expect(deps.updateDoc).toHaveBeenLastCalledWith("a", { noAi: false, userSet: {} });
  });

  it("writes nothing when nothing changed", async () => {
    const el = await show("#/item/a?tab=edit");
    await submit(el.querySelector("form"));
    expect(deps.updateDoc).not.toHaveBeenCalled();
    expect(deps.moveDocs).not.toHaveBeenCalled();
  });

  it("needs a title, and keeps the form when saving fails", async () => {
    const el = await show("#/item/a?tab=edit");
    await type(field(el, "e-title"), " ");
    await submit(el.querySelector("form"));
    expect(el.querySelector('[role="alert"]')!.textContent).toBe("Give it a title.");
    expect(deps.updateDoc).not.toHaveBeenCalled();
    vi.mocked(deps.updateDoc).mockRejectedValueOnce(new Error("nope"));
    await type(field(el, "e-title"), "Kept");
    await submit(el.querySelector("form"));
    expect(el.querySelector('[role="alert"]')!.textContent).toContain("Couldn’t save.");
    expect(field(el, "e-title").value).toBe("Kept");
    expect(byText(el, 'button[type="submit"]', "Save changes")!.hasAttribute("disabled")).toBe(false);
  });

  it("asks before removing", async () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    const el = await show("#/item/a?tab=edit&folder=p");
    await click(byText(el, "button", "Remove from library"));
    expect(deps.removeDoc).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    await click(byText(el, "button", "Remove from library"));
    expect(deps.removeDoc).toHaveBeenCalledWith("a");
    expect(location.hash).toBe("#/?folder=p");
  });
});

describe("leaving the form with changes", () => {
  const to = async (hash: string) => { await act(async () => { location.hash = hash; await new Promise((ok) => setTimeout(ok, 50)); }); };

  it("asks, stays when the answer is no, and says nothing when nothing was changed", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    location.hash = "#/item/a?tab=edit";
    const el = await show("#/item/a?tab=edit");
    await to("#/inbox");
    expect(asked).not.toHaveBeenCalled();
    await to("#/item/a?tab=edit");
    await type(el.querySelector("#e-summary"), "Words of my own");
    // What a screen that listens would read: it was there before the form, as the router is.
    const read: string[] = [], hear = () => read.push(location.hash);
    window.addEventListener("hashchange", hear);
    await to("#/inbox");
    window.removeEventListener("hashchange", hear);
    expect(asked.mock.calls).toEqual([["Leave without saving what you wrote?"]]);
    expect(read).toEqual(["#/item/a?tab=edit"]);
    expect(location.hash).toBe("#/item/a?tab=edit");
    expect((el.querySelector("#e-summary") as HTMLTextAreaElement).value).toBe("Words of my own");
    // Closing the tab asks as well.
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    asked.mockRestore();
    location.hash = "";
  });

  it("doesn't ask after saving", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    location.hash = "#/item/a?tab=edit";
    const el = await show("#/item/a?tab=edit");
    await type(el.querySelector("#e-title"), "Moon notes, again");
    await submit(el.querySelector("form.d-edit"));
    await to(location.hash);
    expect(asked).not.toHaveBeenCalled();
    expect(location.hash).toBe("#/item/a");
    asked.mockRestore();
    location.hash = "";
  });
});

describe("small parts", () => {
  it("tidies a full date and leaves the rest alone", () => {
    expect(publishedLabel("2025-03-14T09:00:00Z")).toMatch(/14/);
    expect(publishedLabel("2025-03-14T09:00:00Z")).toMatch(/2025/);
    expect(publishedLabel(" 1928 ")).toBe("1928");
    expect(publishedLabel("Spring 1999")).toBe("Spring 1999");
    expect(publishedLabel("")).toBe("");
    // Old books: every date before 1970 is a negative number.
    expect(publishedLabel("1928-05-01")).toMatch(/1928/);
    expect(publishedLabel("1887-03-02")).toMatch(/1887/);
    // What some pages say when they have no date: nothing, not a day that was made up.
    for (const none of ["0001-01-01", "0001-01-01T00:00:00", "0000-00-00", "1000-01-01", "2025-00-12", "2025-03-00"]) expect(publishedLabel(none)).toBe("");
  });

  it("shrinks a cover to 720px and never enlarges it", () => {
    expect(coverSize(1440, 2880)).toEqual({ width: 360, height: 720 });
    expect(coverSize(300, 200)).toEqual({ width: 300, height: 200 });
    expect(coverSize(10000, 1)).toEqual({ width: 720, height: 1 });
  });

  it("refuses files that aren't pictures", async () => {
    await expect(coverFromFile(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }))).rejects.toThrow("JPEG, PNG or WebP");
  });
});
