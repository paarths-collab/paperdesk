// Marks drawn over the text without touching it (the browser's custom highlights). A browser that doesn't have them
// gets a class on the paragraph instead: rough, but it still shows the place.
import { useLayoutEffect } from "react";
import type { Place } from "../../lib/search";
import { useReader } from "../reader";
import { unitsOf } from "../units";

export const canDraw = (): boolean => typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;

/** Draws ::highlight(name) on these stretches of text, in place of where it was. Of two marks on the same words, the higher priority wins. */
export function draw(name: string, ranges: (AbstractRange | null)[], priority = 0): void {
  if (!canDraw()) return;
  const there = ranges.filter((r) => r !== null);
  if (!there.length) { CSS.highlights.delete(name); return; }
  const mark = new Highlight(...there);
  mark.priority = priority;
  CSS.highlights.set(name, mark);
}
export const erase = (...names: string[]) => names.forEach((n) => draw(n, []));

/** Says something about the page on <html>, for the styles. Written only when it changes: the browser goes through the whole page again then. */
export function tell(what: "dimmed" | "nobold", on: boolean): void {
  const { dataset } = document.documentElement;
  if (on === what in dataset) return;
  if (on) dataset[what] = "on"; else delete dataset[what];
}

/** Keeps a mark on one place, and takes it away with the component. */
export function useMark(name: string, place: Place | null, priority = 0): void {
  const { api } = useReader();
  useLayoutEffect(() => { draw(name, api && place ? [api.rangeAt(place[0], place[1])] : [], priority); }, [api, name, place, priority]);
  useLayoutEffect(() => () => erase(name), [name]);
  useParagraphClass(name, canDraw() ? null : place);
}

/** The class `name` on the paragraph with this place, for as long as it is there. */
export function useParagraphClass(name: string, place: Place | null): void {
  const { api } = useReader();
  useLayoutEffect(() => {
    if (!api || !place) return;
    const el = unitsOf(api).blockAt(place[0])?.el;
    el?.classList.add(name);
    return () => el?.classList.remove(name);
  }, [api, name, place]);
}
