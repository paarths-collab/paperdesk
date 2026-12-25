// Two windows that take the whole page away and leave only what matters: one sentence at a time (Sentence.tsx) and
// speed reading (SpeedReading.tsx). Both begin at the place being read, and closing them leads back to the place
// reached (behind.ts).
import { useEffect, useRef, useState } from "react";
import type { CommandArg } from "../../lib/commands";
import type { KitApi } from "../kit";
import { lookingAt, selected } from "../passage";
import { useCommand, useReader } from "../reader";
import type { Left } from "./behind";
import { Sentence } from "./Sentence";
import { SpeedReading } from "./SpeedReading";
import { stepsOf } from "./steps";

/** Read for less than this at the top of the page: someone has only just opened the item. */
const FRESH_MS = 15_000;

export function FullScreen() {
  const r = useReader(), { api, window: open, setSheet } = r, latest = useRef(r), left = useRef<Left | null>(null), known = useRef(false);
  latest.current = r;
  /** Where the window begins; `n` is new each time, so asking again from another place begins again there. */
  const [from, setFrom] = useState<{ n: number; api: KitApi; offset: number } | null>(null);

  /** The words selected, else the start of the sentence that was asked for, that a window was closed at a moment ago, or that is being read. */
  function startOf(reader: KitApi, asked?: number): number {
    const words = asked === undefined ? selected(reader) : null, { attention } = latest.current, old = left.current;
    if (words) return words.start;
    // Nobody is in the middle of an item that was opened just now, or that fits on one screen.
    const atTop = window.scrollY < 10 && ((attention?.read.ms ?? 0) < FRESH_MS || document.documentElement.scrollHeight <= window.innerHeight);
    const at = asked ?? attention?.exact() ?? (old && Math.abs(old.y - window.scrollY) < 2 ? old.offset : atTop ? 0 : lookingAt(latest.current));
    return stepsOf(reader).at(at)?.start ?? at;
  }
  function show(id: "sentence" | "speed", arg: CommandArg): boolean {
    if (!api) return false;
    if (r.sheet === id && arg.offset === undefined) { setSheet(null); return true; }
    // On opening an item the page first goes to where it was left, once its fonts are there (kit.js): wait for that.
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (api.isDestroyed()) return;
      const offset = startOf(api, arg.offset);
      window.getSelection()?.removeAllRanges();
      api.hideToolbar(); api.closePopover();
      setFrom((f) => ({ n: (f?.n ?? 0) + 1, api, offset }));
      setSheet(id);
    });
    return true;
  }
  useCommand("sentence", (arg) => show("sentence", arg));
  useCommand("speed", (arg) => show("speed", arg));
  const mine = open === "sentence" || open === "speed", ready = !!from && from.api === api;
  // The text was replaced under it (saved again from its site): there is no place to go on from.
  useEffect(() => { if (mine && from && !ready) setSheet(null); }, [mine, from, ready, setSheet]);
  if (!mine || !ready) return null;
  const onLeft = (at: Left) => { left.current = at; };
  return open === "sentence" ? <Sentence key={from.n} start={from.offset} known={known} onLeft={onLeft} /> : <SpeedReading key={from.n} start={from.offset} onLeft={onLeft} />;
}
