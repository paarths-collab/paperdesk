// Connects the guide (guide.ts) to the page: scrolling, jumps, listening, and everything that makes it wait.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useKitEvent, useReader, type Reader } from "../reader";
import { useGivesBack } from "../waiting";
import { makeGuide, NOTHING, type Guide } from "./guide";

/** Are words in the text selected? */
export function choosing(root: Element | null | undefined): boolean {
  const sel = window.getSelection();
  return !!sel && !sel.isCollapsed && !!root?.contains(sel.anchorNode);
}
/** Is something open over the page: a sheet, the pop-up of a highlight, a menu? (Closed sheets stay in the page as inert.) */
export const covered = (): boolean => !!document.querySelector("[role=dialog]:not([inert]), [role=menu]");
/** Is someone doing something else? Then the words must not move on without them. */
const busy = (r: Reader): boolean => document.hidden || !!r.sheet || (r.panel.open && r.size === "phone") || choosing(r.api?.root) || covered();

/** The sheets of the reading help (rescue/Rescue.tsx): what moved by itself goes on after them. */
const HELP = new Set(["rescue", "explain", "recap", "digest", "visual"]);
const SCROLL_KEYS = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "];

export function useGuide() {
  const r = useReader(), { api, attention } = r, m = r.settings.modes, on = m.guide !== "off", wanted = on || m.spotlight;
  const latest = useRef(r);
  latest.current = r;
  const [now, setNow] = useState(NOTHING), [guide, setGuide] = useState<Guide | null>(null);

  useLayoutEffect(() => {
    if (!api) return;
    const g = makeGuide({
      api, modes: () => latest.current.settings.modes, onChange: setNow, busy: () => busy(latest.current),
      onEnd: (by) => latest.current.toast(by > 0 ? "That’s the end of the text" : "This is the beginning"),
    });
    setGuide(g);
    return () => { g.stop(); setGuide(null); setNow(NOTHING); };
  }, [api]);
  useLayoutEffect(() => { guide?.tune(); }, [guide, m.guide, m.phrase, m.spotlight, m.wpm]);

  useKitEvent("move", () => guide?.moved());
  useKitEvent("layout", () => guide?.reshaped());
  useKitEvent("jump", (offset) => guide?.jump(offset));
  // (A passage read as help isn't where they are.)
  useKitEvent("word", (place) => { if (place && !api?.narrator.state().aside) guide?.hear(place); });
  useKitEvent("narration", (s) => { if (!s.active) guide?.hush(); });
  // Some voices don't say which word they are at. The narrator knows the sentence, so it is asked now and then.
  useEffect(() => attention?.on(() => { const n = api?.narrator, voice = n?.state(), at = voice?.playing && !voice.aside ? n!.at() : null; if (at) guide?.hear(at); }), [api, attention, guide]);
  // What the reading time, the saved place and "this part" go by.
  useEffect(() => (attention && guide && on ? attention.follow(guide.place, guide.chosen) : undefined), [attention, guide, on]);

  useEffect(() => {
    if (!guide) return;
    const taken = (e: Event) => { if (!(e instanceof KeyboardEvent) || SCROLL_KEYS.includes(e.key)) guide.taken(); };
    const kinds = ["wheel", "touchmove", "keydown"] as const;
    kinds.forEach((k) => window.addEventListener(k, taken, { passive: true }));
    return () => kinds.forEach((k) => window.removeEventListener(k, taken));
  }, [guide]);

  // (Not while the sheet of a short session is open: “5 more minutes” is pressed there.)
  useGivesBack({
    covered: !!r.sheet && (HELP.has(r.sheet) || r.sheet === "session"),
    moving: () => (now.moving ? true : null), pause: () => guide?.pause(), resume: () => guide?.play(),
  });

  useEffect(() => {
    if (!guide || !now.moving) return;
    const check = () => { if (busy(latest.current)) guide.pause(); };
    check();
    document.addEventListener("selectionchange", check);
    document.addEventListener("visibilitychange", check);
    return () => { document.removeEventListener("selectionchange", check); document.removeEventListener("visibilitychange", check); };
  }, [guide, now.moving, r.sheet, r.panel.open]);
  useAwake(now.moving);

  return { ...now, guide, on, wanted };
}

/** Keeps the screen from going dark while the words move on by themselves: nobody touches it then. */
function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null, live = true;
    // Refused when the battery is low: then the screen just does what it always does.
    navigator.wakeLock.request("screen").then((l) => { if (live) lock = l; else void l.release(); }, () => {});
    return () => { live = false; void lock?.release(); };
  }, [on]);
}
