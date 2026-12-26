// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
import { act, useState } from "react";
import * as deps from "../deps";
import type { Settings } from "../../lib/types";
import { byText, cleanup, click, render, SETTINGS } from "../test-utils";
import { ShortcutsSection } from "./ShortcutsSection";

/** What is saved now. The section shows it, as it does in the app. */
let now: Settings;
let change: (s: Settings) => void;
function Page() {
  const [settings, set] = useState(now);
  change = set;
  return <ShortcutsSection settings={settings} />;
}
async function open(own: Partial<Settings> = {}, hash = "#/settings?section=shortcuts") {
  now = { ...SETTINGS, ...own };
  location.hash = hash;
  vi.mocked(deps.setSettings).mockImplementation(async (patch) => { now = { ...now, ...patch }; change(now); return now; });
  return render(<Page />);
}
const row = (el: HTMLElement, name: string) => [...el.querySelectorAll<HTMLElement>(".sk-row")].find((r) => r.querySelector(".sk-name")!.textContent === name)!;
const key = (el: HTMLElement, name: string) => row(el, name).querySelector<HTMLElement>(".sk-key")!;
const press = (el: HTMLElement, k: string, held: KeyboardEventInit = {}) => act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...held })); });
async function record(el: HTMLElement, name: string, k: string, held?: KeyboardEventInit) {
  await click(key(el, name));
  await press(key(el, name), k, held);
}

beforeEach(() => { document.body.innerHTML = ""; });
afterEach(() => { cleanup(); vi.resetAllMocks(); location.hash = ""; });

describe("Settings → Shortcuts", () => {
  it("is folded away until it is asked for", async () => {
    const el = await open({}, "#/settings?section=reading");
    expect(el.querySelectorAll(".sk-row, select")).toHaveLength(0);
    expect([...el.querySelectorAll("summary")].map((s) => s.textContent)).toEqual(["Keyboard shortcuts", "Touch gestures"]);
    cleanup();
    expect(key(await open(), "Next section").textContent).toBe("Shift + J");
  });

  it("switches the number keys off and on again", async () => {
    const el = await open(), name = "Highlight in one of your colours, keys 1 to 6";
    const flip = () => click(row(el, name).querySelector<HTMLElement>(".switch")!);
    await flip();
    expect(now.keys).toEqual({ digits: "" });
    await flip();
    expect(now.keys).toEqual({});
  });

  it("gives a command the next key that is pressed", async () => {
    const el = await open();
    await record(el, "Next section", "n");
    expect(now.keys).toEqual({ "next-section": "n" });
    expect(key(el, "Next section").textContent).toBe("N");
    expect(document.activeElement).toBe(key(el, "Next section"));
  });

  it("waits for the key itself while Shift or Ctrl is held", async () => {
    const el = await open();
    await click(key(el, "Contents"));
    await press(key(el, "Contents"), "Shift", { shiftKey: true });
    expect(key(el, "Contents").textContent).toBe("Press a key…");
    await press(key(el, "Contents"), "C", { shiftKey: true });
    expect(now.keys).toEqual({ contents: "shift+c" });
  });

  it("changes nothing with Esc, takes the key away with Backspace, and lets Tab go on", async () => {
    const el = await open();
    await record(el, "Contents", "Escape");
    expect(deps.setSettings).not.toHaveBeenCalled();
    await record(el, "Contents", "Tab");
    expect(key(el, "Contents").textContent).toBe("C");
    expect(deps.setSettings).not.toHaveBeenCalled();
    await record(el, "Contents", "Backspace");
    expect(now.keys).toEqual({ contents: "" });
    expect(key(el, "Contents").textContent).toBe("No key");
  });

  it("refuses keys the browser needs, says why and goes on listening", async () => {
    const el = await open();
    await record(el, "Contents", "ArrowDown");
    expect(row(el, "Contents").textContent).toContain("“↓” is needed for moving around the page. Try a letter.");
    await press(key(el, "Contents"), "t", { ctrlKey: true });
    expect(row(el, "Contents").textContent).toContain("“Ctrl + T” belongs to your browser.");
    expect(deps.setSettings).not.toHaveBeenCalled();
    await press(key(el, "Contents"), "v");
    expect(now.keys).toEqual({ contents: "v" });
  });

  it("warns when the key means something else, and swaps the two", async () => {
    const el = await open();
    await record(el, "Contents", "j");
    expect(row(el, "Contents").textContent).toContain("J already means “Next sentence or phrase”.");
    expect(deps.setSettings).not.toHaveBeenCalled();
    await click(byText(el, "button", "Swap the two keys"));
    expect(now.keys).toEqual({ contents: "j", next: "c" });
    expect(key(el, "Next sentence or phrase").textContent).toBe("C");
  });

  it("says that the other one loses its key when there is nothing to swap with, and can be called off", async () => {
    const el = await open();
    await record(el, "Speed reading", "j");
    expect(row(el, "Speed reading").textContent).toContain("That one would have no key then.");
    await click(byText(el, "button", "Cancel"));
    expect(key(el, "Speed reading").textContent).toBe("No key");
    await record(el, "Speed reading", "j");
    await click(byText(el, "button", "Choose another"));
    await press(key(el, "Speed reading"), "v");
    expect(now.keys).toEqual({ speed: "v" });
  });

  it("lets a key for selected words be the same as one without a selection", async () => {
    const el = await open();
    await record(el, "Explain the selected words", "c");
    expect(now.keys).toEqual({ explain: "c" });
  });

  it("goes back to the usual key, for one or for all, and all can be undone", async () => {
    const own = { contents: "j", next: "c", bookmark: "v" };
    const el = await open({ keys: own });
    await click(byText(row(el, "Bookmark this place"), "button", "Back to B"));
    expect(now.keys).toEqual({ contents: "j", next: "c" });
    await click(byText(row(el, "Contents"), "button", "Back to C"));
    expect(now.keys).toEqual({});
    cleanup();
    const again = await open({ keys: own });
    await click(byText(again, "button", "Put all back to usual"));
    expect(now.keys).toEqual({});
    await click(byText(again, "button", "Undo"));
    expect(now.keys).toEqual(own);
  });

  it("changes what a gesture does, and saves only what differs", async () => {
    const el = await open();
    const fold = byText(el, "summary", "Touch gestures")!.closest("details")!;
    await act(async () => { fold.open = true; fold.dispatchEvent(new Event("toggle")); });
    const pick = async (name: string, value: string) => {
      const s = el.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
      await act(async () => { s.value = value; s.dispatchEvent(new Event("change", { bubbles: true })); });
      return s;
    };
    const swipe = el.querySelector<HTMLSelectElement>('select[aria-label="Swipe left"]')!;
    expect(swipe.value).toBe("next");
    expect([...swipe.options].map((o) => o.textContent)).toContain("Bookmark this place");
    expect([...swipe.options].map((o) => o.textContent)).not.toContain("Side panel");
    await pick("Double tap", "bookmark");
    expect(now.gestures).toEqual({ "double-tap": "bookmark" });
    await pick("Swipe left", "");
    expect(now.gestures).toEqual({ "double-tap": "bookmark", "swipe-left": "" });
    await pick("Double tap", "mark");
    expect(now.gestures).toEqual({ "swipe-left": "" });
  });
});
