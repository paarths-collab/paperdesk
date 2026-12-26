import { describe, expect, it } from "vitest";
import { aidName, aidsFor, changesFor, looksFor, reasonsFor, replacesOwn, withAnswers, type Answers, leftOn } from "./profile";
import { defaultLayouts } from "../reader/layouts";
import { DEFAULT_COMFORT, DEFAULT_MODES, DEFAULT_RECALL, NEEDS } from "./reading";
import { DEFAULT_SETTINGS } from "./repo";
import type { ReadingNeed, Settings } from "./types";

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over });
const answers = (over: Partial<Answers> = {}): Answers => ({ needs: [], look: null, aids: {}, minutes: null, ...over });
const NEW = settings();

describe("the looks to choose from", () => {
  it("starts with the usual one and three others", () => {
    expect(looksFor(NEW, []).map((l) => l.name)).toEqual(["Usual", "Larger, with more space", "Easier letters", "Warm colours"]);
    expect(looksFor(NEW, [])[0].change).toEqual({});
  });

  it("starts with their own when they have changed something, and leaves out what would change nothing", () => {
    expect(looksFor(settings({ mode: "dark" }), []).map((l) => l.id)).toEqual(["now", "larger", "letters", "warm"]);
    expect(looksFor(settings({ mode: "eyesafe" }), []).map((l) => l.id)).toEqual(["now", "larger", "letters", "usual"]);
    expect(looksFor(settings({ size: 36, leading: "loose", font: { pocket: "atkinson", studio: "atkinson" } }), []).map((l) => l.id)).toEqual(["now", "warm", "usual"]);
  });

  it("goes larger than now, but never over the largest", () => {
    const size = (now: number) => looksFor(settings({ size: now }), []).find((l) => l.id === "larger")!.change.size;
    expect([15, 19, 24, 35].map(size)).toEqual([22, 22, 27, 36]);
  });

  it("has warm colours that are light in both looks, and larger for tired eyes", () => {
    const warm = (needs: ReadingNeed[]) => looksFor(NEW, needs).find((l) => l.id === "warm")!.change;
    expect(warm([])).toEqual({ mode: "eyesafe", tones: { ...NEW.tones, studio: { ...NEW.tones.studio, eyesafe: "amber" } } });
    expect(warm(["tired"])).toMatchObject({ mode: "eyesafe", size: 21 });
  });
});

describe("the aids to try", () => {
  const ids = (needs: ReadingNeed[], now = NEW) => aidsFor(needs, now).map((a) => (a.on ? a.id : `no ${a.id}`));

  it("offers what fits the answers, switched on", () => {
    expect(ids([])).toEqual([]);
    expect(ids(["habit"])).toEqual([]);
    expect(ids(["tired"])).toEqual([]); // that is the look's
    expect(ids(["focus"])).toEqual(["guide", "spotlight"]);
    expect(ids(["letters"])).toEqual(["ruler", "space"]);
    expect(ids(["memory"])).toEqual(["questions"]);
    expect(ids([...NEEDS])).toEqual(["guide", "spotlight", "ruler", "space", "questions", "slower", "hard"]);
  });

  it("names the mark for what it marks", () => {
    expect(aidName("guide", ["focus"], NEW)).toBe("Mark the sentence you’re on");
    expect(aidName("guide", ["focus", "slow"], NEW)).toBe("Mark a few words at a time");
    expect(aidName("guide", ["focus"], settings({ needs: ["focus"], modes: { ...DEFAULT_MODES, guide: "paragraph" } }))).toBe("Mark the paragraph you’re on");
  });

  it("leaves off what was switched off after an earlier time, and shows what is in use", () => {
    const now = settings({ setupAt: 1, needs: ["focus"], modes: { ...DEFAULT_MODES, guide: "sentence", ruler: true } });
    expect(ids(["focus"], now)).toEqual(["guide", "no spotlight", "ruler"]);
    expect(ids(["focus", "memory"], now)).toEqual(["guide", "no spotlight", "ruler", "questions"]);
    expect(ids([], now)).toEqual(["guide", "ruler"]);
  });
});

describe("what the answers change", () => {
  const change = (a: Partial<Answers>, now = NEW) => changesFor(now, answers(a));

  it("leaves no wider line behind that was chosen in the reader", () => {
    const layouts = defaultLayouts(), now = { ...NEW, layouts: { ...layouts, wide: { ...layouts.wide, textWidth: "wide" as const } } };
    expect(change({ needs: ["letters"] }, now).layouts!.wide.textWidth).toBe("");
    expect(change({ needs: ["focus"] }, now).layouts).toBeUndefined();
  });

  it("is nothing for someone who just wants to read", () => {
    expect(change({})).toEqual({});
    expect(change({ look: "usual", minutes: 15 })).toEqual({});
  });

  it("follows each answer", () => {
    expect(change({ needs: ["focus"] })).toEqual({ needs: ["focus"], modes: { ...DEFAULT_MODES, guide: "sentence", spotlight: true } });
    expect(change({ needs: ["slow"] })).toEqual({ needs: ["slow"], modes: { ...DEFAULT_MODES, guide: "phrase", slowHard: true } });
    expect(change({ needs: ["letters"] })).toEqual({
      needs: ["letters"], modes: { ...DEFAULT_MODES, ruler: true }, comfort: { ...DEFAULT_COMFORT, letter: 0.03, word: 0.12, para: "loose" }, leading: "loose", width: "narrow",
    });
    expect(change({ needs: ["tired"] })).toEqual({ needs: ["tired"] }); // only the look they picked changes colours and size
    expect(change({ needs: ["tired"], look: "warm" })).toMatchObject({ mode: "eyesafe", size: 21 });
    expect(change({ needs: ["meaning"] })).toEqual({ needs: ["meaning"], modes: { ...DEFAULT_MODES, slowHard: true }, recall: { ...DEFAULT_RECALL, questions: true } });
    expect(change({ needs: ["memory"] })).toEqual({ needs: ["memory"], recall: { ...DEFAULT_RECALL, questions: true } });
    expect(change({ needs: ["habit"], minutes: 5 })).toEqual({ needs: ["habit"], goal: { minutes: 5 } });
    expect(change({ needs: ["language"] })).toEqual({ needs: ["language"], modes: { ...DEFAULT_MODES, guide: "phrase" }, voice: { name: "", rate: 0.8 } });
    expect(change({ minutes: 0 })).toEqual({ goal: { minutes: 0 } });
  });

  it("puts answers together", () => {
    const s = withAnswers(NEW, answers({ needs: ["focus", "letters", "language"], look: "larger", minutes: 20 }));
    expect(s).toMatchObject({ size: 22, leading: "loose", width: "narrow", goal: { minutes: 20 }, voice: { rate: 0.8 }, modes: { guide: "phrase", spotlight: true, ruler: true } });
  });

  it("leaves out what was switched off while trying", () => {
    expect(change({ needs: ["focus"], aids: { spotlight: false } }).modes).toEqual({ ...DEFAULT_MODES, guide: "sentence" });
    expect(change({ needs: ["letters"], aids: { ruler: false, space: false } })).toEqual({ needs: ["letters"] });
    // one that was switched on for an answer since taken back counts for nothing
    expect(change({ needs: [], aids: { ruler: true } })).toEqual({});
  });

  it("never touches choices of their own that the questions don't ask about", () => {
    const own = settings({
      setupAt: 1, needs: ["letters"], leading: "tight", width: "wide", modes: { ...DEFAULT_MODES, bionic: true, wpm: 300, phrase: 5, ruler: true },
      comfort: { letter: 0.06, word: 0, para: "tight", contrast: "soft" }, recall: { plan: "adaptive", questions: true, perDay: 8 }, voice: { name: "Moira", rate: 0.75 }, goal: { minutes: 25 },
    });
    expect(change({ needs: ["letters"] }, own)).toEqual({});
    expect(change({ needs: ["letters", "focus"] }, own)).toEqual({ needs: ["letters", "focus"], modes: { ...own.modes, guide: "sentence", spotlight: true } });
    expect(change({ needs: ["letters", "language", "memory"] }, own)).toEqual({ needs: ["letters", "language", "memory"], modes: { ...own.modes, guide: "phrase" } });
    expect(change({ needs: ["letters"], aids: { space: false, questions: false, slower: false } }, own)).toEqual({
      comfort: { letter: 0, word: 0, para: "tight", contrast: "soft" }, recall: { ...own.recall, questions: false }, voice: { name: "Moira", rate: 1 },
    });
  });

  it("ends a preset only when its ways to read change", () => {
    const now = settings({ preset: "focused" });
    expect(change({ needs: ["focus"] }, now)).toMatchObject({ preset: "" });
    expect(change({ minutes: 5 }, now)).toEqual({ goal: { minutes: 5 } });
  });

  it("knows when it would replace something they chose before", () => {
    const own = (over: Partial<Settings>, a: Partial<Answers>) => { const now = settings(over); return replacesOwn(now, changesFor(now, answers(a))); };
    expect(own({}, { needs: [...NEEDS], look: "warm", minutes: 5 })).toBe(false);
    expect(own({ size: 24 }, { needs: ["focus"], minutes: 5 })).toBe(false);
    expect(own({ size: 24 }, { look: "larger" })).toBe(true);
    expect(own({ goal: { minutes: 30 } }, { minutes: 5 })).toBe(true);
    expect(own({ width: "wide" }, { needs: ["letters"] })).toBe(true);
    expect(own({ modes: { ...DEFAULT_MODES, bionic: true } }, { needs: ["focus"] })).toBe(true);
  });
});

describe("taking answers back", () => {
  const had = settings({ setupAt: 1, needs: ["focus", "letters"], modes: { ...DEFAULT_MODES, guide: "sentence", spotlight: true, ruler: true }, comfort: { ...DEFAULT_COMFORT, letter: 0.03, word: 0.12 } });

  it("names what came with them and is still on", () => {
    expect(leftOn(had, answers({}))).toEqual(["guide", "spotlight", "ruler", "space"]);
    expect(leftOn(had, answers({ needs: ["focus"] }))).toEqual(["ruler", "space"]);
    expect(leftOn(had, answers({ needs: ["focus", "letters"] }))).toEqual([]);
    expect(leftOn(had, answers({ aids: { guide: false, spotlight: false, ruler: false, space: false } }))).toEqual([]);
    expect(leftOn(NEW, answers({}))).toEqual([]);
  });

  it("speaks of the space without pointing at words that aren’t there", () => {
    expect(reasonsFor(had, answers({ minutes: 0 })).join(" ")).toContain("There is more space around letters and words and a ruler follows your line.");
  });
});

describe("saying it back", () => {
  const say = (a: Partial<Answers>, now = NEW) => reasonsFor(now, answers(a));

  it("says what is switched on and why, in their words", () => {
    expect(say({ needs: ["focus"], minutes: 10 })).toEqual([
      "You lose focus, so the sentence you’re on is marked and the rest is dimmed.", "Your goal is 10 minutes a day.",
    ]);
    expect(say({ needs: ["focus", "slow"], minutes: 0 })).toEqual(["You lose focus and you read slowly, so a few words are marked at a time and the rest is dimmed.", "You read slowly, so what moves or reads by itself takes more time over hard passages."]);
    expect(say({ needs: ["letters"], look: "letters", minutes: 0 })).toEqual([
      "Letters or lines run together, so there is more space around them, the letters are easier to tell apart and a ruler follows your line.",
    ]);
    expect(say({ needs: ["tired"], look: "warm", minutes: 0 })[0]).toBe("Your eyes get tired, so the colours are warm and the text is larger.");
    expect(say({ needs: ["habit"], minutes: 5 })).toEqual(["You don’t get round to it, so your goal is 5 minutes a day."]);
    expect(say({ needs: ["meaning", "memory"], minutes: 0 })).toEqual([
      "You read it but don’t take it in and you forget what you’ve read, so a short question comes after each section.",
      "To remember a passage, mark it and choose “New”: it comes back as a flashcard.",
      "You read it but don’t take it in, so what moves or reads by itself takes more time over hard passages.",
    ]);
  });

  it("claims nothing that isn't switched on", () => {
    expect(say({ minutes: 0 })).toEqual([]);
    expect(say({ needs: ["focus"], aids: { guide: false, spotlight: false }, minutes: 0 })).toEqual([]);
    expect(say({ needs: ["focus"], aids: { guide: false }, minutes: 0 })).toEqual(["You lose focus, so everything but the paragraph you’re on is dimmed."]);
    expect(say({ needs: ["tired"], look: "usual", minutes: 0 })).toEqual(["When your eyes have had enough, Listen reads the page to you."]);
    expect(say({ look: "larger", minutes: 0 })).toEqual(["The text is larger, with more space."]);
  });
});
