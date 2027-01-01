// Finger tracking: the phrase under the finger (or the mouse) is marked as it slides along a line, the way many people
// keep their place on paper. Up and down still scrolls the page, and holding still selects words as always.
import { useEffect, useRef } from "react";
import type { Place } from "../../lib/search";
import { useReader } from "../reader";
import { unitsOf } from "../units";
import { pointedAt } from "./eyes";
import { choosing } from "./useGuide";

/** A finger has to go this far sideways, and further than up or down, before it counts as following a line. */
const SLIDE = 8;
/** People slide just under the words, to see them: look this share of a line higher than the finger. */
const ABOVE = 0.35;

/** Calls `onPoint` with the phrase under the finger and the exact place in the text, or with null when a mouse starts to select. */
export function Finger({ onPoint }: { onPoint(phrase: Place | null, offset: number, by: string): void }) {
  const { api, settings } = useReader();
  const latest = useRef({ onPoint, size: 0 });
  latest.current = { onPoint, size: settings.modes.phrase };
  useEffect(() => {
    if (!api) return;
    const { root } = api;
    let frame = 0, x = -1, y = -1, by = "";
    /** Where a finger went down, and whether it has started to follow a line. */
    let start: { x: number; y: number } | null = null, sliding = false;
    const look = () => {
      frame = 0;
      const line = by === "mouse" ? 0 : (parseFloat(getComputedStyle(root).lineHeight) || 30) * ABOVE;
      const offset = choosing(root) ? -1 : pointedAt(api, x, y - line);
      const phrase = offset < 0 ? null : unitsOf(api).at(offset, "phrase", latest.current.size);
      if (phrase) latest.current.onPoint(phrase, offset, by);
    };
    const down = (e: PointerEvent) => { sliding = false; start = e.pointerType === "mouse" || !e.isPrimary ? null : { x: e.clientX, y: e.clientY }; };
    const move = (e: PointerEvent) => {
      // The browser also says "moved" when the page went by under a mouse that lies still.
      if (e.clientX === x && e.clientY === y) return;
      x = e.clientX; y = e.clientY; by = e.pointerType;
      if (by === "mouse") { if (e.buttons) { latest.current.onPoint(null, -1, by); return; } }
      else if (!sliding) {
        const dx = start ? Math.abs(x - start.x) : 0;
        if (!start || dx < SLIDE || dx < Math.abs(y - start.y)) return;
        sliding = true;
      }
      frame ||= requestAnimationFrame(look);
    };
    root.addEventListener("pointerdown", down, { passive: true });
    root.addEventListener("pointermove", move, { passive: true });
    return () => { cancelAnimationFrame(frame); root.removeEventListener("pointerdown", down); root.removeEventListener("pointermove", move); };
  }, [api]);
  return null;
}
