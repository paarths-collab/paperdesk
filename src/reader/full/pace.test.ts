// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { flashesOf, holdFor, makePlayer, nextSpeed, stepMs, usualWeight, weigh, type Clock, type Player } from "./pace";
import { stepsOf, type Steps } from "./steps";

let api: KitApi | null = null;
beforeEach(installDomStubs);
afterEach(() => { api?.destroy(); api = null; });
function open(html: string): Steps {
  document.body.innerHTML = `<article lang="en">${html}</article>`;
  api = create({ root: document.querySelector("article")!, docId: "d" });
  return stepsOf(api);
}
/** A clock moved by hand. Its timers come `late` milliseconds after they should, as on a busy phone. */
function fakeClock(late = 0) {
  let t = 0, id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = { now: () => t, set: (fn, ms) => { timers.set(++id, { at: t + ms + late, fn }); return id; }, clear: (x) => { timers.delete(x); } };
  /** Lets time pass, until `ms` later or until nothing is waiting. */
  const pass = (ms = Infinity) => {
    const end = t + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]); t = next[1].at; next[1].fn();
    }
    if (ms !== Infinity) t = end;
  };
  return { clock, pass, waiting: () => timers.size };
}
const SENTENCES = ["It was a bright cold day in the north, and the streets were nearly empty.", "People walked home early.", "In 1984 there were 3,200 of them; now there are fewer.", "Why?", "Nobody knows, but several extraordinary explanations have been suggested over the years."];
const story = (paragraphs: number) => Array.from({ length: paragraphs }, (_, i) => `<p>${SENTENCES.join(" ")}</p>${i % 6 === 5 ? "<h2>Another part</h2>" : ""}`).join("");
const player = (steps: Steps, clock: Clock, o: { at?: number; wpm?: number; size?: number } = {}, onChange = () => {}): Player => makePlayer(steps, api!.text(), { at: 0, wpm: 300, size: 1, onChange, clock, ...o });
const shown = (p: Player) => p.now && api!.text().slice(...p.now.place);

describe("how long words stay", () => {
  it("is longer for long words, numbers and before a pause", () => {
    expect(weigh("the")).toBeLessThan(weigh("extraordinary"));
    expect(weigh("many")).toBeLessThan(weigh("1984"));
    expect(weigh("north")).toBeLessThan(weigh("north,"));
    expect(weigh("years,”")).toBe(weigh("years,"));
    const steps = open("<h2>One two</h2><p>One two. One two.</p>"), all = [steps.at(0)!, steps.at(8)!, steps.after(steps.at(8)!)!].map((s) => flashesOf(steps, api!.text(), s, 1));
    expect(all.map((list) => list.length)).toEqual([1, 2, 2]); // a heading comes as a whole
    expect(all[1][0].weight).toBeLessThan(all[1][1].weight); // the end of a sentence
    expect(all[1][1].weight).toBeLessThan(all[2][1].weight); // the end of a paragraph
  });
  it("gives a picture time to be looked at, and one sentence time to be read", () => {
    const steps = open(`<p>${SENTENCES.join(" ")}</p><p>Yes.</p>`), text = api!.text(), first = steps.at(0)!;
    expect(holdFor(0, 300)).toBe(3000);
    expect(holdFor(23, 900)).toBe(9000);
    expect(holdFor(5000, 300)).toBe(20_000);
    expect(stepMs(steps, text, first, 230)).toBeGreaterThan(3000);
    expect(stepMs(steps, text, first, 230) / stepMs(steps, text, first, 460)).toBeCloseTo(2, 5);
    expect(stepMs(steps, text, steps.at(text.length)!, 900)).toBe(900); // even one short word
  });
});

describe("words one after another", () => {
  it.each([[300, 1, 0], [300, 1, 7], [230, 2, 0], [600, 3, 12], [900, 1, 9]])("come at %i a minute, %i at a time, with timers %i ms late", (wpm, size, late) => {
    const steps = open(story(60)), { clock, pass } = fakeClock(late), p = player(steps, clock, { wpm, size });
    p.play();
    pass(4 * 60_000);
    // The slow first words and the pauses are in it.
    expect(p.real).toBeGreaterThan(wpm * 0.96);
    expect(p.real).toBeLessThan(wpm * 1.04);
  });
  it("say how fast it really was once there is enough to tell, and start counting again at another speed", () => {
    const steps = open(story(30)), { clock, pass } = fakeClock(), p = player(steps, clock);
    p.play(); pass(5000);
    expect(p.real).toBe(0);
    pass(60_000);
    expect(p.real).toBeGreaterThan(250);
    p.set({ wpm: 500 });
    expect(p.real).toBe(0);
  });
  it("ease in: the first ones stay longer", () => {
    const steps = open(`<p>${"word ".repeat(400)}</p>`), { clock } = fakeClock(), at: number[] = [];
    let t = 0;
    const p = player(steps, { ...clock, now: () => t, set: (fn, ms) => { at.push(ms); t += ms; if (at.length < 40) queue.push(fn); return 0; } });
    const queue: (() => void)[] = [];
    p.play();
    while (queue.length) queue.shift()!();
    expect(at[0]).toBeGreaterThan(at[8]);
    expect(at[0] / at[30]).toBeCloseTo(1.8, 1);
    expect(at[13]).toBeCloseTo(at[30], 5);
  });
  it("don’t rush to catch up after the page was held up", () => {
    const steps = open(story(10)), { clock, pass } = fakeClock();
    let t = 0;
    const slow: Clock = { ...clock, now: () => clock.now() + t }, p = player(steps, slow);
    p.play(); pass(3000);
    const before = p.now!.place[0];
    t = 5000; // the page did nothing for five seconds
    pass(1000);
    const words = api!.text().slice(before, p.now!.place[0]).split(/\s+/).length;
    expect(words).toBeLessThan(9);
  });
  it("stop when paused, go on from the same word, and end at the end", () => {
    const steps = open("<p>One two three.</p><p>Four five.</p>"), { clock, pass, waiting } = fakeClock();
    let changes = 0;
    const p = player(steps, clock, {}, () => { changes++; });
    expect([shown(p), p.playing, changes]).toEqual(["One", false, 0]);
    p.play(); pass(500);
    const word = shown(p);
    p.pause();
    expect([p.playing, waiting()]).toEqual([false, 0]);
    pass(9000);
    expect(shown(p)).toBe(word);
    p.play(); pass();
    expect([p.now, p.playing, waiting()]).toEqual([null, false, 0]);
    p.play();
    expect(p.playing).toBe(false); // nothing left to play
    p.sentence(-1);
    expect(shown(p)).toBe("Four");
  });
  it("go a sentence on or back, and to any place", () => {
    const steps = open("<p>One two three four. Five six. Seven eight.</p>"), { clock } = fakeClock(), p = player(steps, clock), text = api!.text();
    p.sentence(1);
    expect(shown(p)).toBe("Five");
    p.sentence(-1);
    expect(shown(p)).toBe("One");
    p.to(text.indexOf("four"));
    p.sentence(-1); // well into it: back to its start
    expect(shown(p)).toBe("One");
    p.sentence(-1); // nothing before it
    expect(shown(p)).toBe("One");
    p.to(text.indexOf("six")); p.set({ size: 3 });
    expect(shown(p)).toBe("Five six.");
    p.to(9999);
    expect(shown(p)).toBe("Seven eight.");
  });
  it("say when a word goes on in the next moment, and only then", () => {
    const steps = open("<p>Rechtsschutzversicherungsgesellschaften prüfen das, siehe https://example.org/recht.</p>"), all = flashesOf(steps, api!.text(), steps.at(0)!, 1, 22);
    expect(all.map((f) => api!.text().slice(...f.place) + (f.cut ? "-" : ""))).toEqual(["Rechtsschutzversiche-", "rungsgesellschaften", "prüfen", "das,", "siehe", "https://", "example.org/recht."]);
  });
  it("keep a word of its own where only a line break stands", () => {
    const steps = open("<p>more lovely<br>and more</p>"), p = player(steps, fakeClock().clock, { size: 3 });
    expect(steps.say(p.now!.step, p.now!.place)).toBe("more lovely and");
  });
  it("wait at a picture, which doesn’t count as reading speed", () => {
    const steps = open(`${story(8)}<figure><img src="data:image/png;base64,iVBORw0KGgo=" alt=""></figure>${story(1)}`), { clock, pass } = fakeClock();
    const picture = steps.stops.find((s) => s.kind === "picture")!, p = player(steps, clock, { at: picture.start - 60 });
    p.play(); 
    while (p.now!.step.stop.kind !== "picture") pass(50);
    pass(2900);
    expect(p.now!.step.stop.kind).toBe("picture");
    pass(200);
    expect(p.now!.step.stop.kind).toBe("text");
  });
});

it("the pauses are shared among the words around them", () => {
  const steps = open(story(20)), text = api!.text(), from = flashesOf(steps, text, steps.at(0)!, 1)[0];
  let weight = 0, words = 0;
  for (let s = steps.at(0), n = 0; s && n < 105; s = steps.after(s), n++) for (const f of flashesOf(steps, text, s, 1)) { weight += f.weight; words += f.words; }
  expect(usualWeight(steps, text, from, 1)).toBeCloseTo(weight / words, 1);
});

it("the speed changes in steps that can be felt, between 80 and 900", () => {
  expect([80, 230, 237, 190, 200, 490, 500, 880, 900].map((w) => nextSpeed(w, 1))).toEqual([90, 250, 250, 200, 225, 500, 550, 900, 900]);
  expect([80, 85, 200, 230, 225, 500, 550, 900].map((w) => nextSpeed(w, -1))).toEqual([80, 80, 190, 225, 200, 475, 500, 850]);
});
