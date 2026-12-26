// The one place the reading aids agree on: the sentence, phrase or paragraph being read. Dynamic highlighting marks
// it, the spotlight lights it, the ruler lies on it. It goes along however someone reads: with the arrows, by
// tapping a word, by scrolling, by letting it move on by itself, or by ear.
import type { Place } from "../../lib/search";
import type { ReadingModes } from "../../lib/types";
import type { KitApi } from "../kit";
import { unitsOf, type UnitKind } from "../units";
import { bringBy, glideBy, inReach, restOf, type Box, type View } from "./band";
import { makeEyes } from "./eyes";
import { timeFor } from "./timing";
import { slowFactor } from "../language/hard";

export interface Reading {
  /** What is being read, or null when nothing was marked yet. */
  unit: Place | null;
  /** It moves on by itself. */
  moving: boolean;
  /** The voice leads (or has just paused there), so the guide's own buttons aren't needed. */
  voice: boolean;
}
export const NOTHING: Reading = { unit: null, moving: false, voice: false };

export interface GuideHost {
  api: KitApi;
  modes(): ReadingModes;
  onChange(now: Reading): void;
  /** There is nothing after (1) or before (-1) this. */
  onEnd(by: 1 | -1): void;
  /** Someone is doing something else: words are selected, a sheet is open, another tab is in front. */
  busy(): boolean;
}
export type Guide = ReturnType<typeof makeGuide>;

/** Scrolling is over when nothing has moved for this long. */
const REST_MS = 220;
/** The page has reached its new place by then. */
const GLIDE_MS = 1200;
/** To look up from the button to the text after pressing play. */
const LOOK_UP_MS = 700;
/** While scrolling, the spotlight looks for its paragraph this often at most. */
const LOOK_MS = 120;
/** The header's height with a little air. */
const HEADER = 60;

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The part of the window that the bars leave free. */
export function freeView(): View {
  const height = window.innerHeight, dock = document.querySelector(".rx-dock")?.getBoundingClientRect().top;
  return { top: HEADER, bottom: Math.min(height, dock || height), height };
}

export function makeGuide(host: GuideHost) {
  const { api } = host, eyes = makeEyes(api);
  let now = NOTHING;
  /** The person has done something. Until then the item is still opening, and going back to where they stopped. */
  let used = false;
  /** The page was moved by hand since the place was set, so the place may be out of sight. */
  let away = false;
  let scrolling = false, lookedAt = 0;
  /** The mark was put there by scrolling or a new shape, not by someone: it says nothing about where they stopped. */
  let guessed = false;
  let restTimer: ReturnType<typeof setTimeout> | undefined, moveTimer: ReturnType<typeof setTimeout> | undefined, shapeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The page is on its way to where the guide sent it. */
  let glide: { to: number; until: number } | null = null;
  const gliding = () => (glide = glide && Date.now() < glide.until ? glide : null);
  /** Until then someone else moves the page (a jump to a chapter, a new text size): that isn't scrolling away. */
  let jumping = 0;
  /** Where the page was when a paragraph was picked on purpose. A nudge doesn't take the spotlight off it. */
  let held: number | null = null;

  const guided = () => host.modes().guide !== "off", wanted = () => guided() || host.modes().spotlight;
  const speaking = () => api.narrator.state().playing;
  const kind = (voice = now.voice): UnitKind => { const g = host.modes().guide; return g !== "off" ? g : voice ? "sentence" : "paragraph"; };
  const at = (offset: number, voice = false) => unitsOf(api).at(offset, kind(voice), host.modes().phrase);

  // A new text size or window: the page goes to the place, not the place to the page. (Only looked at while there is a
  // place: measuring a long book takes a while, and not everybody uses these aids.)
  const shapeNow = () => { const css = getComputedStyle(api.root); return [api.root.clientWidth, css.fontSize, css.lineHeight, css.fontFamily, css.letterSpacing, css.wordSpacing].join(" "); };
  let shape = "";

  function change(patch: Partial<Reading>) {
    const next = { ...now, ...patch };
    if (next.unit) shape ||= shapeNow();
    if (next.unit === now.unit && next.moving === now.moving && next.voice === now.voice) return;
    now = next;
    host.onChange(now);
  }
  /** Marks a place that was reached on purpose. */
  function set(patch: Partial<Reading>) { guessed = false; away = false; held = gliding()?.to ?? window.scrollY; change(patch); }

  /** Where it is on the screen, or will be once the page has stopped gliding. Null when it can't be measured. */
  function boxOf(p: Place): Box | null {
    const b = api.rangeAt(p[0], p[1])?.getBoundingClientRect(), ahead = (gliding()?.to ?? window.scrollY) - window.scrollY;
    return b && b.height ? { top: b.top - ahead, bottom: b.bottom - ahead } : null;
  }
  const inSight = (p: Place) => { const b = boxOf(p); return !b || inReach(b, freeView()); };
  /** The place that was set, unless the page has been scrolled on without it. */
  const here = () => (now.unit && (!away || inSight(now.unit)) ? now.unit : null);

  function scroll(dy: number) {
    const from = gliding()?.to ?? window.scrollY, to = Math.max(0, Math.min(document.documentElement.scrollHeight - window.innerHeight, from + dy));
    if (Math.abs(to - from) < 2) return;
    glide = { to, until: Date.now() + GLIDE_MS };
    window.scrollTo({ top: to, behavior: calm() ? "auto" : "smooth" });
  }
  /** Lets the page glide until this can be read comfortably. */
  function bring(p: Place, by: 1 | -1) {
    const b = boxOf(p);
    if (b) scroll(guided() ? glideBy(b, freeView(), by) : bringBy(b, freeView()));
  }

  // Moving on by itself.
  function wait(extra = 0) {
    clearTimeout(moveTimer);
    const p = now.unit;
    if (!p || !now.moving) return;
    const u = unitsOf(api), block = u.blockAt(p[0])!, list = u.of(block, kind(), host.modes().phrase), b = boxOf(p), v = freeView();
    // Something taller than the window is read a windowful at a time.
    const parts = b ? Math.max(1, Math.ceil((b.bottom - b.top) / Math.max(1, v.bottom - v.top))) : 1;
    const ms = timeFor(u.text(p), host.modes().wpm, { lang: u.lang, heading: block.heading, last: p === list[list.length - 1] }) * (host.modes().slowHard ? slowFactor(api, p[0]) : 1);
    moveTimer = setTimeout(goOn, ms / parts + extra);
  }
  function goOn() {
    if (host.busy()) pause();
    else if (scrolling) moveTimer = setTimeout(goOn, REST_MS);
    else step(1);
  }
  function pause() { clearTimeout(moveTimer); change({ moving: false }); }
  function play() {
    if (!guided() || speaking()) return;
    const unit = here() ?? at(eyes());
    if (!unit) return;
    used = true;
    bring(unit, 1);
    set({ unit, moving: true, voice: false });
    wait(LOOK_UP_MS);
  }

  /** One on or back, and returns where that is. It goes from the one that was reached, or from where the eyes are if the page has moved on. */
  function step(by: 1 | -1): Place | null {
    used = true;
    const last = here(), box = last && boxOf(last), v = freeView();
    const more = box ? restOf(box, v, by, parseFloat(getComputedStyle(api.root).lineHeight) || 30) : 0;
    if (more) { scroll(more); set({ voice: false }); wait(); return last; }
    const from = last ?? at(eyes());
    if (!from) return null;
    // Under a title the text starts further down than where the eyes would be: the first step goes to its first words.
    const start = last ? null : boxOf(from), unread = by > 0 && !!start && start.top > v.height * 0.45;
    const to = unread ? from : unitsOf(api).step(from[0], by, kind(false), host.modes().phrase);
    if (!to) { pause(); host.onEnd(by); return null; }
    bring(to, by);
    set({ unit: to, voice: false });
    wait();
    return to;
  }

  /** Straight to a place someone pointed at. The page stays where it is. */
  function put(offset: number) {
    const unit = at(offset);
    if (!unit || !wanted()) return;
    used = true;
    set({ unit, voice: false });
    wait();
  }

  /** The person moves the page: whatever the guide was doing with it is over. */
  function taken() { used = true; glide = null; jumping = 0; }
  /** The page has moved (once a frame at most). */
  function moved() {
    if (gliding()) {
      if (Math.abs(window.scrollY - glide!.to) < 2) glide = null;
      return;
    }
    if (Date.now() < jumping) { held = window.scrollY; return; }
    away = true;
    if (!wanted() || speaking()) return;
    if (!used) { rested(); return; }
    scrolling = true;
    clearTimeout(restTimer);
    restTimer = setTimeout(rested, REST_MS);
    if (!guided() && Date.now() - lookedAt > LOOK_MS) look();
  }
  function rested() {
    scrolling = false;
    if (!wanted() || speaking()) return;
    if (!guided()) look();
    else if (!here()) { clearTimeout(moveTimer); set({ unit: at(eyes()), moving: false, voice: false }); guessed = true; }
  }
  /** The spotlight without the guide: the paragraph at the reading place, also while scrolling. */
  function look() {
    lookedAt = Date.now();
    if (held !== null && Math.abs(window.scrollY - held) < window.innerHeight * 0.15) return;
    held = null;
    guessed = true;
    change({ unit: at(eyes()), voice: false });
  }

  /** The page is going to this place (contents, search, a highlight, Back): so does the guide. */
  function jump(offset: number) {
    if (speaking()) return;
    clearTimeout(moveTimer);
    glide = null; jumping = Date.now() + GLIDE_MS;
    set({ unit: at(offset), moving: false, voice: false });
  }

  /** The words being read aloud. */
  function hear(place: Place) {
    if (!wanted() && !host.modes().ruler) return;
    clearTimeout(moveTimer);
    set({ unit: at(place[0], true), moving: false, voice: true });
  }
  /** Listening is over (not only paused): on from there by eye. */
  function hush() { if (now.voice) set({ unit: now.unit && at(now.unit[0]), voice: false }); }

  /** The settings have changed. What was being read stays the place, in whatever size it is marked now. */
  function tune() {
    const spoken = wanted() && speaking() ? api.narrator.at() : null, from = here()?.[0] ?? (wanted() ? eyes() : null);
    if (spoken) { hear(spoken); return; }
    const kept = !!here() && !guessed;
    if (from !== null) { set({ unit: at(from, now.voice), moving: now.moving && guided() }); guessed = !kept; }
    wait();
  }

  /** The page was laid out again. */
  function reshaped() {
    if (!now.unit || !wanted()) { shape = ""; return; }
    const was = shape;
    shape = shapeNow();
    if (was === shape || speaking()) return;
    clearTimeout(shapeTimer);
    if (!used) { rested(); return; }
    jumping = Date.now() + REST_MS * 2;
    shapeTimer = setTimeout(() => { if (now.unit && !inSight(now.unit)) bring(now.unit, 1); }, REST_MS);
  }

  return {
    /** Where someone is reading, as a text offset. */
    place: () => now.unit?.[0] ?? null,
    /** The same, only when someone put it there: by stepping, pointing, listening or letting it move on. */
    chosen: () => (guessed ? null : now.unit?.[0] ?? null),
    boxOf, step, put, play, pause, jump, hear, hush, tune, moved, taken, reshaped,
    toggle() { if (now.moving) pause(); else play(); },
    stop() { [restTimer, moveTimer, shapeTimer].forEach(clearTimeout); },
  };
}
