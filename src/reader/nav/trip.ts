// When "Back to where you were" shows, as plain rules. A trip is the places someone left one after the other
// (reading, then a chapter, then a footnote in it), so Back can be pressed as often as they left.

export interface Trip {
  /** The places left, as text offsets, the latest last. */
  places: number[];
  /** Far enough from the latest one that a way back is worth showing. */
  away: boolean;
  /** Seconds read since the latest one was left. */
  read: number;
}
export type TripEvent =
  | { type: "left"; from: number }
  | { type: "back" }
  /** How far the page is now from the place left last, in windows. */
  | { type: "moved"; windows: number }
  /** Called once a second while someone is reading. */
  | { type: "read" }
  | { type: "dismissed" };

export const HOME: Trip = { places: [], away: false, read: 0 };
/** Reading on for this long means someone has settled in the new place. */
export const SETTLED = 30;
/** Further than this is away; nearer than the second one is back. */
const AWAY = 0.75, BACK = 0.35;

export function trip(t: Trip, e: TripEvent): Trip {
  // (The same place twice in a row is one place.)
  if (e.type === "left") return t.places[t.places.length - 1] === e.from ? t : { places: [...t.places, e.from], away: false, read: 0 };
  if (e.type === "dismissed") return HOME;
  if (!t.places.length) return t;
  const before: Trip = { places: t.places.slice(0, -1), away: false, read: 0 };
  if (e.type === "back") return before;
  if (e.type === "read") return !t.away ? t : t.read + 1 >= SETTLED ? HOME : { ...t, read: t.read + 1 };
  // Scrolled back by themselves: that place needs no button any more.
  if (t.away) return e.windows < BACK ? before : t;
  return e.windows > AWAY ? { ...t, away: true } : t;
}

export const showsBack = (t: Trip): boolean => t.away && t.places.length > 0;
