// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import { act } from "react";
import * as deps from "../deps";
import { DEFAULT_MEANINGS } from "../../lib/meanings";
import type { Settings } from "../../lib/types";
import { byText, cleanup, click, render, SETTINGS, type as enter } from "../test-utils";
import { ColoursSection } from "./ColoursSection";

const show = (over: Partial<Settings> = {}, active = true) => render(<ColoursSection settings={{ ...SETTINGS, ...over }} active={active} />);
const saved = () => vi.mocked(deps.setSettings).mock.calls.map(([p]) => p.meanings!);
const row = (el: HTMLElement, name: string) => [...el.querySelectorAll<HTMLElement>(".colour-rows li")].find((li) => li.querySelector("b")!.textContent === name)!;
const label = (li: HTMLElement) => li.querySelector("input")!;
const effect = (li: HTMLElement) => li.querySelector("select")!;
const key = (el: HTMLElement, k: string) => act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
async function choose(li: HTMLElement, value: string) {
  await act(async () => { effect(li).value = value; effect(li).dispatchEvent(new Event("change", { bubbles: true })); });
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Settings: what the highlight colours mean", () => {
  it("has a row for each colour in the menu, with its name and what happens", async () => {
    const el = await show({ colors: ["blue", "slate"] });
    expect([...el.querySelectorAll(".colour-rows li")].map((li) => [li.querySelector("b")!.textContent, label(li as HTMLElement).value, effect(li as HTMLElement).selectedOptions[0].textContent])).toEqual([
      ["Blue", "New knowledge", "Made into a flashcard"], ["Slate", "Slate", "Only a colour"],
    ]);
    expect([...effect(row(el, "Blue")).options].map((o) => o.textContent)).toEqual(["Added to the chapter summary", "Made into a flashcard", "Kept to clear up, with an explanation when you ask", "Added to your actions", "Saved to your ideas", "Added to vocabulary revision", "Only a colour"]);
    expect(el.textContent).toContain("That starts with the next one you highlight; nothing you marked before is changed.");
    // The words for someone who can't see the swatch.
    expect([label(row(el, "Blue")).getAttribute("aria-label"), effect(row(el, "Blue")).getAttribute("aria-label")]).toEqual(["What blue is called", "What happens to a blue highlight"]);
  });
  it("keeps a name of one’s own, at Enter or on leaving the field", async () => {
    const el = await show(), blue = row(el, "Blue");
    expect(byText(blue, "button", "Back to the usual")).toBeNull();
    await enter(label(blue), "  Facts for the exam ");
    expect(saved()).toEqual([]);
    await key(label(blue), "Enter");
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toEqual({ ...DEFAULT_MEANINGS, blue: { label: "Facts for the exam", does: "new" } });
    expect(label(blue).value).toBe("Facts for the exam");
    expect(label(blue).maxLength).toBe(24);
    // Esc forgets what was typed; an empty name is the usual one.
    await enter(label(blue), "Nonsense");
    await key(label(blue), "Escape");
    expect(label(blue).value).toBe("Facts for the exam");
    await enter(label(blue), "");
    await act(async () => { label(blue).focus(); label(blue).blur(); });
    expect(saved()[1].blue).toEqual({ label: "", does: "new" });
    expect(label(blue).value).toBe("New knowledge");
  });
  it("changes what happens, one change on top of the other, and brings the usual back", async () => {
    const el = await show();
    await choose(row(el, "Yellow"), "none");
    await choose(row(el, "Pink"), "word");
    expect(saved()[1]).toMatchObject({ yellow: { label: "", does: "none" }, pink: { label: "", does: "word" } });
    expect([label(row(el, "Yellow")).value, label(row(el, "Pink")).value]).toEqual(["Yellow", "New vocabulary"]);
    await click(byText(row(el, "Yellow"), "button", "Back to the usual"));
    expect(saved()[2]).toMatchObject({ yellow: DEFAULT_MEANINGS.yellow, pink: { label: "", does: "word" } });
    expect(byText(row(el, "Yellow"), "button", "Back to the usual")).toBeNull();
  });
  it("draws the rows only while its tab is open", async () => {
    const el = await show({}, false);
    expect([el.querySelectorAll(".colour-rows").length, el.querySelectorAll("select").length, el.querySelectorAll(".hl-picks .pick").length]).toEqual([0, 0, 10]);
  });
});
