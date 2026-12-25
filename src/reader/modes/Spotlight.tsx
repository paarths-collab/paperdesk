// Spotlight: everything but what is being read is dimmed, enough to keep the eyes from wandering and not so much that
// the rest can't be found again. Only the text around the window is touched, however long the item is.
import { useEffect, useLayoutEffect, useState } from "react";
import type { Place } from "../../lib/search";
import { useReader } from "../reader";
import { dimmed, meet, outside } from "./near";
import { draw, erase, tell, useParagraphClass } from "./paint";
import type { Near } from "./useNear";

/** The page rests somewhere else when what is being read has been out of sight for this long. */
const GONE_MS = 500;
/** What stays bright: what is being read. Null when the page rests somewhere else, say while the voice goes on: then
 *  all of it is bright. (While the page is only passing by nothing changes, or it would flicker.) */
export function useLit(on: boolean, unit: Place | null, near: Near | null): Place | null {
  const away = on && !!unit && !!near && !meet(unit, near.place), [gone, setGone] = useState(false);
  useEffect(() => {
    if (!away) { setGone(false); return; }
    const t = setTimeout(() => setGone(true), GONE_MS);
    return () => clearTimeout(t);
  }, [away, near]);
  return on && !(away && gone) ? unit : null;
}

export function Spotlight({ lit, near }: { lit: Place | null; near: Near | null }) {
  const { api, list } = useReader();
  useLayoutEffect(() => {
    if (!api || !near) return;
    const dim = dimmed(near.place, lit);
    draw("kit-dim", dim.map(([a, b]) => api.rangeAt(a, b)), 2);
    // The person's own highlights step back together with their words.
    const own = lit ? api.highlights.flatMap(({ _pos: p }) => (p && meet(p, near.place) ? outside(p, lit) : [])) : [];
    draw("kit-veil", own.map(([a, b]) => api.rangeAt(a, b)), 1);
    tell("dimmed", dim.length > 0);
  }, [api, near, lit, list]);
  useLayoutEffect(() => () => { erase("kit-dim", "kit-veil"); tell("dimmed", false); }, []);
  useParagraphClass("kit-lit", lit);
  return null;
}
