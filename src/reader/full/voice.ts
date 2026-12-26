// Reading aloud in the window. The sentence follows the voice, with the word marked, and stepping by hand takes the
// voice along. A table, code, a picture without words to it and a source on a line of its own have their turn in
// silence: they are there to be looked at, and nothing is passed over.
import { useEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import { SPOKEN_WPM } from "../narrator";
import { useKitEvent, useReader } from "../reader";
import { stepMs } from "./pace";
import type { Step, Steps } from "./steps";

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

/** `onTop`: nothing lies over the window. What is read meanwhile (an explanation, slowly) isn't the window's to follow. */
export function useVoice(steps: Steps, step: Step | null, onTop: boolean, show: (s: Step) => void, finish: () => void): Voice {
  const r = useReader(), api = r.api!, { narrator } = api, playing = !!r.narr?.playing, rate = r.narr?.rate || 1;
  const [silent, setSilent] = useState(false), [word, setWord] = useState<Place | null>(null);
  const now = useRef({ step, playing, ours: false, timer: 0 }).current;
  now.step = step;

  /** Does the voice read these words? (Of a table or code it only says that there is one.) */
  const spoken = (s: Step) => s.end > s.start && s.stop.kind !== "table" && s.stop.kind !== "code"
    && !!narrator.blocks[narrator.indexAt(s.stop.holder)]?.contains(s.stop.holder);
  const turn = (s: Step) => { now.step = s; show(s); };

  function say(s: Step) {
    window.clearTimeout(now.timer);
    setWord(null);
    turn(s);
    const aloud = spoken(s);
    setSilent(!aloud);
    if (aloud) { narrator.playAt(s.start); return; }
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
      for (let n = 0; s && n < 40; n++, s = s === to ? null : steps.after(s)) if (!spoken(s)) { say(s); return false; }
    }
    turn(to);
    return true;
  }

  useKitEvent("word", (place) => setWord(onTop && place && follow(place[0]) ? place : null));
  useKitEvent("narration", (s) => {
    // Read to the very end, not just stopped: it can be closed or left for other reasons.
    const finished = now.playing && !s.playing && s.ended === "text";
    now.playing = s.playing;
    if (!onTop) return;
    // It tells where it is with every sentence, also when it doesn't tell the words.
    if (s.playing) { const at = narrator.at(); if (at) follow(at[0]); }
    if (!finished) return;
    // Its last words are said. A picture or a source after them still has its turn.
    let left = now.step && steps.after(now.step);
    while (left && spoken(left)) left = steps.after(left);
    if (left) say(left); else finish();
  });
  useEffect(() => () => { window.clearTimeout(now.timer); if (now.ours && now.playing && !api.isDestroyed()) narrator.pause(); }, [api, narrator, now]);

  return { on: silent || playing, word, say, stop, start(s) { now.ours = true; say(s); } };
}
