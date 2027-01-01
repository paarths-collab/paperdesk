import { describe, expect, it } from "vitest";
import "fake-indexeddb/auto";
import { allPresets, findPreset, moodOf, MOODS, presetFrom, visitFor } from "./presets";
import { needInfo, NEED_LIST, recommend } from "./profile";
import { DEFAULT_COMFORT, DEFAULT_MODES, DEFAULT_RECALL, DEFAULT_VOICE, mergeModes, NEEDS } from "./reading";
import { savePreset } from "./study";

describe("moods and presets", () => {
  it("has one built-in preset for each of the six moods", () => {
    expect(MOODS.map((m) => m.id)).toEqual(["tired", "distracted", "focused", "busy", "studying", "revising"]);
    for (const m of MOODS) {
      expect(m.preset).toMatchObject({ id: m.id, name: m.name, note: m.note, comfort: null });
      expect(mergeModes(DEFAULT_MODES, m.preset.modes)).toEqual(m.preset.modes); // only modes that exist
    }
    expect(moodOf("tired")!.preset.start).toBe("listen");
    expect(moodOf("busy")!.preset.minutes).toBe(5);
    expect(moodOf("nothing")).toBeUndefined();
  });

  it("lists the person's own presets first, and finds either kind by its id", async () => {
    const mine = await savePreset({ name: "Train", modes: { ...DEFAULT_MODES, bionic: true } });
    expect((await allPresets()).map((p) => p.name)).toEqual(["Train", ...MOODS.map((m) => m.name)]);
    expect((await findPreset(mine.id))!.modes.bionic).toBe(true);
    expect((await findPreset("focused"))!.panel).toBe("notepad");
    expect(await findPreset("")).toBeUndefined();
    expect(await findPreset("gone")).toBeUndefined();
  });

  it("puts a preset on for this visit without sharing its objects, and comfort only when it has some", () => {
    const p = moodOf("distracted")!.preset, v = visitFor(p);
    expect(v.patch).toEqual({ modes: p.modes, preset: "distracted" });
    v.patch.modes!.ruler = true;
    expect(p.modes.ruler).toBe(false);
    expect(visitFor({ ...p, comfort: { ...DEFAULT_COMFORT, letter: 0.05 } }).patch.comfort!.letter).toBe(0.05);
  });

  it("makes a preset from how the reader is set now", () => {
    const now = { modes: { ...DEFAULT_MODES, spotlight: true }, comfort: { ...DEFAULT_COMFORT, para: "loose" as const } };
    expect(presetFrom(now, "  Evenings ", { minutes: 10 })).toEqual({ name: "Evenings", ...now, minutes: 10 });
    expect(presetFrom(now, "   ").name).toBe("My preset");
    expect(presetFrom(now, "x".repeat(80)).name).toHaveLength(40);
  });
});

describe("the setup questions", () => {
  const now = { size: 19, mode: "light" as const, recall: DEFAULT_RECALL, voice: DEFAULT_VOICE };

  it("offers every reading need once, in plain words", () => {
    expect(NEED_LIST.map((n) => n.id).sort()).toEqual([...NEEDS].sort());
    expect(needInfo("focus").label).toBe("I lose focus");
  });

  it("changes nothing when nothing was picked", () => {
    expect(recommend([], now)).toEqual({});
  });

  it("recommends ways to read that fit the answers", () => {
    expect(recommend(["focus"], now).modes).toMatchObject({ guide: "sentence", spotlight: true, bionic: false });
    expect(recommend(["focus", "language"], now)).toMatchObject({ modes: { guide: "phrase", spotlight: true }, voice: { rate: 0.8 } });
    expect(recommend(["letters"], now)).toMatchObject({ modes: { ruler: true }, comfort: { para: "loose" }, leading: "loose" });
    expect(recommend(["tired"], now)).toEqual({ size: 21, mode: "eyesafe" });
    expect(recommend(["tired"], { ...now, size: 26, mode: "dark" })).toEqual({ size: 26 });
    expect(recommend(["memory"], now)).toEqual({ recall: { ...DEFAULT_RECALL, questions: true } });
    expect(recommend(["habit"], now)).toEqual({ goal: { minutes: 10 } });
  });
});
