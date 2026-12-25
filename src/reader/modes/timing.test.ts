import { describe, expect, it } from "vitest";
import { nextSpeed, SPEEDS, timeFor } from "./timing";

const PROSE = ["Everyone loses the thread now and then.", "You reach the bottom of a page and realise that nothing on it has stayed with you.", "The words went past your eyes, while your mind was somewhere else.", "This is not a failure of character."];

describe("how long the guide stays on something", () => {
  it("comes to about the chosen speed over a page of prose", () => {
    const words = PROSE.join(" ").split(" ").length, ms = PROSE.reduce((sum, s, i) => sum + timeFor(s, 230, { last: i === PROSE.length - 1 }), 0);
    expect(words / (ms / 60_000)).toBeGreaterThan(195);
    expect(words / (ms / 60_000)).toBeLessThan(260);
  });
  it("goes by the number of words, and gives long ones more", () => {
    expect(timeFor("one two three four", 230)).toBeGreaterThan(timeFor("one two", 230) * 1.7);
    expect(timeFor("extraordinary circumstances", 230)).toBeGreaterThan(timeFor("two men", 230) * 1.4);
    expect(timeFor("a few plain words", 460)).toBeCloseTo(timeFor("a few plain words", 230) / 2, -1);
  });
  it("rests a little at a comma, more at the end of a sentence, and most at a heading or the end of a paragraph", () => {
    const plain = timeFor("on the hill", 230), comma = timeFor("on the hill,", 230), stop = timeFor("on the hill.", 230);
    expect(comma).toBeGreaterThan(plain);
    expect(stop).toBeGreaterThan(comma);
    expect(timeFor("on the hill.”", 230)).toBe(stop);
    expect(timeFor("on the hill.", 230, { last: true })).toBeGreaterThan(stop);
    expect(timeFor("On the hill", 230, { heading: true })).toBeGreaterThan(comma);
  });
  it("knows the full stop of Hindi and counts words that have no spaces", () => {
    expect(timeFor("ध्यान रखो।", 230, { lang: "hi" })).toBeGreaterThan(timeFor("ध्यान रखो", 230, { lang: "hi" }));
    expect(timeFor("注意力像一盏聚光灯", 230, { lang: "zh" })).toBeGreaterThan(timeFor("注意", 230, { lang: "zh" }) * 1.7);
  });
  it("never flickers by", () => expect(timeFor("I", 900)).toBeGreaterThanOrEqual(200));
});

describe("faster and slower", () => {
  it("go to the next step, about a tenth at a time, and stop at the ends", () => {
    expect([nextSpeed(230, 1), nextSpeed(230, -1)]).toEqual([250, 200]);
    expect([nextSpeed(235, 1), nextSpeed(235, -1)]).toEqual([250, 230]);
    expect([nextSpeed(900, 1), nextSpeed(80, -1)]).toEqual([900, 80]);
    SPEEDS.slice(1).forEach((s, i) => expect(s / SPEEDS[i]).toBeLessThan(1.3));
  });
});
