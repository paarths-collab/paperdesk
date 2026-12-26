// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import * as deps from "../deps";
import { Details } from "../Details";
import { parseHash } from "../router";
import { byText, cleanup, click, makeDoc, render, submit, type } from "../test-utils";

const doc = makeDoc({ id: "a", title: "Moon notes", words: 4600, progress: 0.5, goal: "What moves the tides" });
const digest = (start: number, title: string, summary: string) => ({ id: `k${start}`, docId: "a", kind: "digest", key: `${start}-x#${start + 100}~${title}`, data: { summary, points: [{ text: `Point of ${title}.`, quote: "q" }], terms: [] }, by: "Test", created: 1, updatedAt: 1, deleted: false });

async function show(d = doc) {
  vi.mocked(deps.getDoc).mockResolvedValue(d);
  return render(<Details route={parseHash("#/item/a")} />);
}
beforeEach(() => { location.hash = ""; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const headings = (el: HTMLElement) => [...el.querySelectorAll("h2")].map((h) => h.textContent);

describe("what an item's page brings together", () => {
  it("adds no block for someone who uses none of it", async () => {
    const el = await show({ ...doc, goal: undefined });
    expect(headings(el).join(" ")).not.toMatch(/Summary, part by part|Remember|Do|Your sittings/);
    expect(el.querySelector(".it-aim")).toBeNull();
    expect(el.querySelector(".it-counts")).toBeNull();
  });

  it("shows the goal, the digests in order, the cards, the open actions and the sittings", async () => {
    vi.mocked(deps.listKept).mockResolvedValue([digest(500, "Second", "What the second said."), digest(0, "First", "What the first said.")] as never);
    vi.mocked(deps.listCards).mockResolvedValue([{ id: "c1", reviews: 0 }, { id: "c2", reviews: 4, interval: 60 }] as never);
    vi.mocked(deps.listTasks).mockResolvedValue([{ id: "t1", text: "Try it tonight", done: false }, { id: "t2", text: "Old one", done: true }] as never);
    vi.mocked(deps.listSessions).mockResolvedValue([{ id: "s1", docId: "a", ms: 720_000, words: 2000, understood: 4, start: Date.now() - 1000, end: Date.now(), asked: 0, right: 0, mode: "read" }] as never);
    vi.mocked(deps.allHighlights).mockResolvedValue([{ id: "h", docId: "a", color: "yellow", start: 1, text: "moon", note: "", deleted: false }] as never);
    const writes = vi.fn(async (_t: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: writes } });
    const el = await show();
    expect(el.querySelector(".it-aim")!.textContent).toContain("What moves the tides");
    expect([...el.querySelectorAll(".it-parts h3")].map((h) => h.textContent)).toEqual(["First", "Second"]);
    expect(el.querySelector(".it-counts")!.textContent).toContain("Important 1");
    expect(el.querySelector(".it-list")!.textContent).toBe("Try it tonight");
    expect(el.textContent).toContain("How much you followed: most of it");
    expect(byText(el, "a", "Practise these")!.getAttribute("href")).toContain("#/practice?doc=a");
    await click(byText(el, "button", "Copy as Markdown"));
    expect(writes.mock.calls[0][0]).toMatch(/# Moon notes[\s\S]*First[\s\S]*Second/);
  });

  it("shows the card for finishing once, when they mark it finished, and keeps their sentence", async () => {
    vi.mocked(deps.getKept).mockResolvedValue(undefined);
    const el = await show();
    expect(el.querySelector(".fin")).toBeNull();
    await click(byText(el, "button", "Mark as finished"));
    expect(el.querySelector(".fin")!.textContent).toContain("Did you find it?");
    expect(deps.keep).toHaveBeenCalledWith("a", "finished-card", "", { said: "" });
    await type(el.querySelector(".fin input")!, "Tides follow the moon");
    expect(deps.keep).toHaveBeenLastCalledWith("a", "finished-card", "", { said: "Tides follow the moon" });
    await submit(el.querySelector(".fin form")!);
    expect(vi.mocked(deps.saveNote).mock.calls[0][0]).toMatchObject({ docId: "a", text: "What I take from it\nTides follow the moon" });
    expect(deps.keep).toHaveBeenLastCalledWith("a", "finished-card", "", { at: expect.any(Number) });
    cleanup();
    vi.mocked(deps.getKept).mockResolvedValue({ id: "k", data: { at: 1 } } as never);
    const again = await show();
    await click(byText(again, "button", "Mark as finished"));
    expect(again.querySelector(".fin")).toBeNull();
  });

  it("still has the card that was neither answered nor closed, with what was typed", async () => {
    vi.mocked(deps.getKept).mockResolvedValue({ id: "k", data: { said: "Tides follow" } } as never);
    const el = await show({ ...doc, progress: 1, done: true });
    expect(el.querySelector<HTMLInputElement>(".fin input")!.value).toBe("Tides follow");
    await click(el.querySelector(".fin-x"));
    expect(el.querySelector(".fin")).toBeNull();
    expect(deps.keep).toHaveBeenLastCalledWith("a", "finished-card", "", { at: expect.any(Number) });
  });
});
