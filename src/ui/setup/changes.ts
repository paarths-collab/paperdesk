// What the answers would change, in plain words: shown before saving when it replaces something chosen earlier.
import { VIEW_FONTS } from "../../reader/appearance";
import type { Settings } from "../../lib/types";

export interface Change { name: string; from: string; to: string }

const onOff = (on: boolean) => (on ? "on" : "off");
const FONTS = new Map([...VIEW_FONTS.pocket, ...VIEW_FONTS.studio]);
/** Each setting the questions can touch: its name, and how to say what it is set to. */
const WORDS: [string, (s: Settings) => string][] = [
  ["Marked as you read", (s) => ({ off: "nothing", sentence: "the sentence", phrase: "a few words", paragraph: "the paragraph" })[s.modes.guide]],
  ["Dim the rest", (s) => onOff(s.modes.spotlight)],
  ["Ruler", (s) => onOff(s.modes.ruler)],
  ["Colours", (s) => ({ light: "light", dark: "dark", eyesafe: "warm", auto: "as your device" })[s.mode]],
  ["Text size", (s) => String(s.size)],
  ["Letters", (s) => FONTS.get(s.font.pocket) ?? ""],
  ["Space around letters and words", (s) => (s.comfort.letter > 0 || s.comfort.word > 0 ? "more" : "usual")],
  ["Space between lines", (s) => ({ tight: "less", normal: "usual", loose: "more" })[s.leading]],
  ["Lines", (s) => ({ narrow: "short", normal: "usual", wide: "long" })[s.width]],
  ["Question after each section", (s) => onOff(s.recall.questions)],
  ["Reading aloud", (s) => (s.voice.rate === 1 ? "normal speed" : `${s.voice.rate}× speed`)],
  ["Daily goal", (s) => (s.goal.minutes ? `${s.goal.minutes} minutes` : "none")],
];

export const changesBetween = (before: Settings, after: Settings): Change[] =>
  WORDS.map(([name, say]) => ({ name, from: say(before), to: say(after) })).filter((c) => c.from !== c.to);
