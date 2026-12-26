// Where the reader is on the page right now, and how fast they read. A voice or a guide knows the place exactly;
// for someone reading off the screen it is worked out from the lines they can see and the time they have had.
import { WPM } from "../../lib/reading";
import { countWords, type KitApi } from "../kit";
import { lookingAt } from "../passage";
import type { Reader } from "../reader";
import { eyesAt } from "./stopping";

type Eyes = Pick<Reader, "api" | "attention">;

/** What the browser's voices read in a minute at their normal speed. */
const SPOKEN_WPM = 165;
/** The room the bars at the bottom take. */
const BARS = 100;

/** The reader's speed in letters a millisecond: the voice's while it speaks, else their pace here, else their own of the last weeks (`own`, words a minute). */
export function speedOf({ api, attention }: Eyes, own: number): number {
  if (!api) return WPM / 10_000;
  const voice = api.narrator.state(), wpm = voice.playing ? SPOKEN_WPM * voice.rate : attention?.pace() || own || WPM;
  return (wpm * api.text().length) / Math.max(1, api.totalWords) / 60_000;
}

/** On the last screen, or the only one: nothing moves any more. */
export const atEnd = (api: KitApi): boolean => api.progress >= 0.995 || window.innerHeight >= document.documentElement.scrollHeight - 2;

/** The last line that can be seen. */
function bottomOf(api: KitApi, top: number): number {
  const box = api.root.getBoundingClientRect(), x = Math.max(0, Math.min(window.innerWidth - 1, box.left + Math.min(box.width / 2, 300)));
  if (box.bottom <= window.innerHeight) return api.text().length;
  for (let y = window.innerHeight - BARS; y > window.innerHeight / 2; y -= 24) { const at = api.offsetAt(x, y); if (at >= 0) return at; }
  return top;
}

/** The place being read. `still` is how long the page has stood still (reading time only). */
export function placeOf(r: Eyes, still: number, speed: number): number {
  const { api, attention } = r;
  if (!api || !attention) return 0;
  const exact = attention.exact();
  if (exact !== null) return exact;
  const top = attention.here();
  return Math.round(eyesAt({ top, eyes: lookingAt(r), bottom: bottomOf(api, top), ms: still, speed }));
}

/** Words of this screen, from its `top` line, that have probably been read by now. The tracker counts them only once they are scrolled past (and by itself on the last screen). */
export function pendingWords({ api, attention }: Eyes, top: number, still: number, speed: number): number {
  if (!api || !attention || attention.exact() !== null || atEnd(api)) return 0;
  const to = eyesAt({ top, eyes: top, bottom: bottomOf(api, top), ms: still, speed });
  return countWords(api.text().slice(top, to));
}

/** A choice longer than this is no short session any more. */
const LONG_MINUTES = 45;
export interface Part { /** The heading ("" when it has none). */ title: string; end: number; minutes: number; /** It is the section after this one. */ next: boolean; /** The item isn't in sections: this is all that is left. */ whole: boolean }
/** What is left of this section, or up to the end of the next one when this is nearly over. Null when there is no sensible choice. */
export function sectionAhead(api: Pick<KitApi, "sections">, place: number, speed: number): Part | null {
  const all = api.sections(), now = all.findIndex((s) => s.start <= place && s.end > place);
  if (now < 0) return null;
  for (const [i, s] of all.slice(now, now + 2).entries()) {
    const minutes = Math.round((s.end - place) / speed / 60_000);
    if (minutes >= 1) return minutes <= LONG_MINUTES ? { title: s.el ? s.title : "", end: s.end, minutes, next: i > 0, whole: all.length === 1 } : null;
  }
  return null;
}
