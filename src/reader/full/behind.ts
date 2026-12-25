// The page behind the window. It is kept at the place reached, so that place is saved as always, also when the tab is
// closed with the window open, and closing the window leads back to exactly there.
import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { Place } from "../../lib/search";
import type { Highlight as Row } from "../../lib/types";
import type { KitApi } from "../kit";
import { useKitEvent, useReader } from "../reader";
import { useHidden } from "./hooks";

/** The sentence reached, in speed reading also the words in view; `end` when the last card is shown. */
export interface Reached { sentence: Place; words?: Place; end?: boolean }
const placeOf = (r: Reached) => (r.end ? r.sentence[1] : (r.words ?? r.sentence)[0]);

/** From the top of a line to about its middle. */
const HALF_LINE = 12;
/** How far down the window a place is put: where lookingAt (passage.ts) looks, so whatever is opened next starts at this place too. */
const shareOf = (api: KitApi, at: number) => 0.3 + 0.4 * Math.min(1, at / Math.max(1, api.text().length)) - HALF_LINE / Math.max(1, window.innerHeight);
/** Puts the page at a place at once. (api.goTo glides there, which nobody would see and which ends too late.) */
function put(api: KitApi, r: Reached): void {
  if (r.end) { window.scrollTo(0, document.documentElement.scrollHeight); return; }
  const at = placeOf(r), y = api.yOf(at);
  if (y !== null) window.scrollTo(0, Math.max(0, Math.round(y - window.innerHeight * shareOf(api, at))));
}
/** The same, put right over the next few frames: the parts of a long book get their real height only when they are in view. */
function settle(api: KitApi, r: Reached, then: () => void): void {
  let frames = api.root.querySelector(".rd-part") ? 5 : 1, over = false;
  const off = api.on("jump", () => { over = true; });
  const again = () => {
    if (over || api.isDestroyed()) { off(); return; }
    put(api, r);
    if (frames-- > 0) requestAnimationFrame(again); else { off(); then(); }
  };
  again();
}

/** Saves the place the page is at. The engine points at the page to see which words are at the top (kit.js), so what lies over it steps aside for a moment. */
function save(api: KitApi): void {
  const over = [...document.querySelectorAll<HTMLElement>(".rx-full,.rx-scrim")];
  over.forEach((el) => { el.style.pointerEvents = "none"; });
  api.savePosition();
  over.forEach((el) => { el.style.pointerEvents = ""; });
}

/** A short flash on the sentence, stronger on the words that were in view, so eyes find their place. */
function flash(api: KitApi, r: Reached): void {
  const sentence = api.rangeAt(...r.sentence), anchor = sentence && api.anchorFrom(sentence), words = r.words && api.rangeAt(...r.words);
  if (anchor) api.flash(anchor as Row); // it only looks at the words and where they are
  if (!words || typeof Highlight === "undefined") return;
  CSS.highlights.set("full-now", new Highlight(words));
  setTimeout(() => CSS.highlights.delete("full-now"), 1300);
}

/** Where a window was closed. Opening one again without having scrolled goes on from the same sentence. */
export interface Left { offset: number; y: number }

/** A window that closes this soon (ms) after the page was sent somewhere was closed for that. */
const AT_ONCE = 400;

/**
 * Keeps the page at the place in `reached` while a window is open, tells the reader where that is, and goes there
 * with a flash when the window goes away. (Not when another part closed it to take someone elsewhere: to a place in
 * a recap, or to where the next session begins.) Call what it returns when the place changed: the page follows
 * within `wait` milliseconds, however often it is called.
 */
export function useBehind(reached: RefObject<Reached | null>, onLeft: (at: Left) => void): (wait?: number) => void {
  const { api, attention } = useReader(), next = useRef({ timer: 0, due: 0 }), moved = useRef(false), sent = useRef(-Infinity), left = useRef(onLeft);
  left.current = onLeft;
  useEffect(() => attention?.follow(() => reached.current && placeOf(reached.current)), [attention, reached]);
  const keep = useCallback(() => { if (api && reached.current && !api.isDestroyed()) { put(api, reached.current); save(api); } }, [api, reached]);
  useHidden(keep);
  useEffect(() => {
    window.addEventListener("pagehide", keep);
    return () => window.removeEventListener("pagehide", keep);
  }, [keep]);
  // The engine is about to save the place itself, as after any scroll. This comes first, and sees the words.
  useKitEvent("move", () => { if (moved.current) queueMicrotask(() => { moved.current = false; if (api && !api.isDestroyed()) save(api); }); });
  useKitEvent("jump", () => { sent.current = performance.now(); });
  useEffect(() => () => {
    window.clearTimeout(next.current.timer);
    next.current.timer = 0;
    const r = reached.current;
    if (!api || !r || api.isDestroyed() || performance.now() - sent.current < AT_ONCE) return;
    settle(api, r, () => {
      const at = placeOf(r);
      left.current({ offset: at, y: window.scrollY });
      if (r.end) return;
      // The page is there already. This tells everyone else: a guide on the page goes along.
      api.goTo(at, { remember: false, share: shareOf(api, at) });
      flash(api, r);
    });
  }, [api, reached]);
  return useCallback((wait = 900) => {
    const n = next.current, due = performance.now() + wait;
    if (n.timer && n.due <= due) return;
    window.clearTimeout(n.timer);
    n.due = due;
    n.timer = window.setTimeout(() => { n.timer = 0; if (api && reached.current && !api.isDestroyed()) { moved.current = true; put(api, reached.current); } }, wait);
  }, [api, reached]);
}
