// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_COMFORT, mergeComfort } from "../../lib/reading";
import type { Comfort } from "../../lib/types";
import { VIEW_FONTS } from "../appearance";
import { FONT_STACKS } from "../typefaces";
import { FontChoice, Spacing, type Draw } from "./Comfort";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let box: HTMLElement, root: Root;
beforeEach(() => { vi.useFakeTimers(); box = document.body.appendChild(document.createElement("div")); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); vi.useRealTimers(); });

const DRAW: Draw = {
  slide: (name, words, input) => <div key={name}><span>{words}</span>{input}</div>,
  pick: (name, value, options, onPick) => <div key={name} role="group" aria-label={name}>{options.map(([v, label]) => <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{label}</button>)}</div>,
};
/** Moves a slider the way React notices. */
const slide = (name: string, value: number) => act(() => {
  const el = box.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(value));
  el.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("typefaces", () => {
  it("show each name in its own letters, the easier ones under a heading of their own", () => {
    const pick = vi.fn();
    act(() => root.render(<FontChoice fonts={VIEW_FONTS.pocket} value="lexend" onPick={pick} />));
    const [usual, easier] = [...box.querySelectorAll("[role=group]")];
    expect([...usual.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Spectral", "Source Serif", "Literata", "Inter"]);
    expect([...easier.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Atkinson Hyperlegible", "Lexend", "OpenDyslexic"]);
    expect(document.getElementById(easier.getAttribute("aria-labelledby")!)!.textContent).toBe("Easier for some readers");
    expect(easier.querySelector<HTMLElement>('[aria-pressed="true"]')!.style.fontFamily).toContain("Lexend Variable");
    act(() => usual.querySelectorAll("button")[1].click());
    expect(pick).toHaveBeenCalledWith("sourceserif");
  });

  it("are asked for by the names the looks use, so a name shows the letters the text gets", () => {
    const css = ["../pocket.css", "../studio.css", "../reader.css"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    for (const [id] of [...VIEW_FONTS.pocket, ...VIEW_FONTS.studio]) {
      const rules = [...css.matchAll(new RegExp(`\\[data-font="${id}"\\]\\{--read-font:([^}]+)\\}`, "g"))];
      expect(rules.length, id).toBeGreaterThan(0);
      for (const [, stack] of rules) expect(FONT_STACKS[id], id).toContain(stack.split(",")[0]);
    }
  });
});

describe("spacing", () => {
  const sent: Comfort[] = [];
  function Page({ first = DEFAULT_COMFORT }: { first?: Comfort }) {
    return <Spacing comfort={sent.at(-1) ?? first} onChange={(c) => { sent.push(c); act(() => root.render(<Page first={first} />)); }} draw={DRAW} />;
  }
  beforeEach(() => { sent.length = 0; });

  it("says in words how much more room there is", () => {
    act(() => root.render(<Page first={{ ...DEFAULT_COMFORT, letter: 0.03, word: 0.4 }} />));
    expect([...box.querySelectorAll("input")].map((i) => i.getAttribute("aria-valuetext"))).toEqual(["A little more", "A lot more"]);
  });

  it("goes as far as the settings can be saved, and no further", () => {
    act(() => root.render(<Page />));
    const [letter, word] = [...box.querySelectorAll("input")].map((i) => +i.max);
    expect(mergeComfort(DEFAULT_COMFORT, { letter, word })).toMatchObject({ letter, word });
    expect(mergeComfort(DEFAULT_COMFORT, { letter: 9, word: 9 })).toMatchObject({ letter, word });
  });

  it("moves the handle at once, and the page ends on the last value", () => {
    act(() => root.render(<Page />));
    for (const v of [0.02, 0.04, 0.06, 0.08]) slide("Word spacing", v);
    expect(sent.map((c) => c.word)).toEqual([0.02]);
    expect(box.querySelectorAll("input")[1].value).toBe("0.08");
    act(() => { vi.advanceTimersByTime(200); });
    expect(sent.map((c) => c.word)).toEqual([0.02, 0.08]);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(sent).toHaveLength(2);
  });

  it("doesn't lose the last move when it is closed in the middle of one", () => {
    act(() => root.render(<Page />));
    slide("Letter spacing", 0.01); slide("Letter spacing", 0.05);
    act(() => root.render(null));
    expect(sent.at(-1)).toEqual({ ...DEFAULT_COMFORT, letter: 0.05 });
  });

  it("goes back to the usual, and leaves the contrast alone", () => {
    act(() => root.render(<Page first={{ letter: 0.03, word: 0.12, para: "loose", contrast: "soft" }} />));
    const back = [...box.querySelectorAll("button")].find((b) => b.textContent === "Back to usual spacing")!;
    back.focus();
    act(() => back.click());
    expect(sent).toEqual([{ ...DEFAULT_COMFORT, contrast: "soft" }]);
    expect(box.textContent).not.toContain("Back to usual spacing");
    expect(document.activeElement).toBe(box.querySelector("input"));
  });
});
