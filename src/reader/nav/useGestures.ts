// Touch gestures in the article: where they are heard, where they must keep out of the way, and what they do.
import { useEffect, useRef } from "react";
import { gestureDoes, type CommandArg, type CommandId, type GestureId } from "../../lib/commands";
import type { KitApi } from "../kit";
import { useReader, type Reader } from "../reader";
import { makeGestures, type Finger, type Gesture } from "./gestures";

/** What a finger can press, open, type in or play. */
const CONTROLS = "a, button, input, textarea, select, label, summary, audio, video, iframe, [role=button], [contenteditable]:not([contenteditable=false]), [data-chart]";
/** These are about the line being read, not about where the finger was. */
const NOT_ABOUT_A_PLACE: readonly CommandId[] = ["next", "previous", "next-section", "previous-section", "back", "forward", "undo", "redo"];
/** The engine opens a highlight that was tapped right after the finger is lifted. A gesture comes after that. */
const AFTER_TAP_MS = 30;

type State = Pick<Reader, "settings" | "narr">;
/** What a gesture does right now ("" = nothing). Swipes that step only count when there is something to step through, and never while a finger is being followed along the line. */
export function gestureNow(id: GestureId, { settings, narr }: State): CommandId | "" {
  const does = gestureDoes(id, settings.gestures), swipe = id.startsWith("swipe");
  // Where pages are turned, a swipe turns them.
  if (swipe && (settings.modes.finger || document.documentElement.dataset.turn === "pages")) return "";
  if (swipe && (does === "next" || does === "previous") && settings.modes.guide === "off" && !narr?.active) return "";
  return does;
}

const selecting = () => { const s = window.getSelection(); return !!s && !s.isCollapsed && !!s.toString().trim(); };
/** Something between the finger and the article that scrolls sideways: a wide table, a line of code. */
function slides(el: Element, root: Element): boolean {
  for (let at: Element | null = el; at && at !== root; at = at.parentElement) {
    if (at.scrollWidth > at.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
  }
  return false;
}
/** May a touch that lands here become a gesture at all? */
function free(api: KitApi, target: EventTarget | null): boolean {
  return target instanceof Element && api.root.contains(target) && !target.closest(CONTROLS) && !slides(target, api.root) && !selecting() && !document.querySelector(".kit-pop");
}
const onHighlight = (api: KitApi, offset: number) => offset >= 0 && [...api.highlights, ...api.words].some((h) => h._pos && h._pos[0] <= offset && offset < h._pos[1]);

const finger = (t: Touch): Finger => ({ id: t.identifier, x: t.clientX, y: t.clientY });

export function useGestures(): void {
  const r = useReader(), { api } = r, latest = useRef(r);
  latest.current = r;

  useEffect(() => {
    if (!api) return;
    const touch = makeGestures({ width: () => window.innerWidth }), root = api.root;
    let ok = false, pen = false, t = 0;
    const act = (g: Gesture) => {
      const now = latest.current, does = gestureNow(g.id, now), offset = api.offsetAt(g.x, g.y);
      // A highlight has a tap of its own, which opens it. A swipe across one means what it always does; its place is where it began.
      if (!does || (!g.id.startsWith("swipe") && onHighlight(api, offset))) return;
      // Listening is paused from anywhere, and started at the words under the finger.
      const placed = offset >= 0 && !NOT_ABOUT_A_PLACE.includes(does) && !(does === "listen" && now.narr?.active);
      const arg: CommandArg = placed ? { offset } : {};
      t = window.setTimeout(() => { if (!api.isDestroyed() && !selecting()) now.run(does, arg); }, AFTER_TAP_MS);
    };
    // Before the engine hears of it: the tap that closes an open note is not the first half of a double tap.
    const onPointer = (e: PointerEvent) => { pen = e.pointerType === "pen"; if (document.querySelector(".kit-pop")) { ok = false; touch.forget(); } else if (e.isPrimary) ok = true; };
    const on = (e: TouchEvent) => {
      const type = e.type === "touchstart" ? "start" : e.type === "touchmove" ? "move" : e.type === "touchend" ? "end" : "cancel";
      // Zoomed in, a swipe moves the page about.
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.05;
      if (type === "start" && (!ok || pen || zoomed || latest.current.sheet || !free(api, e.target))) { ok = false; touch.forget(); }
      if (!ok) return;
      const g = touch.step({ type, t: e.timeStamp, fingers: [...e.touches].map(finger), changed: [...e.changedTouches].map(finger) });
      if (g && !selecting()) act(g);
    };
    const kinds = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
    document.addEventListener("pointerdown", onPointer, true);
    kinds.forEach((k) => root.addEventListener(k, on, { passive: true }));
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", onPointer, true); kinds.forEach((k) => root.removeEventListener(k, on)); };
  }, [api]);

  // The browser's own double-tap zoom and sideways swipe step aside while the same gesture means something here.
  const taps = !!gestureNow("double-tap", r), swipes = !!(gestureNow("swipe-left", r) || gestureNow("swipe-right", r));
  useEffect(() => {
    const html = document.documentElement, on = [taps && "taps", swipes && "swipes"].filter(Boolean).join(" ");
    if (on) html.dataset.gestures = on;
    return () => { delete html.dataset.gestures; };
  }, [taps, swipes]);
}
