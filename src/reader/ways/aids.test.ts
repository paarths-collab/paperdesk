import { describe, expect, it } from "vitest";
import { MOODS, moodOf, visitFor } from "../../lib/presets";
import { DEFAULT_COMFORT, DEFAULT_MODES, DEFAULT_READING } from "../../lib/reading";
import type { Preset, ReadingModes } from "../../lib/types";
import { AIDS, allOff, anyOn, freeName, holds, inUse, outOfDate, sameName, toKeep } from "./aids";

const modes = (m: Partial<ReadingModes> = {}): ReadingModes => ({ ...DEFAULT_MODES, ...m });
const preset = (p: Partial<Preset> = {}): Preset => ({ id: "p1", name: "Evening train", note: "", start: "page", modes: modes(), comfort: null, minutes: 0, questions: false, panel: "", created: 1, updatedAt: 1, deleted: false, ...p });

describe("what a preset holds", () => {
  it("says it in a line, in plain words", () => {
    expect(holds(preset({ modes: modes({ guide: "sentence", spotlight: true }), minutes: 10 }))).toBe("Sentence, spotlight, 10 minutes");
    expect(holds(preset({ modes: modes({ guide: "phrase", ruler: true, bionic: true, finger: true }), comfort: DEFAULT_COMFORT, minutes: 1, questions: true, start: "listen" })))
      .toBe("Phrase, reading ruler, bold beginnings, finger tracking, your spacing, 1 minute, questions, starts with listening");
    expect(holds(preset())).toBe("Plain page");
  });
});

describe("the one in use", () => {
  const tired = moodOf("tired")!.preset;
  it("is the one on for this visit, whatever was kept before", () => {
    const now = { modes: tired.modes, preset: "tired" };
    expect(inUse(tired, now, visitFor(preset()))).toBe(false);
    expect(inUse(preset(), now, visitFor(preset()))).toBe(true);
  });
  it("is else the one kept as usual, until a switch is changed by hand", () => {
    expect(inUse(tired, { modes: modes({ guide: "sentence" }), preset: "tired" }, null)).toBe(true);
    expect(inUse(tired, { modes: modes({ guide: "sentence", wpm: 300 }), preset: "tired" }, null)).toBe(true);
    expect(inUse(tired, { modes: modes({ guide: "sentence", ruler: true }), preset: "tired" }, null)).toBe(false);
    expect(inUse(tired, { modes: modes({ guide: "sentence" }), preset: "" }, null)).toBe(false);
  });
  it("can be brought up to date when something differs, also only the speed or the spacing it holds", () => {
    const p = preset({ modes: modes({ guide: "phrase" }) }), roomy = { ...DEFAULT_COMFORT, word: 0.2 };
    expect(outOfDate(p, { modes: modes({ guide: "phrase" }), comfort: roomy })).toBe(false);
    expect(outOfDate(p, { modes: modes({ guide: "phrase", wpm: 300 }), comfort: DEFAULT_COMFORT })).toBe(true);
    expect(outOfDate({ ...p, comfort: DEFAULT_COMFORT }, { modes: p.modes, comfort: roomy })).toBe(true);
  });
});

describe("a mood", () => {
  it("only says which aids are on: the speed and the words in a phrase stay the person's own", () => {
    const own = modes({ phrase: 5, wpm: 180, chunk: 2, ruler: true });
    expect(visitFor(moodOf("distracted")!.preset, own).patch).toEqual({ modes: modes({ guide: "sentence", spotlight: true, phrase: 5, wpm: 180, chunk: 2 }), preset: "distracted" });
    // Someone's own mix has numbers of its own.
    expect(visitFor(preset({ modes: modes({ wpm: 400 }) }), own).patch.modes!.wpm).toBe(400);
  });
});

describe("Keep", () => {
  it("makes exactly what the visit changed the usual settings", () => {
    const visit = visitFor(preset({ modes: modes({ guide: "sentence" }) })), now = DEFAULT_READING;
    expect(toKeep(visit, now)).toEqual({ modes: modes({ guide: "sentence" }), preset: "p1" });
    const roomy = { ...DEFAULT_COMFORT, word: 0.2 };
    expect(toKeep(visitFor(preset({ comfort: roomy })), now)).toEqual({ modes: modes(), preset: "p1", comfort: roomy });
  });
  it("keeps the questions a preset asks, which have a setting of their own", () => {
    const visit = visitFor(preset({ questions: true })), { recall } = DEFAULT_READING;
    expect(toKeep(visit, { recall: { ...recall, questions: false } }).recall).toEqual({ ...recall, questions: true });
    expect(toKeep(visit, { recall: { ...recall, questions: true } }).recall).toBeUndefined();
  });
});

describe("the aids", () => {
  it("go off together, and leave the numbers", () => {
    const on = modes({ guide: "phrase", spotlight: true, bionic: true, ruler: true, finger: true, wpm: 300, phrase: 5 });
    expect(anyOn(on)).toBe(true);
    expect(allOff(on)).toEqual(modes({ wpm: 300, phrase: 5 }));
    expect(anyOn(allOff(on))).toBe(false);
  });
  it("cover every switch there is", () => {
    const switches = Object.entries(DEFAULT_MODES).filter(([, v]) => typeof v === "boolean").map(([k]) => k);
    expect(AIDS.map((a) => a.id).sort()).toEqual(switches.sort());
    for (const a of AIDS) expect(a.about).toMatch(/^[A-Z].*\.$/);
  });
});

describe("names", () => {
  const list = [preset({ name: "My way to read" }), preset({ id: "p2", name: "Commute" })];
  it("are not used twice, however they are written", () => {
    expect(sameName(list, " commute ")?.id).toBe("p2");
    expect(sameName(list, "Commute", "p2")).toBeUndefined();
    expect(sameName(list, "Train")).toBeUndefined();
  });
  it("are suggested, so nobody has to think of one", () => {
    expect(freeName([])).toBe("My way to read");
    expect(freeName(list)).toBe("My way to read 2");
  });
  it("of the six moods are all there", () => { expect(MOODS.map((m) => holds(m.preset)).every(Boolean)).toBe(true); });
});
