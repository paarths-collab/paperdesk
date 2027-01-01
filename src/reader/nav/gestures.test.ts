import { describe, expect, it } from "vitest";
import { isSwipe, makeGestures, type Finger, type TouchStep } from "./gestures";

/** Plays touches by hand: each call says when it happens and where the finger is. */
function hand(width = 390) {
  const g = makeGestures({ width: () => width }), on = new Map<number, Finger>(), got: string[] = [];
  const tell = (type: TouchStep["type"], t: number, changed: Finger[]) => { const r = g.step({ type, t, fingers: [...on.values()], changed }); if (r) got.push(`${r.id} ${r.x},${r.y}`); };
  return {
    got,
    down: (t: number, x: number, y: number, id = 1) => { const f = { id, x, y }; on.set(id, f); tell("start", t, [f]); },
    move: (t: number, x: number, y: number, id = 1) => { const f = { id, x, y }; on.set(id, f); tell("move", t, [f]); },
    up: (t: number, id = 1) => { const f = on.get(id)!; on.delete(id); tell("end", t, [f]); },
    lost: (t: number) => { const all = [...on.values()]; on.clear(); tell("cancel", t, all); },
    tap(t: number, x: number, y: number, ms = 80) { this.down(t, x, y); this.up(t + ms); },
    swipe(t: number, from: [number, number], to: [number, number], ms = 200) {
      this.down(t, ...from);
      for (let i = 1; i <= 4; i++) this.move(t + (ms * i) / 5, from[0] + ((to[0] - from[0]) * i) / 4, from[1] + ((to[1] - from[1]) * i) / 4);
      this.up(t + ms);
    },
  };
}

describe("double tap", () => {
  it("is two quick taps at the same place", () => {
    const h = hand();
    h.tap(0, 200, 300); h.tap(200, 208, 306);
    expect(h.got).toEqual(["double-tap 208,306"]);
  });
  it("is not one tap, two slow ones, or two in different places", () => {
    const h = hand();
    h.tap(0, 200, 300);
    h.tap(900, 200, 300);
    h.tap(1100, 200, 400);
    expect(h.got).toEqual([]);
  });
  it("is not a press that selects words", () => {
    const h = hand();
    h.tap(0, 200, 300); h.tap(200, 200, 300, 500);
    h.tap(800, 200, 300);
    expect(h.got).toEqual([]);
  });
  it("counts once for three taps in a row", () => {
    const h = hand();
    h.tap(0, 200, 300); h.tap(200, 200, 300); h.tap(400, 200, 300);
    expect(h.got).toHaveLength(1);
  });
  it("is forgotten when the page scrolled in between", () => {
    const h = hand();
    h.tap(0, 200, 300);
    h.swipe(100, [200, 300], [204, 200], 100);
    h.tap(260, 200, 300);
    expect(h.got).toEqual([]);
  });
});

describe("a tap with two fingers", () => {
  it("is two fingers down and up together, wherever they are", () => {
    const h = hand();
    h.down(0, 100, 300, 1); h.down(60, 260, 320, 2); h.up(200, 2); h.up(230, 1);
    expect(h.got).toEqual(["two-finger-tap 180,310"]);
  });
  it("is not a pinch or a scroll with two fingers", () => {
    const h = hand();
    h.down(0, 100, 300, 1); h.down(40, 260, 320, 2); h.move(100, 80, 280, 1); h.move(100, 290, 340, 2); h.up(200, 1); h.up(220, 2);
    expect(h.got).toEqual([]);
  });
  it("is not a second finger that lands later, stays long, or a third one", () => {
    const late = hand(); late.down(0, 100, 300, 1); late.down(400, 260, 320, 2); late.up(450, 2); late.up(460, 1);
    const long = hand(); long.down(0, 100, 300, 1); long.down(40, 260, 320, 2); long.up(900, 2); long.up(910, 1);
    const three = hand(); three.down(0, 100, 300, 1); three.down(40, 200, 320, 2); three.down(60, 260, 320, 3); three.up(150, 1); three.up(160, 2); three.up(170, 3);
    expect([late.got, long.got, three.got]).toEqual([[], [], []]);
  });
  it("doesn’t make the next tap a double one", () => {
    const h = hand();
    h.down(0, 200, 300, 1); h.down(30, 260, 300, 2); h.up(120, 1); h.up(130, 2);
    h.tap(250, 260, 300);
    expect(h.got).toHaveLength(1);
  });
});

describe("swipes", () => {
  it("go left and right", () => {
    const h = hand();
    h.swipe(0, [300, 400], [180, 410]);
    h.swipe(1000, [100, 400], [220, 390]);
    expect(h.got).toEqual(["swipe-left 300,400", "swipe-right 100,400"]);
  });
  it("are clearly sideways, long enough and quick", () => {
    expect(isSwipe(-61, 10, 300)).toBe(true);
    expect(isSwipe(-59, 0, 300)).toBe(false);
    expect(isSwipe(100, 45, 300)).toBe(false);
    expect(isSwipe(70, 38, 300)).toBe(false);
    expect(isSwipe(200, 10, 600)).toBe(false);
  });
  it("never start at the edge of the screen, where the phone’s own swipe begins", () => {
    const h = hand();
    h.swipe(0, [20, 400], [200, 400]);
    h.swipe(1000, [372, 400], [180, 400]);
    h.swipe(2000, [25, 400], [200, 400]);
    expect(h.got).toEqual(["swipe-right 25,400"]);
  });
  it("don’t count when the browser took the touch over to scroll", () => {
    const h = hand();
    h.down(0, 300, 400); h.move(60, 260, 402); h.lost(80);
    expect(h.got).toEqual([]);
  });
  it("don’t count with a second finger on the screen", () => {
    const h = hand();
    h.down(0, 300, 400, 1); h.down(30, 200, 420, 2); h.move(100, 180, 400, 1); h.up(150, 1); h.up(160, 2);
    expect(h.got).toEqual([]);
  });
});
