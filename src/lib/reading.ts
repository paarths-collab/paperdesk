// The optional ways to read, comfort, voice and the daily goal: their defaults, limits and how saved
// values are cleaned. Everything is off to begin with; a mode is there to be tried, not to be endured.
import { DEFAULT_MEANINGS } from "./meanings";
import type { Comfort, ReadingGoal, ReadingModes, ReadingNeed, RecallSettings, Settings, VoiceSettings } from "./types";
import { between, bool, obj, oneOf, str } from "./values";

export const WPM_MIN = 80, WPM_MAX = 900;
/** An ordinary silent reading speed, used for every "minutes left" in the app. */
export const WPM = 230;
/** How long something takes: "4 min", "1 h 35 min". Of a long book only about how long: "7 h 55 min", "12 h". */
export function inMinutes(n: number): string {
  const all = n >= 600 ? Math.round(n / 60) * 60 : n >= 120 ? Math.round(n / 5) * 5 : n, h = Math.floor(all / 60), m = all % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${all} min`;
}
export const RATES = [0.5, 0.75, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export const DEFAULT_MODES: ReadingModes = { guide: "off", phrase: 4, spotlight: false, bionic: false, ruler: false, finger: false, wpm: WPM, chunk: 1 };
export const DEFAULT_COMFORT: Comfort = { letter: 0, word: 0, para: "normal", contrast: "normal" };
export const DEFAULT_VOICE: VoiceSettings = { name: "", rate: 1 };
export const DEFAULT_GOAL: ReadingGoal = { minutes: 15 };
export const DEFAULT_RECALL: RecallSettings = { plan: "fixed", questions: false, perDay: 20 };
export const NEEDS: readonly ReadingNeed[] = ["focus", "letters", "tired", "meaning", "memory", "habit", "language", "slow"];

/** Every reading setting as it starts out. */
export const DEFAULT_READING = {
  meanings: DEFAULT_MEANINGS, modes: DEFAULT_MODES, preset: "", comfort: DEFAULT_COMFORT, voice: DEFAULT_VOICE,
  goal: DEFAULT_GOAL, recall: DEFAULT_RECALL, needs: [], setupAt: 0, keys: {}, gestures: {},
} satisfies Partial<Settings>;

const whole = (v: unknown, lo: number, hi: number, d: number) => Math.round(between(v, lo, hi, d));

export function mergeModes(base: ReadingModes, patch: unknown): ReadingModes {
  const p = obj(patch), speed = between(p.speedWpm, WPM_MIN, WPM_MAX, base.speedWpm ?? 0);
  return {
    ...(bool(p.slowHard, base.slowHard ?? false) && { slowHard: true }),
    // (Left out until it has one of its own: speed reading goes by `wpm` meanwhile.)
    ...(speed > 0 && { speedWpm: Math.round(speed) }),
    guide: oneOf(p.guide, ["off", "sentence", "phrase", "paragraph"] as const, base.guide),
    phrase: whole(p.phrase, 3, 5, base.phrase),
    spotlight: bool(p.spotlight, base.spotlight),
    bionic: bool(p.bionic, base.bionic),
    ruler: bool(p.ruler, base.ruler),
    finger: bool(p.finger, base.finger),
    wpm: whole(p.wpm, WPM_MIN, WPM_MAX, base.wpm),
    chunk: whole(p.chunk, 1, 3, base.chunk),
  };
}
export function mergeComfort(base: Comfort, patch: unknown): Comfort {
  const p = obj(patch);
  return {
    letter: between(p.letter, 0, 0.12, base.letter),
    word: between(p.word, 0, 0.4, base.word),
    para: oneOf(p.para, ["tight", "normal", "loose"] as const, base.para),
    contrast: oneOf(p.contrast, ["soft", "normal", "strong"] as const, base.contrast),
  };
}
export function mergeVoice(base: VoiceSettings, patch: unknown): VoiceSettings {
  const p = obj(patch);
  const mark = (["word", "sentence", "none"] as const).find((m) => m === p.mark) ?? base.mark;
  return { name: str(p.name, base.name).slice(0, 200), rate: between(p.rate, RATES[0], RATES[RATES.length - 1], base.rate), ...(mark && { mark }), ...((p.notes ?? base.notes) === true && { notes: true }) };
}
export function mergeGoal(base: ReadingGoal, patch: unknown): ReadingGoal {
  return { minutes: whole(obj(patch).minutes, 0, 600, base.minutes) };
}

export function mergeRecall(base: RecallSettings, patch: unknown): RecallSettings {
  const p = obj(patch);
  return { plan: oneOf(p.plan, ["fixed", "adaptive"] as const, base.plan), questions: bool(p.questions, base.questions), perDay: whole(p.perDay, 5, 200, base.perDay) };
}
/** Saved needs, cleaned (null when there is no list to read). */
export const validNeeds = (v: unknown): ReadingNeed[] | null => (Array.isArray(v) ? NEEDS.filter((n) => v.includes(n)) : null);
/** A small map of names ("next-sentence" → "j"), for shortcuts and gestures; null when there is none to read. */
export function validNames(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[a-z][a-z0-9-]{0,39}$/.test(k) && typeof x === "string" && x.length <= 40).slice(0, 80)) as Record<string, string>;
}

/** The modes that are on, as short names for the reading history ("sentence", "spotlight"…). */
export function modeNames(m: ReadingModes): string[] {
  return [...(m.guide === "off" ? [] : [m.guide]), ...(["spotlight", "bionic", "ruler", "finger"] as const).filter((k) => m[k])];
}
