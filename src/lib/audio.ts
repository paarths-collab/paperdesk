// Sound: what the paid voice says (asked for once, then kept on this device), playing it, the device's voices for two
// people, and the list of things to be read one after another.
import { textKey } from "./once";
import { getSound, putSound } from "./study";
import { apiFetch } from "./workspace";
import { isOnline } from "./online";
import type { Doc } from "./types";

/** The two people of a conversation, and the voice that reads an article. */
export type Speaker = "A" | "B" | "reader";

/** The server takes this much at a time. */
export const MAX_SAID = 2000;

const coming = new Map<string, Promise<Blob>>();

const soundKey = (text: string, voice: Speaker) => `say:${voice}:${textKey(text)}`;

async function fetchSound(docId: string, text: string, voice: Speaker): Promise<Blob> {
  const kept = await getSound(docId, soundKey(text, voice)).catch(() => undefined);
  if (kept) return kept.blob;
  if (!isOnline()) throw new Error("You’re offline, and this hasn’t been said in the paid voice before.");
  let response: Response;
  try {
    response = await apiFetch("/api/speech", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: text.slice(0, MAX_SAID), voice }) });
  } catch {
    throw new Error("Couldn’t reach Paperdesk’s server for the paid voice.");
  }
  if (!response.ok) {
    const said = await response.json().then((j: { error?: unknown }) => j.error, () => null);
    throw new Error(typeof said === "string" ? said : "The paid voice didn’t answer.");
  }
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith("audio/")) throw new Error("The paid voice sent no sound.");
  // No room to keep it: it still plays now.
  await putSound(docId, soundKey(text, voice), blob).catch(() => {});
  return blob;
}

/** The sound of some words in the paid voice. The same words are only paid for once. */
export function paidSound(docId: string, text: string, voice: Speaker): Promise<Blob> {
  const key = `${docId}:${soundKey(text, voice)}`;
  let one = coming.get(key);
  if (!one) coming.set(key, (one = fetchSound(docId, text, voice).finally(() => coming.delete(key))));
  return one;
}

/** One sound at a time, through one audio element (phones let a page go on with the element a tap has started). */
export interface SoundPlayer {
  /** Called during a tap, before the sound is there, so that it may play once it is. */
  prime(quiet: Blob): void;
  /** `interrupted`: the device paused it (a call, the headphones taken out). */
  play(sound: Blob, rate: number, on: { ended(): void; interrupted(): void; failed(): void }): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setRate(rate: number): void;
  /** Seconds played and in all (0 until known). */
  at(): { time: number; length: number };
  seek(time: number): void;
}

export function makeSoundPlayer(make: () => HTMLAudioElement = () => new Audio()): SoundPlayer {
  let element: HTMLAudioElement | null = null, url = "", ours = false;
  const audio = () => (element ??= make());
  const forget = () => { if (url) URL.revokeObjectURL(url); url = ""; };
  const hush = () => { ours = true; element?.pause(); };
  const detach = () => { const a = element; if (a) a.onended = a.onpause = a.onerror = null; };
  const start = (failed: () => void) => { ours = false; void Promise.resolve(audio().play()).catch((e: unknown) => { if ((e as { name?: string })?.name !== "AbortError") failed(); }); };
  let failedNow = () => {};
  return {
    prime(quiet) {
      if (element) return;
      const a = audio();
      url = URL.createObjectURL(quiet);
      a.src = url;
      start(() => {});
    },
    play(sound, rate, on) {
      detach();
      hush();
      forget();
      const a = audio();
      url = URL.createObjectURL(sound);
      a.src = url;
      a.playbackRate = rate;
      failedNow = on.failed;
      a.onended = () => on.ended();
      a.onerror = () => on.failed();
      a.onpause = () => { if (!ours && !a.ended) on.interrupted(); };
      start(on.failed);
    },
    pause: hush,
    resume() { if (element) start(failedNow); },
    stop() { detach(); hush(); forget(); element?.removeAttribute("src"); },
    setRate(rate) { if (element) element.playbackRate = rate; },
    at: () => ({ time: element?.currentTime || 0, length: element && Number.isFinite(element.duration) ? element.duration : 0 }),
    seek(time) { if (element) element.currentTime = time; },
  };
}

// ── Two voices of the device's own ──
export interface Pair {
  /** Null: no voice of this device reads the language. */
  voices: [SpeechSynthesisVoice, SpeechSynthesisVoice] | null;
  /** With one voice only, the second speaker is told apart by a higher pitch. */
  pitch: [number, number];
}
/** `fitting`: the voices for the language, best first. Only those on the device, so that nothing is sent anywhere;
 *  one over the internet is used when it is the one the person picked for reading. */
export function twoVoices(fitting: readonly SpeechSynthesisVoice[], picked = ""): Pair {
  const chosen = fitting.find((v) => v.name === picked);
  const usable = fitting.filter((v) => v.localService || v === chosen);
  const first = chosen ?? usable[0];
  if (!first) return { voices: null, pitch: [1, 1] };
  const second = usable.find((v) => v.name !== first.name);
  return second ? { voices: [first, second], pitch: [1, 1] } : { voices: [first, first], pitch: [0.95, 1.3] };
}

/** About how long some words take to say, in seconds. */
export const secondsFor = (text: string, rate = 1) => Math.max(1, (text.trim().split(/\s+/).length * 60) / (165 * rate));

// ── One after another ──
export interface Queue {
  ids: string[];
  /** Which of them is on. */
  at: number;
  /** "talk": a conversation where one has been made, else read aloud. */
  how: "read" | "talk";
  /** The one that is on has still to be started. */
  go?: boolean;
  /** How many were passed over on the way to it, to say so there. */
  skipped?: number;
}
const QUEUE = "paperdesk.playall";

/** Is there anything to listen to? Not in one that is gone, or of which only the title or a picture was saved. */
export const canBeHeard = (d: Pick<Doc, "deleted" | "words" | "text"> | undefined): boolean => !!d && !d.deleted && (d.words > 0 || !!d.text.trim());

export function readQueue(): Queue | null {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE) ?? "null") as Queue | null;
    if (!q || !Array.isArray(q.ids) || !q.ids.every((id) => typeof id === "string") || !Number.isInteger(q.at) || q.at < 0 || q.at >= q.ids.length) return null;
    return { ids: q.ids, at: q.at, how: q.how === "talk" ? "talk" : "read", ...(q.go ? { go: true } : {}), ...(Number.isInteger(q.skipped) && q.skipped! > 0 ? { skipped: q.skipped } : {}) };
  } catch {
    return null;
  }
}
export function writeQueue(q: Queue | null): void {
  try {
    if (q?.ids.length) localStorage.setItem(QUEUE, JSON.stringify(q)); else localStorage.removeItem(QUEUE);
  } catch { /* no room: the list lasts as long as this page */ }
}
/** The queue once the one that is on is over, or null when that was the last. */
export function nextInQueue(q: Queue): Queue | null {
  return q.at + 1 < q.ids.length ? { ...q, at: q.at + 1, go: true } : null;
}
