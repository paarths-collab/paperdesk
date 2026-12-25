// Reading aloud in the window. The sentence follows the voice, with the word marked, and stepping by hand takes the
// voice along. What the voice doesn't read (a picture, a table, the source of a quotation) has its turn in silence,
// so nothing is passed over.
import { useEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import { useKitEvent, useReader } from "../reader";
import { stepMs } from "./pace";
import type { Step, Steps } from "./steps";

/** Spoken words a minute at normal speed, and about how many characters that is a second. */
const SPOKEN_WPM = 165, CHARACTERS = 16;
/** No word heard of for this long: this voice doesn't say where it is. */
const NO_WORDS = 1600;
/** The longest it is quiet for a picture or a table: after more than this it would seem to have stopped. */
const QUIET = 10_000;

export interface Voice {
  on: boolean;
  /** The word being said, when the voice tells. */
  word: Place | null;
  /** Starts reading aloud here. Closing the window stops it (a voice that was already reading goes on). */
  start(s: Step): void;
  /** Goes on from this step instead. */
  say(s: Step): void;
  stop(): void;
}

export function useVoice(steps: Steps, step: Step | null, show: (s: Step) => void, finish: () => void): Voice {
  const r = useReader(), api = r.api!, { narrator } = api, playing = !!r.narr?.playing, rate = r.narr?.rate || 1;
  const [silent, setSilent] = useState(false), [word, setWord] = useState<Place | null>(null);
  const now = useRef({ step, playing, ours: false, wanted: 0, heard: 0, piece: -1, since: 0, timer: 0 }).current;
  now.step = step;

  /** Does the voice read these words? */
  const spoken = (s: Step) => !s.stop.whole && !s.stop.cite && !!narrator.blocks[narrator.indexAt(s.stop.holder)]?.contains(s.stop.holder);
  const turn = (s: Step) => { now.step = s; show(s); };

  function say(s: Step) {
    window.clearTimeout(now.timer);
    setWord(null);
    turn(s);
    const aloud = spoken(s);
    setSilent(!aloud);
    if (aloud) {
      // The voice takes a few short sentences in one breath, so it can begin a little before this one.
      now.wanted = s.start; now.heard = performance.now();
      narrator.playAt(s.start);
      return;
    }
    if (now.playing) narrator.pause();
    now.timer = window.setTimeout(() => { const next = steps.after(s); if (next) say(next); else { setSilent(false); finish(); } }, Math.min(QUIET, stepMs(steps, api.text(), s, SPOKEN_WPM * rate)));
  }
  function stop() {
    window.clearTimeout(now.timer);
    setSilent(false); setWord(null);
    if (now.playing) narrator.pause();
  }
  /** The voice is here. False when something it doesn't read comes first. */
  function follow(at: number): boolean {
    const to = steps.at(at), from = now.step;
    if (!to || to === from) return !!to;
    if (from && to.start > from.start) {
      let s = steps.after(from);
      for (let n = 0; s && s !== to && n < 40; n++, s = steps.after(s)) if (!spoken(s)) { say(s); return false; }
    }
    turn(to);
    return true;
  }

  useKitEvent("word", (place) => {
    if (!place || place[1] <= now.wanted) { setWord(null); return; }
    now.heard = performance.now();
    setWord(follow(place[0]) ? place : null);
  });
  useKitEvent("narration", (s) => {
    const finished = now.playing && !s.playing && !s.active;
    now.playing = s.playing;
    if (!finished) return;
    // Its last words are said. A picture or a source after them still has its turn.
    let left = now.step && steps.after(now.step);
    while (left && spoken(left)) left = steps.after(left);
    if (left) say(left); else finish();
  });
  // Many voices on phones don't tell which word they are at. Then the sentence follows by the clock: not exact, but
  // not left behind either.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const at = narrator.at(), t = performance.now();
      if (!at) return;
      if (at[0] !== now.piece) { now.piece = at[0]; now.since = t; }
      if (t - now.heard < NO_WORDS) return;
      const place = Math.min(at[1] - 1, at[0] + ((t - now.since) / 1000) * CHARACTERS * rate);
      if (place >= now.wanted) follow(place);
    }, 300);
    return () => window.clearInterval(timer);
  }, [playing, rate, narrator]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { window.clearTimeout(now.timer); if (now.ours && now.playing && !api.isDestroyed()) narrator.pause(); }, [api, narrator, now]);

  return { on: silent || playing, word, say, stop, start(s) { now.ours = true; say(s); } };
}
