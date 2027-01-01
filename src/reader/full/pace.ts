// How long words stay in view when they move by themselves, and the clock that shows them one after another.
//
// Long words, numbers and the ends of sentences take longer. That time is taken from the words around them, so over
// a few hundred words 300 words a minute really are 300 words a minute.
import type { Place } from "../../lib/search";
import { WPM, WPM_MAX, WPM_MIN } from "../../lib/reading";
import { groupWords } from "./letters";
import type { Step, Steps } from "./steps";

/** How long a word takes next to an ordinary one. */
export function weigh(word: string): number {
  const length = (word.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return Math.min(2.2, 0.75 + 0.05 * length) + (/\p{N}/u.test(word) ? 0.4 : 0) + (/[,;:…—–)][)\]"'”’»]*$/.test(word) ? 0.5 : 0);
}
/** Extra time, in ordinary words: after a sentence, more after a paragraph, and for a heading. */
const SENTENCE = 1, PARAGRAPH = 0.8, HEADING = 2;

/** What is shown at one moment: one to three words, a whole heading, or a picture, table or code. */
export interface Flash {
  step: Step;
  /** Its number among those of the step. */
  n: number;
  place: Place;
  words: number;
  weight: number;
  /** It ends inside a word that was too long to show at once. */
  cut?: boolean;
}
/** The step cut into what is shown at one moment, with `size` words at a time and no more than `most` letters. */
export function flashesOf(steps: Steps, text: string, step: Step, size: number, most?: number): Flash[] {
  const { stop } = step, words = steps.words(step), all: Place = [step.start, step.end];
  const weights = (list: readonly Place[]) => list.reduce((sum, w) => sum + weigh(text.slice(...w)), 0);
  if (stop.whole) return [{ step, n: 0, place: all, words: words.length, weight: 0 }];
  if (stop.kind === "heading") return [{ step, n: 0, place: all, words: words.length, weight: weights(words) + HEADING }];
  const end = SENTENCE + (step.n === step.of - 1 ? PARAGRAPH : 0), groups = groupWords(text, words, size, steps.lang, most), ends = new Set(words.map((w) => w[1]));
  if (!groups.length) return [{ step, n: 0, place: all, words: 1, weight: 1 + end }];
  return groups.map((g, n) => {
    const place: Place = [g[0][0], g[g.length - 1][1]];
    return { step, n, place, words: g.length, weight: weights(g) + (n === groups.length - 1 ? end : 0), cut: !ends.has(place[1]) && /\p{L}\p{M}*$/u.test(text.slice(...place)) };
  });
}

/** A picture, table or code stays long enough to look at, and to read what is in it at an ordinary speed. */
export const holdFor = (words: number, wpm: number) => Math.min(20_000, 3000 + (words * 60_000) / Math.min(wpm, WPM));

/** The words the pauses are shared among. */
const STRETCH = 300;
/** What a word weighs on average from here on, pauses included. */
export function usualWeight(steps: Steps, text: string, from: Flash, size: number, most?: number): number {
  let weight = 0, words = 0, step: Step | null = from.step, first = from.n;
  while (step && words < STRETCH) {
    if (!step.stop.whole) for (const f of flashesOf(steps, text, step, size, most).slice(first)) { weight += f.weight; words += f.words; }
    step = steps.after(step); first = 0;
  }
  return words ? weight / words : 1;
}

/** How long a whole sentence, heading or picture is shown when the sentences move by themselves. */
export function stepMs(steps: Steps, text: string, step: Step, wpm: number): number {
  const all = flashesOf(steps, text, step, 1), sum = (of: "weight" | "words") => all.reduce((n, f) => n + f[of], 0);
  return step.stop.whole ? holdFor(sum("words"), wpm) : Math.max(900, (sum("weight") / usualWeight(steps, text, all[0], 1)) * (60_000 / wpm));
}

/** One step faster or slower: small steps where they are felt most. */
export function nextSpeed(wpm: number, by: 1 | -1): number {
  const near = by > 0 ? wpm : wpm - 1, step = near < 200 ? 10 : near < 500 ? 25 : 50;
  return Math.max(WPM_MIN, Math.min(WPM_MAX, by > 0 ? (Math.floor(wpm / step) + 1) * step : (Math.ceil(wpm / step) - 1) * step));
}

export interface Clock { now(): number; set(fn: () => void, ms: number): number; clear(timer: number): void }
const REAL: Clock = { now: () => performance.now(), set: (fn, ms) => window.setTimeout(fn, ms), clear: (t) => window.clearTimeout(t) };

/** The first words come slower: up to this many. */
const EASE = 12;
/** So many words at least before a real speed is worth saying. */
const ENOUGH = 60;

export interface Player {
  /** What is shown now, or null at the end. */
  readonly now: Flash | null;
  readonly playing: boolean;
  /** Words a minute as they really came since the speed was set, pauses included; 0 until there are enough to tell. */
  readonly real: number;
  play(): void;
  pause(): void;
  /** Goes to the words at a place in the text. */
  to(offset: number): void;
  /** To the start of the next sentence, or of this one (of the one before it when it has only just begun). */
  sentence(by: 1 | -1): void;
  set(o: { wpm?: number; size?: number }): void;
}

export function makePlayer(steps: Steps, text: string, o: { at: number; wpm: number; size: number; most?: number; onChange(): void; clock?: Clock; /** More time at this place (1: none). */ slow?(offset: number): number }): Player {
  const clock = o.clock ?? REAL, { most } = o;
  let { wpm, size } = o, now: Flash | null = null, playing = false, timer = 0;
  // When the words now in view should go, by the clock: a timer that comes late is made up for in the next one.
  let due = 0, shownAt = 0, since = 0, usual = 1, stretch = 0;
  let shown = { words: 0, ms: 0 };
  let cut: { step: Step; size: number; list: Flash[] } | null = null;
  const flashes = (step: Step) => (cut?.step === step && cut.size === size ? cut : (cut = { step, size, list: flashesOf(steps, text, step, size, most) })).list;
  const first = (step: Step | null) => (step ? flashes(step)[0] : null);
  const after = (f: Flash) => flashes(f.step)[f.n + 1] ?? first(steps.after(f.step));

  function msFor(f: Flash): number {
    if (f.step.stop.whole) return holdFor(f.words, wpm);
    if (stretch <= 0) { usual = usualWeight(steps, text, f, size, most); stretch = STRETCH; }
    return (o.slow?.(f.place[0]) ?? 1) * (60_000 / wpm) * (f.weight / usual) * (1 + 0.8 * Math.max(0, 1 - since / EASE));
  }
  function schedule() {
    if (!now) return;
    const t = clock.now();
    // Very late (a busy phone): go on from here, instead of a rush of words to catch up.
    if (t - due > 250) due = t;
    shownAt = t;
    due += msFor(now);
    timer = clock.set(next, Math.max(0, due - t));
  }
  function next() {
    const was = now!;
    if (!was.step.stop.whole) { shown.words += was.words; shown.ms += clock.now() - shownAt; since += was.words; stretch -= was.words; }
    now = after(was);
    if (now) schedule(); else playing = false;
    o.onChange();
  }
  /** Starts counting again from the words in view: after a jump, or a press on play. */
  function restart() { clock.clear(timer); if (!playing) return; due = clock.now(); since = 0; stretch = 0; schedule(); }
  const show = (f: Flash | null) => { now = f; if (!f) playing = false; restart(); o.onChange(); };
  const find = (offset: number) => { const step = steps.at(offset), list = step ? flashes(step) : []; return list.find((f) => f.place[1] > offset) ?? list[list.length - 1] ?? null; };
  const to = (offset: number) => show(find(offset));
  now = find(o.at);

  return {
    get now() { return now; },
    get playing() { return playing; },
    get real() { return shown.words >= ENOUGH ? Math.round(shown.words / (shown.ms / 60_000)) : 0; },
    play() { if (playing || !now) return; playing = true; restart(); o.onChange(); },
    pause() { if (!playing) return; playing = false; clock.clear(timer); o.onChange(); },
    to,
    sentence(by) {
      if (!now) { if (by < 0) show(first(steps.at(text.length))); return; }
      if (by > 0) show(first(steps.after(now.step)));
      else show(first(now.n > 2 ? now.step : steps.before(now.step) ?? now.step));
    },
    set(want) {
      const at = now?.place[0], regroup = want.size !== undefined && want.size !== size, newSpeed = want.wpm !== undefined && want.wpm !== wpm;
      if (newSpeed) shown = { words: 0, ms: 0 };
      wpm = want.wpm ?? wpm; size = want.size ?? size;
      if (regroup && at !== undefined) to(at); else if (newSpeed) o.onChange();
    },
  };
}
