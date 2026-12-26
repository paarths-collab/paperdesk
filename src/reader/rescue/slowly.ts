// "Read it slowly": one passage read aloud at a calm pace, and then silence. The person's own speed comes back after it.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import type { Here } from "../passage";
import { useKitEvent, useReader } from "../reader";

const SLOW = 0.75, SLOWEST = 0.5;
/** Three quarters of an ordinary pace, or of their own when that is slower already. */
export const slowRate = (own: number) => Math.max(SLOWEST, Math.min(SLOW, own * SLOW));

export interface Slowly {
  on: boolean;
  /** The word being read, as a place in the item. */
  word: Place | null;
  /** This device has no voice: the words are only marked. */
  silent: boolean;
  start(): void;
  stop(): void;
}
export function useSlowly({ start: from, end }: Pick<Here, "start" | "end">): Slowly {
  const { api, toast, narr } = useReader(), [on, setOn] = useState(false), [word, setWord] = useState<Place | null>(null);
  const own = useRef<number | null>(null);
  const stop = useCallback(() => {
    const rate = own.current;
    if (rate === null || !api) return;
    own.current = null;
    api.narrator.stop();
    api.narrator.setRate(rate);
    setOn(false); setWord(null);
  }, [api]);
  const start = () => {
    if (!api || own.current !== null) return;
    const rate = api.narrator.state().rate;
    api.narrator.setRate(slowRate(rate));
    own.current = rate;
    // Straight to the voice: asked as a command, a window underneath would take it for "read this to me" and go on with the text.
    api.narrator.playAt(from, end);
    if (api.narrator.state().active) setOn(true); else { stop(); toast("There are no words to read here"); }
  };
  const past = () => (api?.narrator.at()?.[0] ?? 0) >= end;
  // The voice tells of a word or a paragraph just before it says it, so it is stopped right after that.
  useKitEvent("word", (w) => { if (own.current === null) return; if (w && past()) queueMicrotask(stop); else setWord(w); });
  useKitEvent("narration", (s) => {
    if (own.current === null) return;
    if (s.playing && past()) queueMicrotask(stop);
    // It came to the end by itself, or was paused somewhere else.
    if (!s.playing) setTimeout(() => { if (own.current !== null && api && !api.isDestroyed() && !api.narrator.state().playing) stop(); }, 100);
  });
  // Moving on to another passage, or leaving.
  useEffect(() => () => { if (api && !api.isDestroyed()) stop(); }, [api, stop, from, end]);
  return { on, word, silent: on && narr?.mode === "sim", start, stop };
}
