// The setup questions: what someone finds hard about reading, and the ways to read that are worth trying for it.
// Nothing here is a test or a label. It only decides what is switched on first, says why, and everything can be
// changed or switched off again.
import { DEFAULT_COMFORT, DEFAULT_MODES } from "./reading";
import type { ReadingNeed, Settings } from "./types";

export interface Need {
  id: ReadingNeed;
  /** The answer, in the person's words. */
  label: string;
  /** What Paperdesk does about it. */
  help: string;
}
export const NEED_LIST: readonly Need[] = [
  { id: "focus", label: "I lose focus", help: "Marks the sentence you’re on and dims the rest" },
  { id: "letters", label: "Letters or lines run together", help: "More space between letters and lines, and a ruler that follows you" },
  { id: "tired", label: "My eyes get tired", help: "Warm colours, larger text, and reading aloud one tap away" },
  { id: "meaning", label: "I read it but don’t take it in", help: "A short question after each section, and explanations when you ask" },
  { id: "memory", label: "I forget what I’ve read", help: "Flashcards from your highlights, asked again just before you’d forget" },
  { id: "habit", label: "I don’t get round to it", help: "Five-minute sessions and a small daily goal" },
  { id: "language", label: "It’s not my first language", help: "Phrase by phrase, with words you can look up" },
  { id: "slow", label: "I read slowly", help: "Highlights a phrase at a time, at a speed you choose" },
];
export const needInfo = (id: ReadingNeed): Need => NEED_LIST.find((n) => n.id === id)!;

type Recommended = Partial<Pick<Settings, "modes" | "comfort" | "leading" | "width" | "size" | "mode" | "goal" | "recall" | "voice">>;

/** The settings worth starting with for these answers, on top of the ones in use. Without answers nothing changes. */
export function recommend(needs: readonly ReadingNeed[], now: Pick<Settings, "size" | "mode" | "recall" | "voice">): Recommended {
  const has = (n: ReadingNeed) => needs.includes(n), out: Recommended = {}, modes = { ...DEFAULT_MODES };
  if (has("focus")) { modes.guide = "sentence"; modes.spotlight = true; }
  if (has("language") || has("slow")) modes.guide = "phrase";
  if (has("letters")) {
    modes.ruler = true;
    out.comfort = { ...DEFAULT_COMFORT, letter: 0.03, word: 0.12, para: "loose" };
    out.leading = "loose"; out.width = "narrow";
  }
  if (has("tired")) { out.size = Math.max(now.size, 21); if (now.mode === "light" || now.mode === "auto") out.mode = "eyesafe"; }
  if (has("meaning") || has("memory")) out.recall = { ...now.recall, questions: true };
  if (has("habit")) out.goal = { minutes: 10 };
  if (has("language")) out.voice = { ...now.voice, rate: 0.8 };
  if (Object.entries(modes).some(([k, v]) => v !== DEFAULT_MODES[k as keyof typeof modes])) out.modes = modes;
  return out;
}
