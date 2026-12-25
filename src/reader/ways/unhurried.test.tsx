// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUnhurried } from "./unhurried";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, value = 0, sent: number[] = [], shown = 0, move: (v: number) => void;
/** How long the page is busy with one step. */
let busy = 0, lost = 0;
function Slider({ saves }: { saves: boolean }) {
  [shown, move] = useUnhurried(value, (v) => { sent.push(v); lost += busy; if (saves) { value = v; draw(saves); } });
  return null;
}
const draw = (saves = true) => root.render(<Slider saves={saves} />);
const go = (v: number) => act(() => move(v));
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** Drags for so many milliseconds, a step on every frame. */
const drag = (from: number, ms: number) => { for (let k = 0; k < ms / 16; k++) { go(from + k); wait(16); } };

beforeEach(() => {
  vi.useFakeTimers();
  value = busy = lost = 0; sent = [];
  const clock = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => clock() + lost);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => draw());
});
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("a slider that changes the page", () => {
  it("shows every step on the handle, and passes some of them on", () => {
    drag(1, 800);
    expect(shown).toBe(50);
    expect(sent.length).toBeGreaterThan(4);
    expect(sent.length).toBeLessThan(8);
    wait(200);
    expect(sent.at(-1)).toBe(50);
  });

  it("passes fewer on when the page needs long for each, so the handle stays smooth", () => {
    busy = 400;
    drag(1, 700);
    expect(sent).toEqual([1]);
    wait(200);
    expect(sent).toEqual([1, 44]);
    expect(shown).toBe(44);
  });

  it("shows the real value again when a step couldn’t be saved", () => {
    act(() => draw(false));
    go(7);
    expect([sent, shown]).toEqual([[7], 7]);
    wait(2100);
    expect(shown).toBe(0);
  });
});
