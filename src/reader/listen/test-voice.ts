// A stand-in for the browser's speech engine, for tests: it "says" things when a test tells it to. Not a test file itself.
import { vi } from "vitest";

export class Utterance {
  voice: SpeechSynthesisVoice | null = null; lang = ""; rate = 1;
  onstart?: () => void; onend?: () => void; onboundary?: (e: { name: string; charIndex: number; charLength?: number }) => void; onerror?: (e: { error: string }) => void;
  constructor(public text: string) {}
}
export const voice = (name: string, lang: string, more: Partial<SpeechSynthesisVoice> = {}) => ({ name, lang, localService: true, default: false, voiceURI: name, ...more }) as SpeechSynthesisVoice;
export const VOICES = [voice("Google UK English", "en-GB", { localService: false }), voice("Bells", "en-US"), voice("Samantha", "en-US"), voice("Lekha", "hi-IN"), voice("Daniel Enhanced", "en-GB")];

/** Everything that was said since the voices were put in. */
export let said: Utterance[] = [];
export const forget = () => { said = []; };
/** What is being said now. */
export const now = () => said[said.length - 1];

let voices = VOICES;
export function putVoicesIn(list = VOICES): void {
  forget();
  voices = list;
  const w = window as unknown as Record<string, unknown>;
  w.speechSynthesis = { speak: (u: Utterance) => said.push(u), cancel: vi.fn(), resume: vi.fn(), getVoices: () => voices };
  w.SpeechSynthesisUtterance = Utterance;
}
/** Voices were added or taken away meanwhile. */
export const changeVoices = (list: SpeechSynthesisVoice[]) => { voices = list; };
export function takeVoicesOut(): void {
  const w = window as unknown as Record<string, unknown>;
  delete w.speechSynthesis;
  delete w.SpeechSynthesisUtterance;
}
