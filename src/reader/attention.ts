// How the reading is going: how long, how many words, at what pace, and the last place that was read steadily.
// It is worked out from what moves on the page, never from a camera or anything outside it, and stays on this
// device. Sessions, the time left and "take me back to where I understood" all use it.
//
// Someone reading by scrolling looks at a page for a minute and then moves on by three hundred words at once, so
// the time before a move belongs to the words that were moved past. That stretch counts when its pace is one a
// person can read at; a quick skim or a jump doesn't count at all.
import { WPM } from "../lib/reading";
import { countWords, type KitApi } from "./kit";

/** Without a scroll, a key or a touch for this long, nobody is reading any more. */
export const IDLE_MS = 90_000;
/** Faster than this is skimming or jumping, not reading. */
export const MAX_WPM = 1200;
/** An ordinary pace: these stretches say something about the reader. */
const LOW = 60, HIGH = 600;
/** A steady stretch lasts at least this long. */
const STEADY_MS = 15_000;
const TICK = 1000;

/** Words that begin between two places. The line at the top can begin in the middle of a word: that one belongs to the stretch before. */
const wordsBetween = (text: string, from: number, to = text.length) => {
  const part = text.slice(from, to), cut = from > 0 && /\S/.test(text[from - 1]) && /^\S/.test(part);
  return countWords(part) - (cut ? 1 : 0);
};

export interface Amount { ms: number; words: number }
export interface Attention {
  /** Read by eye since the item was opened. */
  read: Amount;
  /** Heard since the item was opened. */
  heard: Amount;
  /** Up to where the text was read (or heard) at an ordinary pace: the place to go back to after losing the thread. */
  steady(): number | null;
  /** Words a minute lately, by eye; 0 until there is a minute of reading to go by. */
  pace(): number;
  /** Is someone reading or listening right now? */
  active(): boolean;
  /** The place being read now: the word being heard, the guide's sentence, else the top line on screen. */
  here(): number;
  /** The same when it is known exactly (listening, a guide), else null. */
  exact(): number | null;
  /** The same, only when the person put it there themselves: what may be saved as where they stopped. */
  chosen(): number | null;
  /** A part that knows exactly what is being read (a guide, one sentence at a time) says so while it is on.
   *  `chosen` is for a part that can also put its mark somewhere by itself. */
  follow(place: () => number | null, chosen?: () => number | null): () => void;
  /** Called about once a second while someone is reading or listening. */
  on(fn: () => void): () => void;
  stop(): void;
}

export function makeAttention(api: Pick<KitApi, "position" | "text" | "narrator" | "progress">, o: { win?: Window; now?: () => number } = {}): Attention {
  const win = o.win ?? window, doc = win.document, now = o.now ?? Date.now;
  const read: Amount = { ms: 0, words: 0 }, heard: Amount = { ms: 0, words: 0 };
  const sources: { place: () => number | null; chosen: () => number | null }[] = [], listeners = new Set<() => void>();
  let lastInput = now(), lastTick = now(), steadyAt: number | null = null, goodMs = 0;
  let recent: Amount[] = [];
  const playing = () => api.narrator.state().playing;
  const marked = (how: "place" | "chosen") => {
    const voice = api.narrator.state();
    if (voice.playing && !voice.aside) { const at = api.narrator.at(); if (at) return at[0]; }
    for (let i = sources.length - 1; i >= 0; i--) { const at = sources[i][how](); if (at !== null) return at; }
    return null;
  };
  const exact = () => marked("place");
  const here = () => exact() ?? api.position().offset;
  // The stretch being read: where it began, how long ago (reading time only), and by eye or by ear.
  let from = here(), ms = 0, ear = playing(), seen = from, movingFor = 0;
  const active = () => playing() || (doc.visibilityState !== "hidden" && now() - lastInput < IDLE_MS);

  /** The place moved on from `from` to `to`: does that stretch count? */
  function settle(to: number) {
    const words = to > from ? wordsBetween(api.text(), from, to) : 0, wpm = words / Math.max(1 / 60, ms / 60_000), total = ear ? heard : read;
    if (wpm <= MAX_WPM) {
      total.ms += ms; total.words += words;
      if (words && wpm >= LOW && wpm <= HIGH) {
        goodMs += ms;
        if (goodMs >= STEADY_MS) steadyAt = to;
        if (!ear) recent = [...recent.slice(-39), { ms, words }];
      } else if (to < from) goodMs = 0; // read again: the thread was lost before this
    } else goodMs = 0;
    from = to; ms = 0; movingFor = 0;
  }

  /** On the last screen (or the only one) nothing moves any more, so its words count as time goes by, at the reader's own pace. */
  function tail(): number {
    const tall = doc.documentElement.scrollHeight, atEnd = api.progress >= 0.995 || (tall > 0 && win.innerHeight >= tall - 2);
    if (ear || !atEnd || exact() !== null) return 0;
    return Math.min(wordsBetween(api.text(), from), Math.floor((ms / 60_000) * (pace() || WPM)));
  }
  const pace = () => { const t = recent.reduce((a, x) => a + x.ms, 0), w = recent.reduce((a, x) => a + x.words, 0); return t >= 60_000 ? Math.round(w / (t / 60_000)) : 0; };

  function tick() {
    const t = now(), step = Math.min(t - lastTick, TICK * 2);
    lastTick = t;
    if (!active()) return;
    const by = playing();
    if (by !== ear) { settle(seen); ear = by; from = seen = here(); }
    const at = here();
    ms += step;
    // Still scrolling: wait until it rests, or for a few seconds when it moves along by itself.
    if (at !== seen) { movingFor += step; seen = at; if (movingFor >= 4000) settle(at); }
    else if (at !== from) settle(at);
    for (const fn of [...listeners]) fn();
  }
  const touched = () => { lastInput = now(); };
  const kinds = ["scroll", "wheel", "touchstart", "touchmove", "pointerdown", "pointermove", "keydown"] as const;
  kinds.forEach((k) => win.addEventListener(k, touched, { passive: true, capture: true }));
  const back = () => { if (doc.visibilityState !== "hidden") { touched(); lastTick = now(); } };
  doc.addEventListener("visibilitychange", back);
  const timer = win.setInterval(tick, TICK);

  return {
    // Time spent on the page in front of you counts straight away, before it is scrolled past.
    get read() { return ear ? { ...read } : { ms: read.ms + ms, words: read.words + tail() }; },
    get heard() { return ear ? { ms: heard.ms + ms, words: heard.words } : { ...heard }; },
    steady: () => steadyAt,
    pace, active, here, exact, chosen: () => marked("chosen"),
    follow(place, chosen = place) { const source = { place, chosen }; sources.push(source); return () => { const i = sources.indexOf(source); if (i >= 0) sources.splice(i, 1); }; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop() { win.clearInterval(timer); kinds.forEach((k) => win.removeEventListener(k, touched, { capture: true })); doc.removeEventListener("visibilitychange", back); listeners.clear(); },
  };
}
