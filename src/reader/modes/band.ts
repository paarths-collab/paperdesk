// Where on the screen reading is comfortable. The guide lets the page rest while what it marks stays in the middle
// band of the window, and moves it on in one go when it leaves, so the text doesn't crawl under someone's eyes with
// every sentence. It never moves the page against the way someone reads: after a jump that put a heading at the top,
// they walk down from there. All numbers are pixels from the top of the window.

export interface Box { top: number; bottom: number }
/** The part of the window that no bar covers, and the window's height. */
export interface View extends Box { height: number }

/** The band, as shares of the window. */
const FROM = 0.25, TO = 0.6;
/** Where a unit is put when the page moves on, and when it goes back (lower, so the lines before it are in sight). */
const ON = 0.3, BACK = 0.45;
/** Kept free of the bars. */
const GAP = 14;

/** Heights for a unit's first line: as high as it goes, and the band from its highest to its lowest place. All of it is in the band, or at least in sight, if it fits. */
function heights(unit: Box, { top, bottom, height: h }: View) {
  const tall = unit.bottom - unit.top, least = top + GAP, low = Math.max(least, Math.min(bottom - GAP - tall, Math.max(h * TO - tall, h * ON)));
  const high = Math.min(low, Math.max(least, h * FROM));
  return { least, high, low, at: (share: number) => Math.min(low, Math.max(high, h * share)) };
}
/** How far to scroll so that this can be read comfortably, coming from above (1) or below (-1). 0: it is fine where it is. */
export function glideBy(unit: Box, view: View, by: 1 | -1): number {
  const { least, high, low, at } = heights(unit, view);
  const fine = by > 0 ? unit.top >= least - 2 && unit.top <= low + 2 : unit.top >= high - 2 && unit.bottom <= view.bottom - GAP + 2;
  return fine ? 0 : Math.round(unit.top - at(by > 0 ? ON : BACK));
}
/** How far to scroll to bring a paragraph to the reading place. It is the same height every time, so nobody has to look for it. */
export const bringBy = (unit: Box, view: View): number => Math.round(unit.top - heights(unit, view).at(ON));

/** Is this still where someone could be reading it? If not, the page has been scrolled on without it. */
export const inReach = (unit: Box, view: View): boolean => unit.bottom > view.height * 0.18 && unit.top < view.height * 0.75;

/** What is left of something taller than the window: how far to scroll to the next part of it (0: its end is in sight). */
export function restOf(unit: Box, view: View, by: 1 | -1, line: number): number {
  const page = view.bottom - view.top - GAP * 2, hidden = by > 0 ? unit.bottom - (view.bottom - GAP) : view.top + GAP - unit.top;
  if (hidden <= 2 || unit.bottom - unit.top <= page) return 0;
  // Two lines stay in sight, to find the place again.
  return Math.round(by * Math.min(hidden, Math.max(line, page - line * 2)));
}
