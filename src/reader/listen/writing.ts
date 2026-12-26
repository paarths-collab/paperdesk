// The voice waits while somebody writes: a note on a highlight, the notepad, a question in the panel. Listening and
// writing at once is hard. It goes on where it was once they have left what they were writing in, unless they have gone
// on somewhere else meanwhile: then it stays quiet, so that it never takes them back. (The sheets that ask for reading or
// writing are seen to in rescue/Rescue.tsx.)
import { useEffect, useRef } from "react";
import { useKitEvent, useReader } from "../reader";
import { inSight } from "./place";

const FIELD = "textarea, [contenteditable=true], [contenteditable='']";
/** What a field belongs to: while the keyboard is anywhere in there, they are still at it. */
const HOME = ".kit-pop, .rp-body";
/** A field that is closed with its window doesn't say goodbye, so it is looked at now and then. */
const LOOK_MS = 400;

export function useWaitsForWriting(): void {
  const r = useReader(), { api } = r, sheet = useRef(r.sheet);
  sheet.current = r.sheet;
  /** Drops what is owed: they read on in a window, or the page was sent to another place. */
  const forget = useRef(() => {});
  useKitEvent("jump", () => forget.current());
  useEffect(() => { if (r.window) forget.current(); }, [r.window]);
  useEffect(() => {
    if (!api) return;
    const voice = api.narrator;
    // `seen`: its sentence was on the screen when it stopped, so it has to be there still.
    let at: { home: Element; owed: boolean; seen: boolean } | null = null, timer = 0, pressed = false;
    forget.current = () => { if (at) at.owed = false; };
    const inView = () => { const { sentence } = voice.state(); return !!sentence && inSight(api, sentence); };
    function look() {
      if (!at) return;
      // Started again by hand: from then on it is theirs.
      if (voice.state().playing) at.owed = false;
      // (Not between the press of a button and its click: pressing Listen must not find it reading already and pause it.)
      if (pressed || sheet.current || (at.home.isConnected && at.home.contains(document.activeElement))) return;
      const { owed, seen } = at;
      at = null;
      window.clearInterval(timer);
      // (Scrolled away from by hand, it would take them back.)
      if (owed && voice.state().active && !voice.state().playing && (!seen || inView())) { r.emit("carryOn", {}); voice.play(); }
    }
    function writing(target: EventTarget | null) {
      const home = target instanceof Element ? target.closest(FIELD)?.closest(HOME) : null;
      if (!home || at?.home === home) return;
      const owed = voice.state().playing || !!at?.owed, seen = at?.owed ? at.seen : inView();
      if (voice.state().playing) voice.pause();
      window.clearInterval(timer);
      at = { home, owed, seen };
      timer = window.setInterval(look, LOOK_MS);
    }
    const typed = (e: Event) => writing(e.target);
    // A window for a new note is there to be written in. Elsewhere the cursor alone says nothing: it is put there for them.
    const opened = (e: Event) => { if (e.target instanceof Element && e.target.closest('.kit-pop[aria-label="Note"]')) writing(e.target); };
    const down = () => { pressed = true; }, up = () => { pressed = false; };
    const on: [string, (e: Event) => void][] = [["input", typed], ["click", typed], ["focusin", opened], ["pointerdown", down], ["pointerup", up], ["pointercancel", up]];
    on.forEach(([name, fn]) => document.addEventListener(name, fn, true));
    return () => { window.clearInterval(timer); on.forEach(([name, fn]) => document.removeEventListener(name, fn, true)); };
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
}
