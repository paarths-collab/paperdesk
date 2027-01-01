// What the device does while the voice reads. The screen stays on: a phone that locks itself goes quiet. And the
// buttons on headphones, keyboards and the lock screen work, where the browser lets them.
import { useEffect, useRef } from "react";
import { useReader } from "../reader";

/** An iPhone or iPad (which calls itself a Mac). */
export const onApplePhone = (nav: Navigator = navigator) => /iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
export const canStayOn = () => "wakeLock" in navigator;

/** Keeps the screen on for as long as it is wanted. The browser lets go of it whenever the page is hidden. */
export function makeAwake(nav: Navigator = navigator, doc: Document = document): { want(on: boolean): void; stop(): void } {
  let wanted = false, asking = false, lock: WakeLockSentinel | null = null;
  async function ask() {
    if (!wanted || lock || asking || doc.visibilityState === "hidden" || !nav.wakeLock) return;
    asking = true;
    try {
      const got = await nav.wakeLock.request("screen");
      lock = got;
      got.addEventListener("release", () => { if (lock === got) lock = null; });
    } catch { /* Not allowed now (a battery that is almost empty): the screen goes dark as it always does. */ }
    asking = false;
    if (!wanted) letGo();
  }
  function letGo() { const had = lock; lock = null; had?.release().catch(() => {}); }
  const seen = () => void ask();
  doc.addEventListener("visibilitychange", seen);
  return {
    want(on) { wanted = on; if (on) void ask(); else letGo(); },
    stop() { wanted = false; letGo(); doc.removeEventListener("visibilitychange", seen); },
  };
}

/** Ten seconds of silence as a sound file. Browsers give those buttons only to a page that plays a sound of its own, and they don't count the voice as one. */
export function silence(): Blob {
  const rate = 8000, length = rate * 10, view = new DataView(new ArrayBuffer(44 + length));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + length, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true);
  // Plain sound, one channel, one byte a sample.
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, "data"); view.setUint32(40, length, true);
  new Uint8Array(view.buffer, 44).fill(128);
  return new Blob([view], { type: "audio/wav" });
}

export type Buttons = Partial<Record<MediaSessionAction, () => void>>;
/** The buttons on headphones and the lock screen. On iPhones the silent sound could get in the way of the voice, so they are left alone there. */
export function makeButtons(nav: Navigator = navigator): { set(state: "playing" | "paused" | "none", title?: string, artist?: string): void; does(b: Buttons): void; stop(): void } | null {
  if (!("mediaSession" in nav) || typeof MediaMetadata === "undefined" || onApplePhone(nav)) return null;
  const session = nav.mediaSession;
  let sound: HTMLAudioElement | null = null, url = "", mine: MediaSessionAction[] = [];
  const does = (b: Buttons) => {
    const all = Object.keys(b) as MediaSessionAction[];
    // A browser that doesn't know one of the buttons says so by throwing.
    for (const name of new Set([...mine, ...all])) try { session.setActionHandler(name, b[name] ?? null); } catch { /* it has no such button */ }
    mine = all;
  };
  return {
    does,
    set(state, title = "", artist = "") {
      if (state === "none" && !sound) return;
      if (state === "playing") {
        if (!sound) { url = URL.createObjectURL(silence()); sound = new Audio(url); sound.loop = true; }
        session.metadata = new MediaMetadata({ title, artist });
        sound.play().catch(() => { /* Not before the first tap on the page. The voice waits for that too. */ });
      } else sound?.pause();
      if (state === "none") session.metadata = null;
      session.playbackState = state;
    },
    stop() {
      does({});
      if (!sound) return;
      sound.pause(); sound.removeAttribute("src"); sound = null;
      URL.revokeObjectURL(url);
      session.metadata = null; session.playbackState = "none";
    },
  };
}

/** Both, for as long as the reader is open. */
export function useDevice(): void {
  const { api, doc, narr, run } = useReader(), latest = useRef({ api, run });
  latest.current = { api, run };
  const awake = useRef<ReturnType<typeof makeAwake> | null>(null), buttons = useRef<ReturnType<typeof makeButtons>>(null);
  useEffect(() => {
    const a = (awake.current = makeAwake()), b = (buttons.current = makeButtons());
    return () => { a.stop(); b?.stop(); awake.current = buttons.current = null; };
  }, []);
  const playing = !!narr?.playing, state = !narr?.active || narr.mode === "sim" ? "none" : playing ? "playing" : "paused";
  useEffect(() => { awake.current?.want(playing); }, [playing]);
  useEffect(() => {
    const b = buttons.current, n = () => latest.current.api?.narrator, playingNow = () => !!n()?.state().playing;
    if (!b) return;
    b.set(state, doc.title, doc.author || doc.siteName);
    b.does(state === "none" ? {} : {
      play: () => { if (!playingNow()) latest.current.run("listen"); }, pause: () => n()?.pause(), stop: () => n()?.stop(),
      nexttrack: () => n()?.next(), previoustrack: () => n()?.prev(), seekforward: () => n()?.skip(1), seekbackward: () => n()?.skip(-1),
    });
  }, [state, doc.title, doc.author, doc.siteName]);
}
