// “Say it”: speaking instead of typing, one way everywhere. With AI the recording is turned into text by the
// person's own server (lib/dictation.ts, as in notes: kept in Recovery whatever happens). Without it the browser's
// own speech recognition is used where it works on the device, or where the person agrees that it may send their
// voice away. Where neither can be done, only the recording is kept, and that is said.
import type { Hold } from "../../lib/aiHold";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useAiSettings } from "../../lib/ai";
import { useOnline } from "../../lib/online";
import { prefs } from "../../ui/prefs";
import { toast } from "../../ui/toast";
import { useVoiceInput, VoiceCard } from "../../ui/VoiceInput";
import "./say.css";

/** The parts of the browser's speech recognition that are used (TypeScript doesn't know it). */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Maker = (new () => Recognition) & { available?(o: { langs: string[]; processLocally: boolean }): Promise<string> };
const maker = (): Maker | undefined => {
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const onDevice = async (lang: string) => {
  try { return (await maker()?.available?.({ langs: [lang], processLocally: true })) === "available"; } catch { return false; }
};
/** The person said the browser may send their voice to whoever makes it. Kept on this device. */
const AGREED = "reader:browser-speech";

export interface Say {
  /** It is listening, or turning what was said into text. */
  busy: boolean;
  /** It waits for an answer to its question, so there is no second button to press meanwhile. */
  asking: boolean;
  start(): void;
  /** The recording card, a question or a few words about what happens. */
  ui: ReactNode;
}

/**
 * `onWords` gets what was said, as it can be turned into text; it may still be called while the part that asked is
 * being taken down. `hold`: why nothing of the item `docId` may be sent now (see aiHold.ts). A recording carries both.
 */
export function useSay(onWords: (text: string) => void, { lang, hold, docId }: { lang: string; hold: Hold; docId: string }): Say {
  const ai = useAiSettings(), online = useOnline();
  const voice = useVoiceInput("", async (text) => onWords(text), { docId, held: !!hold });
  const [listening, setListening] = useState(false), [asking, setAsking] = useState(false), [note, setNote] = useState("");
  const rec = useRef<Recognition | null>(null), active = useRef(true), words = useRef(onWords), phase = useRef(voice.phase), box = useRef<HTMLDivElement>(null);
  const unfinished = useRef(""); // what the browser has heard and not yet settled on
  words.current = onWords;
  phase.current = voice.phase;
  /** Keeps those words as they are. */
  const takeUnfinished = () => {
    const text = unfinished.current;
    unfinished.current = "";
    if (text && active.current) words.current(text);
  };
  // Closing doesn't wait for the browser, so what it has so far is taken. (Before the owner saves: a layout effect, and the first one.)
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      takeUnfinished();
      active.current = false;
      rec.current?.stop();
      if (phase.current === "transcribing") toast("Your recording and its text are kept in Recovery.");
    };
  }, []);
  const server = ai.enabled && ai.available && online && !hold;
  const busy = listening || (voice.phase !== "idle" && voice.phase !== "revealing");
  // The button that was pressed gives way to the card: the focus goes to the way to stop.
  const recording = listening || voice.phase === "recording";
  useEffect(() => { if (recording) box.current?.querySelector<HTMLElement>(".voice-card button")?.focus({ preventScroll: true }); }, [recording]);

  const listen = (local: boolean) => {
    const Maker = maker();
    if (!Maker) return;
    const r = (rec.current = new Maker());
    r.lang = /^hi\b/i.test(lang) ? "hi-IN" : navigator.language || "en-GB";
    r.continuous = true;
    r.interimResults = true;
    if (local) r.processLocally = true;
    r.onresult = (e) => {
      let heard = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim();
        if (!e.results[i].isFinal) heard = `${heard} ${text}`.trim();
        else if (active.current) words.current(text);
      }
      unfinished.current = heard;
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setNote(e.error === "not-allowed" ? "The microphone is blocked. Allow it for this site, then try again."
        : e.error === "no-speech" ? "Nothing was heard. Try again, a little closer." : "Your browser couldn’t turn that into words. What it did catch is kept. You can write the rest.");
    };
    r.onend = () => { takeUnfinished(); setListening(false); };
    try { r.start(); setListening(true); } catch { setNote("Your browser couldn’t start listening. You can write it instead."); }
  };
  const keepOnly = () => {
    setNote(`${hold === "away" ? "You keep this item away from AI, so your voice isn’t turned into text." : hold ? "Your voice can’t be turned into text until your other devices have been checked." : "Your voice can’t be turned into text now."} Only the recording is kept, in Recovery.`);
    voice.keep();
  };
  const start = () => {
    if (busy) return;
    setNote("");
    setAsking(false);
    if (server) return voice.record();
    void onDevice(lang).then((local) => {
      if (!active.current) return;
      if (local) listen(true);
      else if (!maker() || !online || hold) keepOnly();
      else if (prefs.get(AGREED)) listen(false);
      else setAsking(true);
    });
  };

  const card = listening ? { ...voice, phase: "recording" as const, localOnly: false, stream: undefined, stop: () => rec.current?.stop() } : voice;
  const ui = (
    <div className="say" ref={box}>
      {(listening || voice.phase !== "idle") && <VoiceCard voice={card} />}
      {server && voice.phase === "recording" && <p className="rx-note">When you stop, the recording is sent to be turned into text.</p>}
      {asking && (
        <div className="say-ask" role="group" aria-label="Turn speech into text">
          <p>Your browser can turn speech into text. It may send your voice to the company that makes the browser.</p>
          <button type="button" className="rx-btn" autoFocus onClick={() => { prefs.set(AGREED, "yes"); setAsking(false); listen(false); }}>Use it</button>
          <button type="button" className="rx-btn is-quiet" onClick={() => { setAsking(false); keepOnly(); }}>Only record</button>
        </div>
      )}
      {note && <p className="rx-note" role="status">{note}</p>}
      {voice.extras}
    </div>
  );
  return { busy, asking, start, ui };
}
