// The page goes along with the voice, and never pulls against the reader. The words being said are kept in the middle
// of the page, in a few soft moves rather than line by line. Someone who scrolls away finds the page where they put
// it; the voice reads on by itself until they come back to it, by scrolling there or with the button that offers it.
import { useEffect, useRef, useState } from "react";
import { paging } from "../pages/paging";
import type { Place } from "../../lib/search";
import type { KitApi } from "../kit";
import { useKitEvent, useReader, useReaderEvent } from "../reader";

/** Something on the screen, in pixels from the top of the window. */
export interface Lines { top: number; bottom: number }
/** What following needs to know of the page and can do with it. */
export interface Page {
  /** The part of the window the text can be read in: below the header, above the bars at the bottom. */
  view(): Lines;
  /** Where some words (or the picture they belong to) are now. */
  lines(p: Place): Lines | null;
  /** Moves the page softly until the line these words begin on is `y` from the top of the window. */
  bring(p: Place, y: number): void;
  /** Not now: words are being selected, a note is being written, a finger is on the page. */
  busy(): boolean;
}
/** Which way the voice is from here, for someone who scrolled away. */
export type Away = "up" | "down" | null;

export interface Follow {
  readonly away: Away;
  /** Someone started the voice: the page goes with it. */
  begin(): void;
  /** These words are being said now. */
  heard(p: Place | null): void;
  /** The page was scrolled by hand (or by another part of the reader), so far up (less than 0) or down. */
  scrolled(by: number): void;
  /** Back to the voice. */
  back(): void;
  /** The voice goes on by itself: the page stays where it is, and offers the way back if the voice is elsewhere. */
  stay(): void;
}

/** Scrolling back by more than this share of the page means: I want to see something up here. */
const BACK = 0.15;

export function makeFollow(page: Page, changed: () => void): Follow {
  let now: Place | null = null, away: Away = null;
  /** They scrolled back a little. The voice's line is still on the page, but further down, and isn't chased. */
  let held = false;
  const go = (to: Away) => { if (to !== away) { away = to; changed(); } };
  /** Where the words are: off the page, or how far down it (0 the top, 1 the bottom). */
  function where(): { off: Away; low: number; tall: number; view: Lines } | null {
    const at = now && page.lines(now), view = page.view(), height = Math.max(1, view.bottom - view.top);
    if (!at) return null;
    // Of a long passage the first lines have to be in sight.
    const first = Math.min(at.bottom, at.top + height / 4);
    return { off: at.top < view.top - 2 ? "up" : first > view.bottom ? "down" : null, low: (at.bottom - view.top) / height, tall: (at.bottom - at.top) / height, view };
  }
  /** The first line to a third of the way down, or higher up when it's a long passage. */
  function bring(w = where()) {
    if (!w || !now) return;
    const height = w.view.bottom - w.view.top;
    page.bring(now, w.view.top + height * Math.max(0.04, Math.min(1 / 3, 0.94 - w.tall)));
  }
  return {
    get away() { return away; },
    begin() { held = false; go(null); },
    heard(p) {
      now = p;
      const w = where();
      if (!w) return;
      // The voice has come to where they are looking, or gone out of sight while the page was left alone.
      if (away || held || page.busy()) { if (w.off || away) go(w.off); if (!w.off && w.low <= 2 / 3) held = false; return; }
      if (w.off || w.low > 2 / 3) bring(w);
    },
    scrolled(by) {
      const w = where();
      if (!w) return;
      // (Scrolling down until the voice comes into sight again is something else: that is going back to it.)
      held = !w.off && !away && w.low > 2 / 3 && (held || -by > (w.view.bottom - w.view.top) * BACK);
      go(w.off);
    },
    back() { held = false; go(null); bring(); },
    stay() { const w = where(); if (w) go(w.off); },
  };
}

/** A move of ours takes about this long; scrolling that goes on belongs to it as long as there is no longer pause in it
 *  and it only comes nearer to its goal (give or take a few lines). Anything else is a jump by the reader or another part. */
const GLIDE_MS = 700, PAUSE_MS = 160, ASIDE = 80;
/** Nobody has scrolled for this long, so the page may move by itself again. */
const REST_MS = 700;
/** The button back appears after a moment, not while a jump is still on its way to where the voice is. */
const SETTLE_MS = 600;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** The page of the reader that is open, and who is moving it. */
function watchPage(api: KitApi, onScroll: (by: number) => void): Page & { stop(): void } {
  const end = new AbortController(), on = { signal: end.signal, passive: true, capture: true } as const;
  let ours = 0, goal = 0, lastY = window.scrollY, fromY = lastY, byHand = 0, finger = false, stop = -1, whole: Element | null = null;
  const theirs = () => { ours = 0; };
  const gliding = (y: number) => Date.now() < ours && y > Math.min(lastY, goal) - ASIDE && y < Math.max(lastY, goal) + ASIDE;
  window.addEventListener("scroll", () => {
    const t = Date.now(), y = window.scrollY;
    if (gliding(y)) ours = Math.max(ours, t + PAUSE_MS);
    else {
      theirs();
      if (t - byHand > REST_MS) fromY = lastY;
      byHand = t;
      onScroll(y - fromY);
    }
    lastY = y;
  }, on);
  window.addEventListener("wheel", theirs, on);
  window.addEventListener("touchmove", theirs, on);
  window.addEventListener("touchstart", () => { finger = true; }, on);
  for (const kind of ["touchend", "touchcancel"]) window.addEventListener(kind, (e) => { finger = (e as TouchEvent).touches?.length > 0; }, on);
  window.addEventListener("keydown", (e) => { if (SCROLL_KEYS.has(e.key)) theirs(); }, on);
  // The scroll bar belongs to the page as a whole.
  window.addEventListener("pointerdown", (e) => { if (e.target === document.documentElement) theirs(); }, on);
  return {
    view() {
      // When pages are turned, the page says where its words are.
      const paged = paging.view();
      if (paged) return paged;
      const height = window.innerHeight, header = document.querySelector(".rd-studio .strip, .rd-pocket .top")?.getBoundingClientRect(), dock = document.querySelector(".rx-dock")?.getBoundingClientRect();
      // (A header that isn't sticky scrolls away; one that is hidden has no height.)
      const top = Math.max(0, header?.bottom ?? 0) + 8, bottom = (dock && dock.top > height / 2 ? dock.top : height) - 8;
      return { top, bottom };
    },
    lines([start, end]) {
      const { index } = api.narrator.state();
      // (Of code nothing is read, so there is no place for a word of it. A letter in the same typeface is read like any text.)
      if (index !== stop) { const el = api.narrator.blocks[index]; stop = index; whole = el?.matches("figure, table, img") || (el?.matches("pre") && start === end) ? el : null; }
      if (whole) return whole.getBoundingClientRect();
      const y = api.yOf(start), near = y !== null && Math.abs(y - window.scrollY) < window.innerHeight * 2;
      if (y === null) return null;
      if (!near) return { top: y - window.scrollY, bottom: y - window.scrollY + 24 };
      const box = api.rangeAt(start, Math.max(start + 1, end))?.getBoundingClientRect();
      // Words that aren't shown have no place to go to.
      return box?.height ? { top: box.top, bottom: box.bottom } : null;
    },
    bring(p, y) {
      const at = this.lines(p), last = document.documentElement.scrollHeight - window.innerHeight;
      if (!at) return;
      // On the last page there is nowhere to go.
      const line = whole ? (api.yOf(p[0]) ?? 0) - window.scrollY : at.top, to = Math.max(0, Math.min(last, window.scrollY + at.top - y));
      if (Math.abs(to - window.scrollY) < 4) return;
      // It is on its way there. (Asked again with every word, the browser would start the glide anew each time.)
      if (gliding(window.scrollY) && Math.abs(to - goal) < ASIDE) return;
      ours = Date.now() + GLIDE_MS;
      goal = to;
      lastY = window.scrollY;
      const turned = paging.show(p[0]);
      if (turned !== null) { goal = turned; return; }
      api.goTo(p[0], { remember: false, share: (y + line - at.top) / window.innerHeight });
    },
    busy() {
      const sel = window.getSelection(), y = window.scrollY;
      // (The browser tells of a jump one frame late. Until then the page is only somewhere else than it was.)
      const jumped = Math.abs(y - lastY) > 2 && !gliding(y);
      // (Under one sentence at a time and its like, the window looks after the page.)
      return finger || jumped || Date.now() - byHand < REST_MS || !!document.querySelector(".kit-pop, .rx-full") || (!!sel && !sel.isCollapsed && api.root.contains(sel.anchorNode));
    },
    stop: () => end.abort(),
  };
}

/** Keeps the voice in view while it reads. `away`: someone scrolled away from it, and which way it is from there. */
export function useFollow(): { away: Away; back(): void } {
  const { api } = useReader(), [away, setAway] = useState<Away>(null), before = useRef({ playing: false, sentence: -1 });
  const at = useRef<Follow | null>(null);
  useEffect(() => {
    if (!api) return;
    let timer = 0;
    // (Once it is paused, scrolling on is just reading. Someone who was away by then can still go back to the voice.)
    const watched = watchPage(api, (by) => { if (api.narrator.state().playing || follow.away) follow.scrolled(by); });
    const follow = (at.current = makeFollow(watched, () => { clearTimeout(timer); timer = window.setTimeout(() => setAway(follow.away), follow.away ? SETTLE_MS : 0); }));
    // Nothing moves in a tab that nobody sees. Back in it, the page is where the voice is.
    const seen = () => { if (document.visibilityState !== "hidden" && api.narrator.state().playing) follow.heard(api.narrator.at()); };
    document.addEventListener("visibilitychange", seen);
    return () => { watched.stop(); clearTimeout(timer); document.removeEventListener("visibilitychange", seen); at.current = null; setAway(null); };
  }, [api]);
  // (A passage read as help doesn't take the page with it.)
  const hear = () => { if (document.visibilityState !== "hidden" && !api?.narrator.state().aside) at.current?.heard(api?.narrator.at() ?? null); };
  useKitEvent("word", (w) => { if (w && api?.narrator.state().playing) hear(); });
  // (Not a new start, so that what follows doesn't take them back.)
  useReaderEvent("carryOn", () => { before.current = { ...before.current, playing: true }; at.current?.stay(); });
  useKitEvent("narration", (s) => {
    const was = before.current, sentence = s.sentence?.[0] ?? -1;
    before.current = { playing: s.playing, sentence };
    if (!s.active) { at.current?.begin(); return; }
    // Pressing Listen, or stepping while it is paused, means: here.
    if (s.playing ? !was.playing : sentence !== was.sentence) at.current?.begin();
    if (s.playing || sentence !== was.sentence) hear();
  });
  // A new text size or a turned phone moves every line.
  useKitEvent("layout", () => { if (api?.narrator.state().playing) hear(); });
  return { away, back: () => at.current?.back() };
}
