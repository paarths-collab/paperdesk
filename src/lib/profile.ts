// The setup questions: what someone finds hard about reading, and the ways to read that are worth trying for it.
// Nothing here is a test or a label. It only decides what is switched on first, says why, and everything can be
// changed or switched off again.
import { colorFor, shortLabelOf } from "./meanings";
import { canonColor } from "./palette";
import { withoutOwn } from "../reader/layouts";
import { DEFAULT_COMFORT, DEFAULT_GOAL, DEFAULT_MODES, DEFAULT_RECALL, DEFAULT_VOICE } from "./reading";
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
  if (has("meaning") || has("slow")) modes.slowHard = true;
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

// ── How the text looks: a few ways to compare by eye ──

/** The settings a look can change, as they are for someone who never touched them. */
const USUAL = { size: 19, leading: "normal", mode: "light", font: { pocket: "spectral", studio: "spectral" } } satisfies Partial<Settings>;
const EASY = { pocket: "atkinson", studio: "atkinson" };
const LARGEST = 36;

export type LookId = "now" | "usual" | "larger" | "letters" | "warm";
export interface Look {
  id: LookId;
  name: string;
  /** What picking it changes. */
  change: Partial<Settings>;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The part of `change` that really is different from the settings in use. */
const differences = (now: Settings, change: Partial<Settings>): Partial<Settings> =>
  Object.fromEntries(Object.entries(change).filter(([k, v]) => !same(v, now[k as keyof Settings])));

/** Up to four looks, the one in use first. One that would change nothing is left out. */
export function looksFor(now: Settings, needs: readonly ReadingNeed[]): Look[] {
  const larger = needs.includes("tired") ? { size: recommend(["tired"], now).size } : {};
  // Warm means light and warm: Ember, its dark sister, stays a choice in Settings.
  const warm = { mode: "eyesafe", ...larger, ...(now.tones.studio.eyesafe === "ember" && { tones: { ...now.tones, studio: { ...now.tones.studio, eyesafe: "amber" } } }) } as const;
  const others: Look[] = [
    { id: "larger", name: "Larger, with more space", change: { size: Math.min(LARGEST, Math.max(22, now.size + 3)), leading: "loose" } },
    { id: "letters", name: "Easier letters", change: { font: EASY } },
    ...(now.mode === "eyesafe" ? [] : [{ id: "warm" as const, name: "Warm colours", change: warm }]),
    { id: "usual", name: "Usual", change: USUAL },
  ];
  const changed = Object.keys(differences(now, USUAL)).length > 0;
  return [{ id: changed ? "now" : "usual", name: changed ? "As it is now" : "Usual", change: {} } as Look,
    ...others.map((l) => ({ ...l, change: differences(now, l.change) })).filter((l) => Object.keys(l.change).length > 0)].slice(0, 4);
}

// ── What helps while reading: tried out in the third step, one switch each ──

export type AidId = "guide" | "spotlight" | "ruler" | "space" | "questions" | "slower" | "hard";
const AID_IDS: readonly AidId[] = ["guide", "spotlight", "ruler", "space", "questions", "slower", "hard"];
const MARKS = { off: "", sentence: "the sentence you’re on is marked", phrase: "a few words are marked at a time", paragraph: "the paragraph you’re on is marked" } as const;
type Aided = Pick<Settings, "modes" | "comfort" | "recall" | "voice">;

const aidsOn = (s: Aided): Record<AidId, boolean> => ({
  guide: s.modes.guide !== "off", spotlight: s.modes.spotlight, ruler: s.modes.ruler,
  space: s.comfort.letter > 0 || s.comfort.word > 0, questions: s.recall.questions, slower: s.voice.rate < 1, hard: !!s.modes.slowHard,
});
/** The aids recommended for these answers, as if nothing were switched on yet. */
const wanted = (needs: readonly ReadingNeed[]): Aided & Pick<Settings, "leading" | "width"> =>
  ({ modes: DEFAULT_MODES, comfort: DEFAULT_COMFORT, recall: DEFAULT_RECALL, voice: DEFAULT_VOICE, leading: "normal", width: "normal",
    ...recommend(needs, { size: USUAL.size, mode: USUAL.mode, recall: DEFAULT_RECALL, voice: DEFAULT_VOICE }) });
/** The answers that are new this time. What was recommended for the others, the person has already kept or switched off. */
const fresh = (needs: readonly ReadingNeed[], now: Settings) => needs.filter((n) => !now.needs.includes(n));

/** What the first aid marks. Someone who already has a mark keeps theirs, unless a new answer asks for another. */
const markFor = (needs: readonly ReadingNeed[], now: Settings) =>
  now.modes.guide !== "off" && wanted(fresh(needs, now)).modes.guide === "off" ? now.modes.guide : wanted(needs).modes.guide;

/** An aid in a few words, for its switch. */
export const aidName = (id: AidId, needs: readonly ReadingNeed[], now: Settings): string => ({
  guide: { off: "", sentence: "Mark the sentence you’re on", phrase: "Mark a few words at a time", paragraph: "Mark the paragraph you’re on" }[markFor(needs, now)],
  spotlight: "Dim the rest", ruler: "A ruler that follows your line", space: "More space around letters and words",
  questions: "A short question after each section", slower: "Read aloud a little slower", hard: "Take more time over hard passages",
})[id];

/** The aids to try for these answers, and those already in use; each with whether it starts switched on. */
export function aidsFor(needs: readonly ReadingNeed[], now: Settings): { id: AidId; on: boolean }[] {
  const have = aidsOn(now), any = aidsOn(wanted(needs)), start = aidsOn(wanted(fresh(needs, now)));
  return AID_IDS.filter((id) => have[id] || any[id]).map((id) => ({ id, on: have[id] || start[id] }));
}

// ── The answers, and what they change ──

export interface Answers {
  needs: ReadingNeed[];
  /** The look that was picked (null = not picked: it stays as it is). */
  look: LookId | null;
  /** Aids switched on or off by hand; the others are as aidsFor() starts them. */
  aids: Partial<Record<AidId, boolean>>;
  /** Minutes a day, 0 for no goal (null = not answered: it stays as it is). */
  minutes: number | null;
}

/** The settings with the answers in them. What the questions don't touch stays exactly as it was. */
export function withAnswers(now: Settings, { needs, look, aids, minutes }: Answers): Settings {
  const s: Settings = { ...now, ...looksFor(now, needs).find((l) => l.id === look)?.change, needs, goal: minutes === null ? now.goal : { minutes } };
  const all = wanted(needs), had = aidsOn(now);
  const on = Object.fromEntries(aidsFor(needs, now).map((a) => [a.id, aids[a.id] ?? a.on])) as Partial<Record<AidId, boolean>>;
  const modes: Settings["modes"] = { ...now.modes, guide: on.guide ? markFor(needs, now) : on.guide === false ? "off" : now.modes.guide, spotlight: on.spotlight ?? now.modes.spotlight, ruler: on.ruler ?? now.modes.ruler };
  if (on.hard !== undefined && on.hard !== had.hard) modes.slowHard = on.hard || undefined;
  if (!same(modes, now.modes)) { s.modes = modes; s.preset = ""; } // a preset stands for exactly its own ways to read
  if (on.space && !had.space) { s.comfort = { ...now.comfort, letter: all.comfort.letter, word: all.comfort.word, para: all.comfort.para }; s.leading = all.leading; s.width = all.width; }
  // The reader goes by a screen size's own width where there is one, so that one gives way too.
  if (on.space && !had.space && now.layouts && Object.values(now.layouts).some((l) => l.textWidth)) s.layouts = withoutOwn(now.layouts, "textWidth");
  if (on.space === false && had.space) s.comfort = { ...now.comfort, letter: 0, word: 0 };
  if (on.questions !== undefined && on.questions !== had.questions) s.recall = { ...now.recall, questions: on.questions };
  if (on.slower !== undefined && on.slower !== had.slower) s.voice = { ...now.voice, rate: on.slower ? all.voice.rate : 1 };
  return s;
}
/** The aids that came with answers now taken back and are still on: nothing switches them off unasked, so they are said. */
export function leftOn(now: Settings, answers: Answers): AidId[] {
  const gone = now.needs.filter((n) => !answers.needs.includes(n));
  if (!gone.length) return [];
  const on = aidsOn(withAnswers(now, answers)), came = aidsOn(wanted(gone)), stays = aidsOn(wanted(answers.needs));
  // Not one that was switched on by hand a moment ago.
  return AID_IDS.filter((id) => on[id] && came[id] && !stays[id] && !answers.aids[id]);
}
/** The settings the answers change, ready to save. */
export const changesFor = (now: Settings, answers: Answers): Partial<Settings> => differences(now, withAnswers(now, answers));

/** Would the answers replace something the person set themselves before? Then they see it first. */
export function replacesOwn(now: Settings, change: Partial<Settings>): boolean {
  const untouched: Partial<Settings> = { ...USUAL, ...wanted([]), goal: DEFAULT_GOAL };
  return Object.keys(change).some((k) => k in untouched && !same(now[k as keyof Settings], untouched[k as keyof Settings]));
}

// ── Saying it back ──

const WHY: Record<ReadingNeed, string> = {
  focus: "you lose focus", letters: "letters or lines run together", tired: "your eyes get tired", meaning: "you read it but don’t take it in",
  memory: "you forget what you’ve read", habit: "you don’t get round to it", language: "it’s not your first language", slow: "you read slowly",
};
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What is switched on now and why, a sentence each: "You lose focus, so the sentence you’re on is marked and the rest is dimmed." */
export function reasonsFor(now: Settings, answers: Answers): string[] {
  const s = withAnswers(now, answers), on = aidsOn(s), change = looksFor(now, answers.needs).find((l) => l.id === answers.look)?.change ?? {};
  const out: string[] = [];
  const say = (needs: ReadingNeed[], what: (string | false | undefined)[]) => {
    const does = list(what.filter((w): w is string => !!w)), why = list(needs.filter((n) => answers.needs.includes(n)).map((n) => WHY[n]));
    if (does) out.push(upper(why ? `${why}, so ${does}.` : `${does}.`));
  };
  say(["focus", "language", "slow"], [MARKS[s.modes.guide], on.spotlight && (on.guide ? "the rest is dimmed" : "everything but the paragraph you’re on is dimmed")]);
  say(["letters"], [on.space && (answers.needs.includes("letters") ? "there is more space around them" : "there is more space around letters and words"), change.font && "the letters are easier to tell apart", on.ruler && "a ruler follows your line"]);
  say(["tired"], [change.mode === "eyesafe" && "the colours are warm", change.size !== undefined && `the text is larger${change.leading ? ", with more space" : ""}`]);
  say(["meaning", "memory"], [on.questions && "a short question comes after each section"]);
  // Marking alone makes no card: whoever forgets is told the one step that does.
  if (answers.needs.includes("memory")) {
    const color = colorFor("new", now.meanings, now.colors), inMenu = color && now.colors.map(canonColor).includes(color);
    out.push(`To remember a passage, ${inMenu ? `mark it and choose “${shortLabelOf(color, now.meanings)}”` : "select it and choose “Flashcard”"}: it comes back as a flashcard.`);
  }
  say([], [on.slower && "reading aloud goes a little slower"]);
  say(answers.needs.includes("slow") || answers.needs.includes("meaning") ? ["meaning", "slow"] : [], [on.hard && "what moves or reads by itself takes more time over hard passages"]);
  if (answers.needs.includes("tired")) out.push("When your eyes have had enough, Listen reads the page to you.");
  say(["habit"], [s.goal.minutes > 0 && `your goal is ${s.goal.minutes} minutes a day`]);
  return out;
}
