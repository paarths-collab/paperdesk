// Hearing a card, with the browser's own voice: it speaks on this device, and only when the person asks for it.
import { useEffect, useState } from "react";
import { fillGap, hasGap } from "../../lib/recall";
import type { Card, VoiceSettings } from "../../lib/types";
import { pieces, voicesFor } from "../../reader/narrator";
import { prefs } from "../prefs";
import { gapPieces, gapsOf, optionsOf, quizOf, same } from "./grade";

export const canSpeak = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

/** "Read the questions aloud", remembered on this device. */
const ALOUD = "reader:practice-aloud";
export const aloudOn = () => prefs.get(ALOUD) === "1";
export const setAloud = (on: boolean) => { if (on) prefs.set(ALOUD, "1"); else prefs.remove(ALOUD); };

/** What to say for the side of the card that shows, in parts with a pause between them. A gap is such a pause. */
export function spoken(c: Card, shown: boolean): string[] {
  const quiz = c.kind === "quiz" ? quizOf(c) : null, gap = c.kind === "cloze" && hasGap(c.front);
  const parts = quiz ? (shown ? [quiz.right, quiz.why] : [quiz.question, ...optionsOf(c, quiz)])
    : gap ? (shown ? [fillGap(c.front), same(c.back, gapsOf(c.front).join(" ")) ? "" : c.back] : gapPieces(c.front).map((p) => ("text" in p ? p.text : "")))
    : c.kind === "word" ? [c.front, shown ? c.back : c.context]
    : [shown ? c.back : c.front];
  return parts.filter((p) => /[\p{L}\p{N}]/u.test(p)).map((p) => p.trim());
}

const SCRIPTS: readonly (readonly [string, string])[] = [
  ["Devanagari", "hi"], ["Bengali", "bn"], ["Gurmukhi", "pa"], ["Gujarati", "gu"], ["Tamil", "ta"], ["Telugu", "te"], ["Kannada", "kn"], ["Malayalam", "ml"],
  ["Arabic", "ar"], ["Hebrew", "he"], ["Cyrillic", "ru"], ["Greek", "el"], ["Thai", "th"], ["Hangul", "ko"], ["Hiragana", "ja"], ["Katakana", "ja"], ["Han", "zh"],
];
/** The language to say some words in: the item's own; else the one their letters belong to; else the browser's. */
export const langFor = (text: string, item?: string): string =>
  item || SCRIPTS.find(([script]) => new RegExp(`\\p{Script=${script}}`, "u").test(text))?.[1] || navigator.language || "en";

const PAUSE_MS = 450;
let turn = 0;
let live: SpeechSynthesisUtterance | null = null; // held on to: some browsers drop an utterance nothing refers to, and its end with it
function hush() {
  turn++;
  if (live) speechSynthesis.cancel();
  live = null;
}
export function say(parts: readonly string[], voice: VoiceSettings, lang: string, done: () => void) {
  hush();
  const mine = turn, all = voicesFor(speechSynthesis.getVoices(), lang, navigator.language), v = all.find((x) => x.name === voice.name) ?? all[0];
  // Long utterances can stop partway, so each part goes in pieces of a sentence or two.
  const lines = parts.flatMap((p) => pieces(p, lang).map(([a, b], i) => ({ text: p.slice(a, b), first: !i })));
  const next = (k: number) => {
    if (turn !== mine) return;
    if (k >= lines.length) { live = null; return done(); }
    const u = new SpeechSynthesisUtterance(lines[k].text);
    if (v) u.voice = v;
    u.lang = v?.lang || lang;
    u.rate = voice.rate || 1;
    u.onend = () => { if (lines[k + 1]?.first) setTimeout(() => next(k + 1), PAUSE_MS); else next(k + 1); };
    u.onerror = () => { if (turn === mine) { live = null; done(); } };
    speechSynthesis.speak((live = u));
  };
  next(0);
}

/** The voice for one screen: whether it is speaking, and a button's worth of starting and stopping. It falls silent when the screen goes. */
export function useVoice(voice: VoiceSettings) {
  const [on, setOn] = useState(false);
  useEffect(() => hush, []);
  const stop = () => { hush(); setOn(false); };
  const start = (parts: readonly string[], lang: string) => { if (!canSpeak() || !parts.length) return; setOn(true); say(parts, voice, lang, () => setOn(false)); };
  return { on, stop, start };
}
