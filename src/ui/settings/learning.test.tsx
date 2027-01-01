// @vitest-environment jsdom
// Settings → Learning: each choice is saved whole, and what was set in another way isn't lost by looking at it.
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import type { Settings } from "../../lib/types";
import * as deps from "../deps";
import { byText, cleanup, click, render, SETTINGS } from "../test-utils";
import { LearningSection } from "./LearningSection";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const show = (over: Partial<Settings> = {}) => render(<LearningSection settings={{ ...SETTINGS, ...over }} />);
const select = (el: Element, name: string) => el.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
async function pick(s: HTMLSelectElement, value: string) {
  s.value = value;
  await act(async () => { s.dispatchEvent(new Event("change", { bubbles: true })); });
}
const recall = { plan: "fixed", questions: false, perDay: 20 } as const;

describe("the learning settings", () => {
  it("shows what is set", async () => {
    const el = await show();
    expect(byText(el, "button", "After 1, 3, 7 and 30 days")!.getAttribute("aria-pressed")).toBe("true");
    expect([select(el, "Most flashcards a day").value, select(el, "Daily reading goal").value]).toEqual(["20", "15"]);
    expect(el.querySelector('[aria-label="A question after each section"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(el.querySelector("section")!.id).toBe("learning");
  });

  it("saves each choice next to the others", async () => {
    const el = await show();
    await click(byText(el, "button", "Adapt to me"));
    expect(deps.setSettings).toHaveBeenLastCalledWith({ recall: { ...recall, plan: "adaptive" } });
    await click(el.querySelector(".switch"));
    expect(deps.setSettings).toHaveBeenLastCalledWith({ recall: { ...recall, questions: true } });
    await pick(select(el, "Most flashcards a day"), "10");
    expect(deps.setSettings).toHaveBeenLastCalledWith({ recall: { ...recall, perDay: 10 } });
    await pick(select(el, "Daily reading goal"), "0");
    expect(deps.setSettings).toHaveBeenLastCalledWith({ goal: { minutes: 0 } });
    expect(deps.setSettings).toHaveBeenCalledTimes(4);
  });

  it("explains the plan that is picked", async () => {
    expect((await show()).textContent).toContain("The same waits for every flashcard.");
    cleanup();
    expect((await show({ recall: { ...recall, plan: "adaptive" } })).textContent).toContain("Flashcards you know well wait longer.");
  });

  it("keeps an unusual number in the list, in its place", async () => {
    const el = await show({ recall: { ...recall, perDay: 25 }, goal: { minutes: 1 } });
    expect([...select(el, "Most flashcards a day").options].map((o) => o.text)).toEqual(["5 flashcards", "10 flashcards", "20 flashcards", "25 flashcards", "30 flashcards", "50 flashcards", "100 flashcards"]);
    expect([...select(el, "Daily reading goal").options].map((o) => o.text).slice(0, 3)).toEqual(["No goal", "1 minute", "5 minutes"]);
    expect([select(el, "Most flashcards a day").value, select(el, "Daily reading goal").value]).toEqual(["25", "1"]);
    expect(deps.setSettings).not.toHaveBeenCalled();
  });
});
