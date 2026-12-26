// Says one word or sentence aloud, a little slowly, with the browser's own voice.
import { voicesFor } from "../narrator";

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
export function speak(text: string, lang: string): void {
  // A Hindi word in an English article still needs a Hindi voice.
  const synth = window.speechSynthesis, u = new SpeechSynthesisUtterance(text), want = /[\u0900-\u097f]/.test(text) ? "hi" : lang;
  const voice = voicesFor(synth.getVoices(), want, navigator.language)[0];
  if (voice) u.voice = voice;
  u.lang = voice?.lang || want;
  u.rate = 0.85;
  synth.cancel();
  synth.speak(u);
}
