import { beforeEach, describe, expect, it } from "vitest";
import type { Place } from "../../lib/search";
import { makeFollow, type Follow, type Lines } from "./follow";

/** A page of 100 lines of 30 pixels in a window that shows 600 of them, from 60 to 660. Word n stands on line n. */
const LINE = 30, VIEW: Lines = { top: 60, bottom: 660 };
let y = 0, busy = false, moves: number[] = [], told: (string | null)[] = [], follow: Follow;
const lineAt = (n: number) => ({ top: VIEW.top + n * LINE - y, bottom: VIEW.top + (n + 1) * LINE - y });
const word = (line: number): Place => [line, line + 1];
/** The line it stands on in the window, counted from the first one in view (there are 20). */
const shown = (line: number) => (lineAt(line).top - VIEW.top) / LINE;
const scroll = (to: number) => { const by = to * LINE - y; y = to * LINE; follow.scrolled(by); };

beforeEach(() => {
  y = 0; busy = false; moves = []; told = [];
  follow = makeFollow({
    view: () => VIEW, busy: () => busy,
    lines: ([a, b]) => ({ top: lineAt(a).top, bottom: lineAt(b - 1).bottom }),
    bring: ([a], to) => { y += lineAt(a).top - to; moves.push(a); },
  }, () => told.push(follow.away));
});

describe("the page goes along with the voice", () => {
  it("stands still while the line is in sight, then moves on by a few lines at once", () => {
    for (let n = 0; n < 60; n++) follow.heard(word(n));
    // From two thirds back to one third: once every six lines, not at every line.
    expect(moves.slice(0, 3)).toEqual([13, 19, 25]);
    expect(moves.length).toBeLessThan(10);
    expect(shown(59)).toBeLessThanOrEqual(13);
    expect(told).toEqual([]);
  });

  it("shows a long passage from its beginning, and as much of it as fits", () => {
    follow.heard([12, 30]);
    expect(moves).toEqual([12]);
    expect(shown(12)).toBeLessThan(2);
    follow.heard([31, 34]);
    expect(Math.round(shown(31))).toBe(7);
  });

  it("goes back up with a step back", () => {
    y = 40 * LINE;
    follow.heard(word(45));
    follow.heard(word(38));
    expect(Math.round(shown(38))).toBe(7);
    expect(follow.away).toBeNull();
  });
});

describe("someone who scrolls is left in peace", () => {
  it("stays where they scrolled to, says where the voice is, and goes back when asked", () => {
    follow.heard(word(5));
    scroll(30);
    expect(follow.away).toBe("up");
    for (let n = 6; n < 20; n++) follow.heard(word(n));
    expect(moves).toEqual([]);
    follow.back();
    expect(follow.away).toBeNull();
    expect(Math.round(shown(19))).toBe(7);
    follow.heard(word(33));
    expect(Math.round(shown(33))).toBe(7);
  });

  it("follows again when they scroll back to the voice themselves", () => {
    y = 30 * LINE;
    follow.heard(word(40));
    scroll(0);
    expect(follow.away).toBe("down");
    scroll(22);
    expect(follow.away).toBeNull();
    follow.heard(word(41));
    expect(Math.round(shown(41))).toBe(7);
  });

  it("follows again when the voice comes to where they are looking", () => {
    follow.heard(word(5));
    scroll(20);
    expect(follow.away).toBe("up");
    follow.heard(word(19));
    expect(follow.away).toBe("up");
    follow.heard(word(20));
    expect(follow.away).toBeNull();
    expect(moves).toEqual([]);
  });

  it("doesn't chase the voice right after a look at the lines above", () => {
    y = 20 * LINE;
    follow.heard(word(30));
    scroll(14); // the voice's line is now the 17th of 20
    expect(follow.away).toBeNull();
    follow.heard(word(31)); follow.heard(word(33));
    expect(moves).toEqual([]);
    follow.heard(word(34));
    expect(follow.away).toBe("down");
    // A nudge of a line or two is nothing.
    follow.back();
    const before = moves.length;
    y = 25 * LINE;
    follow.heard(word(37));
    scroll(24);
    follow.heard(word(38));
    expect(moves.length).toBe(before + 1);
  });

  it("doesn't move the page under a selection, a finger or a note", () => {
    follow.heard(word(5));
    busy = true;
    follow.heard(word(15));
    expect(moves).toEqual([]);
    expect(follow.away).toBeNull();
    follow.heard(word(22));
    expect(follow.away).toBe("down");
    busy = false;
    follow.heard(word(23));
    expect(moves).toEqual([]);
  });

  it("goes with the voice again when Listen is pressed", () => {
    follow.heard(word(5));
    scroll(40);
    expect(follow.away).toBe("up");
    follow.begin();
    follow.heard(word(50));
    expect(follow.away).toBeNull();
  });
});
