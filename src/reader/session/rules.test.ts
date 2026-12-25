// The plain rules: where to stop, when the time is up, what to offer someone coming back, and the words for it all.
import { describe, expect, it } from "vitest";
import { phrases, sentences } from "../../lib/sentences";
import type { Place } from "../../lib/search";
import type { Block, Units } from "../units";
import { sectionAhead } from "./look";
import { aBitMore, due, extend, nearlyUp, runSaid, startRun, stopSaid, type Run } from "./run";
import { clearPlace, endsAfter, eyesAt, goodStop, startAfter, startAgain } from "./stopping";
import { takeTurns } from "./turn";
import { questionsSaid, whatHelps } from "./comingBack";
import { dayNamed, inWords, LEVELS, minutesSaid, quoted, replyTo, roundWords, sumUp } from "./words";

const MIN = 60_000;
/** Units over a few lines of text: "# " begins a heading. (The real ones read them off the page.) */
function unitsOf(...lines: string[]): { units: Units; text: string } {
  let text = "";
  const blocks = lines.map((line, index): Block => {
    const heading = line.startsWith("# "), words = heading ? line.slice(2) : line, start = text.length;
    text += words;
    return { index, el: null as unknown as Element, start, end: text.length, heading };
  });
  const of = (b: Block): Place[] => sentences(text.slice(b.start, b.end)).map(([x, y]): Place => [x + b.start, y + b.start]);
  const units = {
    lang: "en", blocks, of, step: () => null, text: ([a, b]: Place) => text.slice(a, b), phrases,
    blockAt: (o: number) => blocks.find((b) => b.end > o) ?? blocks[blocks.length - 1] ?? null,
    at: (o: number) => blocks.flatMap(of).find((p) => p[1] > o) ?? null,
  } as unknown as Units;
  return { units, text };
}
const say = (n: number, s = "A few words that say very little. ") => s.repeat(n).trim();
/** Ten letters a second, about 120 words a minute. */
const SPEED = 0.01;

describe("a good place to stop", () => {
  const { units, text } = unitsOf(say(4), say(2), "# What helps", say(60), say(30), "# After that", say(3));
  const at = (s: string, from = 0) => text.indexOf(s, from);
  const helps = at("What helps"), after = at("After that");

  it("is the end of the section when that comes soon, whatever paragraph it is in", () => {
    const place = 20, ends = endsAfter(units, place);
    expect(goodStop(place, ends, SPEED)).toEqual({ at: helps, kind: "section" });
    expect(startAfter(units, { at: helps, kind: "section" })![0]).toBe(helps);
  });
  it("is the end of the paragraph when the section goes on", () => {
    const end = units.blocks[3].end, place = end - 400;
    expect(goodStop(place, endsAfter(units, place), SPEED)).toEqual({ at: end, kind: "paragraph" });
  });
  it("is the end of the sentence when even the paragraph goes on, never the middle of one", () => {
    const place = units.blocks[3].start + 10, stop = goodStop(place, endsAfter(units, place), SPEED);
    expect(stop.kind).toBe("sentence");
    expect(text[stop.at - 1]).toBe(".");
    expect(text.slice(...startAfter(units, stop)!)).toMatch(/^A few words/);
  });
  it("is right here in a heading, and the end of the text when that is near", () => {
    expect(goodStop(helps + 3, endsAfter(units, helps + 3), SPEED)).toEqual({ at: helps + 3, kind: "section" });
    expect(goodStop(after + 3, endsAfter(units, after + 3), SPEED)).toEqual({ at: text.length, kind: "end" });
    expect(startAfter(units, { at: text.length, kind: "end" })).toBeNull();
  });
  it("copes with one paragraph, and with nothing at all", () => {
    const one = unitsOf(say(200));
    expect(goodStop(5, endsAfter(one.units, 5), SPEED).kind).toBe("sentence");
    const none = unitsOf();
    expect(goodStop(0, endsAfter(none.units, 0), SPEED)).toEqual({ at: 0, kind: "end" });
    expect(startAgain(none.units, 0)).toBeNull();
  });
  it("begins again with the paragraph that was being read and its heading, or with the sentence when that is far back", () => {
    expect(startAgain(units, units.blocks[3].start + 100)![0]).toBe(helps);
    expect(startAgain(units, units.blocks[1].start + 40)![0]).toBe(units.blocks[1].start);
    const far = units.blocks[3].start + 900, place = startAgain(units, far)!;
    expect(place[0]).toBeLessThanOrEqual(far);
    expect(place[1]).toBeGreaterThan(far);
    expect(startAgain(units, text.length)).toBeNull();
  });
  it("goes back to where it was still clear: the last steady place, else where the sitting began", () => {
    const from = units.blocks[1].start, place = units.blocks[4].start + 50, steady = units.blocks[3].start + 200;
    expect(clearPlace(units, { steady, place, from })).toBe(units.blocks[3].start);
    expect(clearPlace(units, { steady: place - 5, place, from: from + 9 })).toBe(from);
    expect(clearPlace(units, { steady: null, place, from })).toBe(from);
  });
  it("works out how far the eyes are, but never past what is on screen", () => {
    expect(eyesAt({ top: 100, eyes: 300, bottom: 900, ms: 0, speed: SPEED })).toBe(300);
    expect(eyesAt({ top: 100, eyes: 300, bottom: 900, ms: 40_000, speed: SPEED })).toBe(500);
    expect(eyesAt({ top: 100, eyes: 300, bottom: 900, ms: 10 * MIN, speed: SPEED })).toBe(900);
  });
});

describe("a short session", () => {
  const { units, text } = unitsOf(say(100), say(60), "# What helps", say(100), say(100));
  const helps = text.indexOf("What helps");
  const run = (minutes: number, spent: number, more: Partial<Run> = {}): Run => ({ ...startRun(minutes, { from: 0, words: 0, now: 0 }), spent, ...more });

  it("has nothing to decide until the time is nearly up", () => {
    const r = run(5, 3 * MIN);
    expect(nearlyUp(r)).toBe(false);
    expect(due(r, units, 40, SPEED)).toBeNull();
    expect(r.stop).toBeNull();
    // The end of the text ends it at any time.
    expect(due(r, units, text.length, SPEED)).toEqual({ at: text.length, kind: "end" });
  });
  it("stops a little early where a section ends, rather than a minute into the next one", () => {
    const r = run(5, 4.3 * MIN);
    expect(due(r, units, helps - 100, SPEED)).toBeNull();
    expect(r.stop).toEqual({ at: helps, kind: "section" });
    expect(due(r, units, helps + 2, SPEED)).toEqual({ at: helps, kind: "section" });
    expect(stopSaid(r, r.stop!)).toBe("This section ends here. It’s a good place to stop.");
  });
  it("doesn’t stop early for a paragraph, and waits for its end once the time is up", () => {
    const r = run(5, 4.5 * MIN), end = units.blocks[0].end, near = end - 300;
    expect(due(r, units, near, SPEED)).toBeNull();
    expect(r.stop).toBeNull();
    r.spent = 5 * MIN;
    expect(due(r, units, near, SPEED)).toBeNull();
    expect(r.stop).toEqual({ at: end, kind: "paragraph" });
    expect(runSaid(r)).toBe("To the end of the paragraph");
    expect(due(r, units, end + 1, SPEED)).toEqual({ at: end, kind: "paragraph" });
    expect(stopSaid(r, r.stop!)).toBe("Five minutes. This is a good place to stop.");
  });
  it("finishes the sentence when nothing else ends soon", () => {
    const r = run(2, 2 * MIN), stop = (due(r, units, 40, SPEED), r.stop!);
    expect(stop.kind).toBe("sentence");
    expect(due(r, units, stop.at - 1, SPEED)).toBeNull();
    expect(due(r, units, stop.at, SPEED)).toEqual(stop);
  });
  it("waits less for a better place when someone has little time", () => {
    const near = units.blocks[0].end - 600; // a minute away
    const two = run(2, 2 * MIN), ten = run(10, 10 * MIN), more = run(10, 10 * MIN);
    expect([due(two, units, near, SPEED), due(ten, units, near, SPEED)]).toEqual([null, null]);
    expect([two.stop!.kind, ten.stop!.kind]).toEqual(["sentence", "paragraph"]);
    // The same after "2 more minutes" at the end of a long one.
    extend(more, 2); more.spent = more.total;
    due(more, units, near, SPEED);
    expect(more.stop!.kind).toBe("sentence");
  });
  it("doesn’t wait for ever for someone who reads slower, or whose page stands still", () => {
    const r = run(5, 5 * MIN), near = units.blocks[0].end - 300;
    due(r, units, near, SPEED);
    r.spent = 7.6 * MIN;
    expect(due(r, units, near, SPEED)).toBeNull();
    expect(r.stop!.kind).toBe("sentence");
    r.spent = 8.1 * MIN;
    expect(due(r, units, near, SPEED)).toEqual(r.stop);
  });
  it("goes to the end of a section when that was chosen, however long it takes", () => {
    const r = run(6, 20 * MIN, { until: helps });
    expect(due(r, units, helps - 20, SPEED)).toBeNull();
    const stop = due(r, units, helps, SPEED)!;
    expect(stop).toEqual({ at: helps, kind: "section" });
    expect(stopSaid(r, stop)).toBe("That’s the end of this section. A good place to stop.");
  });
  it("can be made longer: on top of what is left, or from now on when the time was up", () => {
    const r = run(5, 2 * MIN);
    extend(r, 5);
    expect(r.total).toBe(10 * MIN);
    const late = run(5, 6 * MIN, { phase: "offered", stop: { at: 9, kind: "paragraph" } });
    extend(late, 5);
    expect(late).toMatchObject({ total: 11 * MIN, phase: "on", stop: null });
    const part = run(6, 8 * MIN, { until: helps, phase: "offered" });
    extend(part, 5);
    expect(part).toMatchObject({ total: 13 * MIN, until: null });
    const paused = run(5, MIN, { phase: "paused" });
    extend(paused, 5);
    expect(paused.phase).toBe("paused");
    expect([aBitMore(run(2, 0)), aBitMore(run(10, 0))]).toEqual([2, 5]);
  });
  it("says how many minutes are left, never seconds", () => {
    expect([0, 1, 61, 239, 290].map((s) => runSaid(run(5, s * 1000)))).toEqual(["5 min left", "5 min left", "4 min left", "2 min left", "1 min left"]);
    expect(runSaid(run(5, MIN, { phase: "paused" }))).toBe("Paused");
    expect(runSaid(run(5, 5.2 * MIN, { phase: "over" }))).toBe("5 min done");
    expect(runSaid(run(6, MIN, { until: 99 }))).toBe("About 5 min left");
  });
});

describe("to the end of this section", () => {
  const el = {} as HTMLElement;
  const api = (...ends: [string, number][]) => ({ sections: () => ends.map(([title, end], i) => ({ title, start: i ? ends[i - 1][1] : 0, end, el: title ? el : null })) });
  it("says how long it takes at their own pace, and takes the next one when this is nearly over", () => {
    expect(sectionAhead(api(["One", 3600], ["Two", 9000]), 600, SPEED)).toEqual({ title: "One", end: 3600, minutes: 5, next: false, whole: false });
    expect(sectionAhead(api(["One", 3600], ["Two", 9000]), 3500, SPEED)).toEqual({ title: "Two", end: 9000, minutes: 9, next: true, whole: false });
  });
  it("is the rest of the text when there are no sections, and no choice at all when it is long or over", () => {
    expect(sectionAhead(api(["", 3000]), 0, SPEED)).toMatchObject({ whole: true, title: "", minutes: 5 });
    expect(sectionAhead(api(["", 300_000]), 0, SPEED)).toBeNull();
    expect(sectionAhead(api(["One", 3000]), 2990, SPEED)).toBeNull();
    expect(sectionAhead(api(["One", 3000]), 3000, SPEED)).toBeNull();
  });
});

describe("coming back", () => {
  const now = new Date(2026, 5, 20, 21, 0).getTime(), HOUR = 3_600_000;
  const back = (hours: number, more = {}) => whatHelps({ now, lastRead: now - hours * HOUR, progress: 0.4, done: false, due: 0, ...more });
  it("offers a recap after more than a day, with something read and something left", () => {
    expect(back(25)).toEqual(["recap"]);
    expect(back(23)).toEqual([]);
    expect(back(200, { progress: 0.04 })).toEqual([]);
    expect(back(200, { progress: 0.05 })).toEqual(["recap"]);
    expect(back(200, { done: true })).toEqual([]);
    expect(whatHelps({ now, lastRead: 0, progress: 0.4, done: false, due: 3 })).toEqual([]);
  });
  it("offers the questions after the recap, or alone on a new day, but only once a day", () => {
    expect(back(30, { due: 2 })).toEqual(["recap", "questions"]);
    expect(back(20, { due: 2 })).toEqual(["questions"]); // yesterday evening
    expect(back(3, { due: 2 })).toEqual([]);
    expect(back(100, { due: 2, done: true })).toEqual(["questions"]);
  });
  it("says how many questions and how long, unless there are a lot", () => {
    expect(questionsSaid(1)).toBe("1 question from last time, one minute.");
    expect(questionsSaid(2)).toBe("2 questions from last time, one minute.");
    expect(questionsSaid(6)).toBe("6 questions from last time, two minutes.");
    expect(questionsSaid(40)).toBe("A few questions from last time. Stop whenever you like.");
  });
});

describe("words", () => {
  it("sums up with round numbers, and leaves out what there was none of", () => {
    expect(sumUp({ ms: 8.2 * MIN, words: 1873, marks: 3 })).toBe("8 minutes, about 1,900 words, 3 highlights.");
    expect(sumUp({ ms: MIN, words: 212, marks: 1 })).toBe("1 minute, about 200 words, 1 highlight.");
    expect(sumUp({ ms: 20_000, words: 3, marks: 0 })).toBe("Less than a minute.");
    expect([4, 46, 512, 940, 1040].map(roundWords)).toEqual([0, 50, 500, 950, 1000]);
  });
  it("writes small numbers as words", () => {
    expect([1, 5, 10, 25].map(minutesSaid)).toEqual(["One minute", "Five minutes", "Ten minutes", "25 minutes"]);
    expect(inWords(3)).toBe("three");
  });
  it("puts words from the item in quotes, but not twice", () => {
    expect(quoted("Old Tomas said little.")).toBe("“Old Tomas said little.”");
    expect(quoted("“Who turned it out?” he asked.")).toBe("“Who turned it out?” he asked.");
  });
  it("has a kind word for every answer, and promises nothing that isn’t there", () => {
    const all = LEVELS.map((_, i) => replyTo(i + 1, true, true)), alone = LEVELS.map((_, i) => replyTo(i + 1, false, false));
    expect(new Set(all).size).toBe(3);
    expect(all[0]).toMatch(/^That’s fine\. .*more simply\?$/);
    expect(alone.join(" ")).not.toMatch(/\?|questions/);
    expect([...all, ...alone].every((line) => /^(That’s|Well read)/.test(line))).toBe(true);
  });
  it("names a day the way people do", () => {
    const now = new Date(2026, 11, 20, 15).getTime(), on = (d: Date) => dayNamed(d, now);
    expect(on(new Date(2026, 11, 21, 4))).toBe("tomorrow");
    expect(on(new Date(2026, 11, 24, 4))).toBe("around Thursday");
    expect(on(new Date(2027, 0, 3, 4))).toBe("around 3 January");
    expect(on(new Date(2027, 11, 3, 4))).toBe("around 3 December 2027");
  });
});

describe("two windows with the same item", () => {
  const settle = () => new Promise((ok) => setTimeout(ok, 30));
  it("only the one that was touched last counts, and the other one again when that is quiet", async () => {
    let now = 1000;
    const one = new EventTarget(), two = new EventTarget(), clock = () => now;
    const a = takeTurns("d", one as Window, clock), b = takeTurns("d", two as Window, clock), other = takeTurns("another item", new EventTarget() as Window, clock);
    now = 2000; one.dispatchEvent(new Event("wheel"));
    now = 3000; two.dispatchEvent(new Event("keydown"));
    a.take(); b.take(); other.take();
    await settle();
    expect([a.take(), b.take(), other.take()]).toEqual([false, true, true]);
    now = 4000; one.dispatchEvent(new Event("touchstart"));
    a.take(); b.take();
    await settle();
    expect([a.take(), b.take()]).toEqual([true, false]);
    // The first one is closed, or put down.
    await settle();
    now = 9000;
    expect(b.take()).toBe(true);
    a.stop(); b.stop(); other.stop();
  });
});
