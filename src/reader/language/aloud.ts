// Reads translated paragraphs aloud, one after another, with the device's voice for their language.
import { pieces } from "../narrator";
import { voicesFor } from "../listen/voices";

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
/** False only when the device lists voices and none of them is for this language. */
export function hasVoice(lang: string): boolean {
  const all = canSpeak() ? window.speechSynthesis.getVoices() : [];
  return canSpeak() && (!all.length || voicesFor(all, lang.replace("-Latn", ""), navigator.language).length > 0);
}

/** Says a paragraph, a sentence or a few at a time. Resolves true when it was all said. */
export function sayAll(text: string, lang: string, rate: number, signal: AbortSignal): Promise<boolean> {
  const synth = window.speechSynthesis, want = lang.replace("-Latn", "");
  const voice = voicesFor(synth.getVoices(), want, navigator.language)[0];
  const parts = pieces(text, want).map(([a, b]) => text.slice(a, b));
  return new Promise((done) => {
    const stop = () => { synth.cancel(); done(false); };
    if (signal.aborted) return done(false);
    signal.addEventListener("abort", stop, { once: true });
    const next = (i: number) => {
      if (signal.aborted) return;
      if (i >= parts.length) { signal.removeEventListener("abort", stop); return done(true); }
      const u = new SpeechSynthesisUtterance(parts[i]);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || want;
      u.rate = rate;
      u.onend = () => next(i + 1);
      u.onerror = () => { signal.removeEventListener("abort", stop); done(false); };
      synth.speak(u);
    };
    synth.cancel();
    next(0);
  });
}
