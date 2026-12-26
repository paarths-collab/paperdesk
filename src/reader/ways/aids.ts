// The reading aids in plain words: what each one does and whom it helps, for the "Ways to read" sheet and for
// Settings. The aids themselves are drawn in ../modes. Below that, small questions about a mix of them.
import { DEFAULT_COMFORT } from "../../lib/reading";
import { moodOf, type Visit } from "../../lib/presets";
import type { Comfort, Preset, ReadingModes, Settings, StartView } from "../../lib/types";

export interface Aid { id: "spotlight" | "ruler" | "bionic" | "finger"; name: string; about: string; icon: string }
export const AIDS: readonly Aid[] = [
  { id: "spotlight", icon: "line", name: "Spotlight", about: "Dims everything around the part you’re reading. Helps if you’re easily distracted." },
  { id: "ruler", icon: "ruler", name: "Reading ruler", about: "A soft band that follows your line. Helps if lines run together." },
  { id: "bionic", icon: "bold", name: "Bold beginnings", about: "The start of each word stands out. Some people find lines easier to follow this way." },
  { id: "finger", icon: "hand", name: "Finger tracking", about: "The words under your finger or mouse light up. Helps if you like to point as you read." },
];
/** The guide is the one aid with a choice: what it marks. */
export const GUIDE = { name: "Dynamic highlighting", about: "Marks where you are and moves along with you. Helps if you lose your place." };
export const GUIDES: readonly (readonly [ReadingModes["guide"], string])[] = [["off", "Off"], ["sentence", "Sentence"], ["phrase", "Phrase"], ["paragraph", "Paragraph"]];
/** The two sliders that belong to it. */
export const PHRASE = "Words at a time", SPEED = "When it moves by itself";
export const aMinute = (wpm: number) => `${wpm} words a minute`;
/** Said beside what changes only the visit: the aids while a mood is on, the spacing when a preset brought its own. */
export const FOR_NOW = "Just for now. Your usual settings don’t change.";

export const STARTS: readonly (readonly [StartView, string])[] = [
  ["page", "The page"], ["sentence", "One sentence at a time"], ["speed", "Speed reading"], ["listen", "Listening"], ["recall", "Questions"],
];
/** After how many minutes to stop. */
export const LENGTHS: readonly (readonly [number, string])[] = [[0, "Never"], [2, "2"], [5, "5"], [10, "10"], [25, "25"]];

export const anyOn = (m: ReadingModes) => m.guide !== "off" || AIDS.some((a) => m[a.id]);
/** Everything off. The speed and the words in a phrase stay for next time. */
export const allOff = (m: ReadingModes): ReadingModes => ({ ...m, guide: "off", spotlight: false, ruler: false, bionic: false, finger: false });
/** The same aids are on, at whatever speed. */
export const sameAids = (a: ReadingModes, b: ReadingModes) => a.guide === b.guide && AIDS.every(({ id }) => a[id] === b[id]);
const sameModes = (a: ReadingModes, b: ReadingModes) => sameAids(a, b) && a.phrase === b.phrase && a.wpm === b.wpm && (a.speedWpm ?? a.wpm) === (b.speedWpm ?? b.wpm) && a.chunk === b.chunk;
export const sameComfort = (a: Comfort, b: Comfort) => a.letter === b.letter && a.word === b.word && a.para === b.para && a.contrast === b.contrast;
export const usualComfort = (c: Comfort) => sameComfort(c, DEFAULT_COMFORT);

/** A mood is on while what it switches on is on, whatever else is. */
const stillOn = (p: Preset, now: ReadingModes) => {
  const sets = moodOf(p.id)?.sets;
  return sets ? (Object.keys(sets) as (keyof ReadingModes)[]).every((k) => now[k] === sets[k]) : sameAids(p.modes, now);
};
/** Which preset the page is set to now: the one on for this visit, else the one kept as usual (until a switch is changed by hand). */
export const inUse = (p: Preset, now: Pick<Settings, "modes" | "preset">, visit: Visit | null) =>
  visit ? visit.preset.id === p.id : now.preset === p.id && stillOn(p, now.modes);
/** Would "Update to how it is set now" change anything? */
export const outOfDate = (p: Pick<Preset, "modes" | "comfort">, now: Pick<Settings, "modes" | "comfort">) =>
  !sameModes(p.modes, now.modes) || (p.comfort !== null && !sameComfort(p.comfort, now.comfort));

const STARTS_WITH: Record<StartView, string> = {
  page: "", sentence: "starts with one sentence at a time", speed: "starts with speed reading", listen: "starts with listening", recall: "starts with questions",
};
/** What a preset holds, in a line: "Sentence, spotlight, 10 minutes". */
export function holds(p: Pick<Preset, "start" | "modes" | "comfort" | "minutes" | "questions">): string {
  const aids = [p.modes.guide === "off" ? "" : p.modes.guide, ...AIDS.filter((a) => p.modes[a.id]).map((a) => a.name.toLowerCase())].filter(Boolean);
  const line = [
    ...(aids.length ? aids : ["plain page"]), p.comfort && "your spacing", p.minutes && `${p.minutes} minute${p.minutes === 1 ? "" : "s"}`,
    p.questions && "questions", STARTS_WITH[p.start],
  ].filter(Boolean).join(", ");
  return line[0].toUpperCase() + line.slice(1);
}

const plain = (name: string) => name.trim().toLowerCase();
/** Another preset that already has this name. */
export const sameName = (list: readonly Preset[], name: string, id = "") => list.find((p) => p.id !== id && plain(p.name) === plain(name));
/** A name nobody has to think about: "My way to read", "My way to read 2"… */
export function freeName(list: readonly Preset[]): string {
  let name = "My way to read";
  for (let n = 2; sameName(list, name); n++) name = `My way to read ${n}`;
  return name;
}

/** What "Keep" makes the usual settings: exactly what the visit changed. The questions a preset asks are part of that;
 *  outside a visit they have a setting of their own. */
export const toKeep = (v: Visit, now: Pick<Settings, "recall">): Partial<Settings> =>
  ({ ...v.patch, ...(v.preset.questions && !now.recall.questions ? { recall: { ...now.recall, questions: true } } : {}) });
