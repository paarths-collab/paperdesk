// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { hermesConfigured } from "../../lib/hermes";
import { readHermesMemory, recordHermesFeedback, saveHermesMemory } from "../../lib/hermesMemory";
import { byText, cleanup, click, flush, render, SETTINGS, type as typeText } from "../test-utils";
import { HermesSettings } from "./HermesSettings";

vi.mock("../../lib/hermes", () => ({ hermesConfigured: vi.fn() }));
const configured = vi.mocked(hermesConfigured);
beforeEach(async () => { await db().meta.clear(); configured.mockReset().mockResolvedValue(true); });
afterEach(() => { cleanup(); setCurrentUser(null); });
const labelled = (el: HTMLElement, name: string) => el.querySelector(`[aria-label="${name}"]`);
async function show(over = {}) {
  const el = await render(<HermesSettings settings={{ ...SETTINGS, ai: { ...SETTINGS.ai, ...over } }} />);
  expect(configured).not.toHaveBeenCalled();
  await click(el.querySelector("summary"));
  return el;
}

describe("Hermes in Learning", () => {
  it("checks configuration only when opened and keeps both switches off until requested", async () => {
    const el = await show();
    expect(configured).toHaveBeenCalledOnce();
    expect(el.textContent).toContain("personal Hermes server");
    expect(labelled(el, "Use Hermes")?.getAttribute("aria-pressed")).toBe("false");
    expect(labelled(el, "Offer Hermes after sections")).toBeNull();
    await click(labelled(el, "Use Hermes"));
    expect(labelled(el, "Offer Hermes after sections")?.getAttribute("aria-pressed")).toBe("false");
    await click(labelled(el, "Offer Hermes after sections"));
    expect(await readHermesMemory()).toMatchObject({ enabled: true, prompts: true });
    await click(labelled(el, "Use Hermes"));
    expect(await readHermesMemory()).toMatchObject({ enabled: false, prompts: false });
  });

  it("explains a missing server and offers to check again", async () => {
    configured.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce(false);
    const el = await show();
    expect(el.textContent).toContain("Couldn’t check");
    await click(byText(el, "button", "Check again"));
    expect(el.textContent).toContain("HERMES_BASE_URL");
    expect(labelled(el, "Use Hermes")).toBeNull();
    await click(byText(el, "button", "Check again"));
    expect(labelled(el, "Use Hermes")).toBeTruthy();
    expect((await readHermesMemory()).enabled).toBe(false);
  });

  it("respects AI off, while letting someone erase a previously saved profile", async () => {
    await saveHermesMemory({ profile: "Prefer examples." });
    const el = await show({ enabled: false });
    expect(configured).not.toHaveBeenCalled();
    expect(labelled(el, "Use Hermes")).toBeNull();
    expect(el.querySelector('a[href="#/settings?section=ai"]')).toBeTruthy();
    await click(byText(el, "button", "Forget Hermes"));
    expect((await readHermesMemory()).profile).toBeTruthy();
    await click(byText(el, "button", "Turn off and forget"));
    expect((await readHermesMemory()).profile).toBe("");
  });

  it("lets the reader inspect and edit memory, while hiding prompts for selection-only sharing", async () => {
    await saveHermesMemory({ enabled: true });
    await recordHermesFeedback("action", "too-long");
    const el = await show({ share: "passage" });
    expect(labelled(el, "Offer Hermes after sections")).toBeNull();
    expect(el.textContent).toContain("My selection");
    expect(el.textContent).toContain("five minutes");
    await typeText(el.querySelector("textarea"), "Code examples, please.");
    await click(byText(el, "button", "Save profile"));
    await click(byText(el, "button", "Flashcards"));
    await click(byText(el, "button", "Clear ratings"));
    expect(await readHermesMemory()).toMatchObject({ profile: "Code examples, please.", preference: "card", feedback: [] });
    expect(el.textContent).toContain("No ratings yet");
    await typeText(el.querySelector("textarea"), "Unsaved");
    await act(async () => { setCurrentUser("another-reader"); });
    await flush();
    expect(el.querySelector("textarea")).toBeNull();
    expect(labelled(el, "Use Hermes")?.getAttribute("aria-pressed")).toBe("false");
  });
});

it("never shares patterns by default, and removes remembered permissions when sharing changes", async () => {
  const el = await show();
  await click(labelled(el, "Use Hermes"));
  await click(labelled(el, "Learn from study history"));
  expect(await readHermesMemory()).toMatchObject({ learn: true, shareLearning: false });
  await act(async () => { await db().meta.put({ key: "hermes:allow:some-book", value: {} }); });
  await flush();
  expect(el.textContent).toContain("Stop coaching");
  await click(labelled(el, "Share study patterns"));
  expect(await readHermesMemory()).toMatchObject({ shareLearning: true });
  expect(await db().meta.get("hermes:allow:some-book")).toBeUndefined();
  await click(labelled(el, "Learn from study history"));
  expect(await readHermesMemory()).toMatchObject({ learn: false, shareLearning: false });
  expect(labelled(el, "Share study patterns")).toBeNull();
});
