// Hearing one thing someone says: with the browser's own speech recognition where it has one, else by recording it and
// having the server turn it into words. Never on by itself: a tap starts it, and a pause or a second tap ends it.
import { apiFetch } from "../../lib/workspace";

export interface Listening {
  /** What was said ("" when nothing was). */
  heard: Promise<string>;
  /** Ends it now and takes what there is. */
  finish(): void;
  /** Ends it and throws it away. */
  cancel(): void;
}
export interface Ears {
  /** "browser": the browser's own recognition. "server": a recording, sent to be written down. */
  kind: "browser" | "server";
  listen(lang: string): Listening;
}

export class HearError extends Error {}
const BLOCKED = "The microphone is blocked. Allow it for this site in your browser, then try again.";

interface Recognition {
  lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Scope = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

function browserEars(Make: new () => Recognition): Ears {
  return {
    kind: "browser",
    listen(lang) {
      const r = new Make();
      r.lang = lang;
      r.interimResults = false;
      r.maxAlternatives = 1;
      r.continuous = false; // it stops by itself at a pause
      let said = "", cancelled = false;
      const heard = new Promise<string>((resolve, reject) => {
        r.onresult = (e) => { said = e.results[0]?.[0]?.transcript ?? ""; };
        r.onerror = (e) => {
          if (e.error === "no-speech" || e.error === "aborted") return;
          reject(new HearError(e.error === "not-allowed" || e.error === "service-not-allowed" ? BLOCKED
            : e.error === "network" ? "Speech recognition needs a connection." : e.error === "language-not-supported" ? "This browser can’t hear that language."
              : "That couldn’t be heard. Try again."));
        };
        r.onend = () => resolve(cancelled ? "" : said.trim());
        try { r.start(); } catch { reject(new HearError("That couldn’t be started. Try again.")); }
      });
      return { heard, finish: () => r.stop(), cancel: () => { cancelled = true; r.abort(); } };
    },
  };
}

/** The longest an order can be, and how long a quiet ends it. */
const MOST_MS = 10_000, QUIET_MS = 1500;

/** Calls `ended` once there has been sound and then quiet. Returns how to stop watching. */
function watchQuiet(stream: MediaStream, ended: () => void): () => void {
  if (typeof AudioContext === "undefined") return () => {};
  const context = new AudioContext(), analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let spoke = false, quiet = 0;
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(data);
    const loud = data.some((v) => Math.abs(v - 128) > 8);
    if (loud) { spoke = true; quiet = 0; } else if (spoke && (quiet += 100) >= QUIET_MS) ended();
  }, 100);
  return () => { clearInterval(timer); void context.close().catch(() => {}); };
}

function serverEars(): Ears {
  return {
    kind: "server",
    listen() {
      let stop = () => {}, cancelled = false;
      const heard = (async () => {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (e) {
          throw new HearError((e as { name?: string })?.name === "NotFoundError" ? "No microphone was found." : BLOCKED);
        }
        const release = () => stream.getTracks().forEach((t) => t.stop());
        if (cancelled) { release(); return ""; }
        const recorder = new MediaRecorder(stream), pieces: Blob[] = [];
        const done = new Promise<void>((resolve) => { recorder.ondataavailable = (e) => { if (e.data.size) pieces.push(e.data); }; recorder.onstop = () => resolve(); });
        stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
        const unwatch = watchQuiet(stream, () => stop()), most = setTimeout(() => stop(), MOST_MS);
        recorder.start();
        await done;
        clearTimeout(most);
        unwatch();
        release();
        if (cancelled || !pieces.length) return "";
        const type = (pieces[0].type || recorder.mimeType || "audio/webm").split(";")[0];
        let response: Response;
        try { response = await apiFetch("/api/transcribe", { method: "POST", headers: { "content-type": type }, body: new Blob(pieces, { type }) }); } catch { throw new HearError("Couldn’t reach the server to write that down."); }
        const body = (await response.json().catch(() => ({}))) as { text?: unknown; error?: unknown };
        if (!response.ok) throw new HearError(typeof body.error === "string" ? body.error : "That couldn’t be written down. Try again.");
        return typeof body.text === "string" ? body.text.trim() : "";
      })();
      return { heard, finish: () => stop(), cancel: () => { cancelled = true; stop(); } };
    },
  };
}

/** How this device can hear, or null when it can't. `server`: a recording may be sent to be written down. */
export function earsFor(server: boolean, scope: Scope = window as unknown as Scope): Ears | null {
  const Make = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  if (Make) return browserEars(Make);
  return server && typeof MediaRecorder !== "undefined" && navigator.mediaDevices && "getUserMedia" in navigator.mediaDevices ? serverEars() : null;
}
