// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import type { Traces, Why } from "../lib/duplicates";
import type { Doc } from "../lib/types";
import * as deps from "./deps";
import Duplicates from "./Duplicates";
import { byText, cleanup, click, makeDoc, makeFolder, render } from "./test-utils";

afterEach(() => { cleanup(); vi.resetAllMocks(); location.hash = ""; });

const NONE: Traces = { highlights: 0, notes: 0, cards: 0, tasks: 0 };
/** The library has these groups, and these traces by the items' ids. */
function library(groups: [Why, Doc[]][], traces: Record<string, Partial<Traces>> = {}) {
  vi.mocked(deps.findGroups).mockResolvedValue(groups.map(([why, docs]) => ({ why, docs })));
  vi.mocked(deps.tracesOf).mockImplementation(async (id) => ({ ...NONE, ...traces[id] }));
}
const emma = (id: string, over: Partial<Doc> = {}) => makeDoc({ id, title: "Emma", author: "Jane Austen", siteName: "", kind: "book", words: 160_000, ...over });
const cards = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".double-item")];
const keep = (card: HTMLElement) => byText(card, "button", "Keep this one");
const lead = (el: HTMLElement) => el.querySelector(".lead")!.textContent;

describe("Doubles", () => {
  it("shows how far it is, without reading out every step", async () => {
    vi.mocked(deps.findGroups).mockImplementation((_not, o) => { o!.onProgress!({ text: "21 of 2007", done: 20, total: 2007 }); return new Promise(() => {}); });
    const el = await render(<Duplicates />);
    expect(lead(el)).toBe("Looking through your library… 21 of 2007");
    expect(el.querySelector(".lead [aria-hidden]")!.textContent).toBe(" 21 of 2007");
  });

  it("says so when there are none", async () => {
    const el = await render(<Duplicates />);
    expect(lead(el)).toBe("Nothing is in your library twice.");
    expect(byText(el, "a", "Back to the library")).not.toBeNull();
  });

  it("shows what each one has, and suggests the one with more of your highlights and notes", async () => {
    vi.mocked(deps.listFolders).mockResolvedValue([makeFolder({ id: "f", name: "Novels" })]);
    library([["title", [emma("a", { progress: 0.4 }), emma("b", { folderId: "f" })]]], { b: { highlights: 3 } });
    const el = await render(<Duplicates />), [first, second] = cards(el);
    expect(lead(el)).toBe("One thing seems to be in your library more than once. Keep the one you want. The others go to Trash, where you can get them back.");
    expect(el.querySelector(".double-why")!.textContent).toBe("The same title and author");
    expect(first.textContent).toContain("3 highlights");
    expect(first.textContent).toContain("in Novels");
    expect(first.textContent).toContain("Suggested. It has more of your highlights and notes.");
    expect(second.textContent).toContain("40% read");
    expect(second.textContent).toContain("No highlights or notes");
    expect(second.textContent).not.toContain("Suggested");
  });

  it.each([
    ["how far you are", { progress: 0.1 }, { progress: 0.6 }, "You read further in this one."],
    ["the whole text", { previewOnly: true }, {}, "This one has the whole text."],
    ["more text", { words: 90_000 }, {}, "It has more text."],
  ])("else suggests by %s", async (_what, a, b, why) => {
    library([["title", [emma("a", a), emma("b", b)]]]);
    const el = await render(<Duplicates />);
    expect(cards(el)[0].textContent).toContain(`Suggested. ${why}`);
    await click(keep(cards(el)[0]));
    expect(deps.removeDoc).toHaveBeenCalledWith("a");
  });

  it("suggests none when they are alike", async () => {
    library([["same", [emma("a"), emma("b")]]]);
    const el = await render(<Duplicates />);
    expect(el.textContent).not.toContain("Suggested");
  });

  it("puts the others in Trash, and brings them back with Undo", async () => {
    library([["same", [emma("a"), emma("b"), emma("c")]]]);
    const el = await render(<Duplicates />);
    await click(keep(cards(el)[0]));
    expect(vi.mocked(deps.removeDoc).mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(el.querySelector(".double-done")!.textContent).toContain("You kept “Emma”. The other 2 are in Trash.");
    expect(lead(el)).toBe("That was all of them.");
    const undo = byText(el, ".double-done button", "Undo")!;
    expect(document.activeElement).toBe(undo);
    await click(undo);
    expect(vi.mocked(deps.restoreFromTrash).mock.calls).toEqual([["docs", "b"], ["docs", "c"]]);
    expect(cards(el)).toHaveLength(3);
    expect(lead(el)).toContain("One thing seems");
    expect(document.activeElement?.textContent).toBe("Keep this one");
  });

  it("asks first when one to go has highlights or notes", async () => {
    library([["same", [emma("a"), emma("b")]]], { a: { highlights: 2 } });
    const el = await render(<Duplicates />);
    await click(keep(cards(el)[1]));
    expect(deps.removeDoc).not.toHaveBeenCalled();
    const asks = () => el.querySelector<HTMLElement>(".double-ask");
    expect(asks()!.textContent).toContain("The other one has 2 highlights. That goes to Trash with it.");
    expect(document.activeElement?.textContent).toBe("Keep this one anyway");
    await click(byText(asks()!, "button", "Cancel"));
    expect(asks()).toBeNull();
    await click(keep(cards(el)[1]));
    await click(byText(asks()!, "button", "Keep this one anyway"));
    expect(vi.mocked(deps.removeDoc).mock.calls.map(([id]) => id)).toEqual(["a"]);
  });

  it("remembers that two are different things, and can take that back", async () => {
    library([["title", [emma("a"), emma("b")]]]);
    vi.mocked(deps.listKept).mockResolvedValue([{ key: "x y" }] as never);
    const el = await render(<Duplicates />);
    expect([...vi.mocked(deps.findGroups).mock.calls[0][0]]).toEqual(["x y"]);
    await click(byText(el, "button", "These are different things. Keep both."));
    expect(deps.keep).toHaveBeenCalledWith("", "not-doubles", "a b", 1);
    expect(deps.removeDoc).not.toHaveBeenCalled();
    expect(el.querySelector(".double-done")!.textContent).toContain("Both stay. You won’t be asked about these again.");
    await click(byText(el, ".double-done button", "Undo"));
    expect(deps.removeKept).toHaveBeenCalledWith("kept0");
    expect(cards(el)).toHaveLength(2);
  });

  it("says when the library can't be read", async () => {
    vi.mocked(deps.findGroups).mockRejectedValue(new Error("Your library couldn’t be opened."));
    const el = await render(<Duplicates />);
    expect(lead(el)).toBe("Your library couldn’t be opened.");
  });
});
