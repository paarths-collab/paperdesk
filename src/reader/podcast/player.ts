// Playing a conversation line by line: in the device's own two voices, or in the paid ones. It goes on with the next
// line by itself, stops when the device stops it (a call, another app's sound), and can stop after a while.
import { makeSoundPlayer, paidSound, secondsFor, type Pair, type SoundPlayer, type Speaker } from "../../lib/audio";
import { silence } from "../listen/device";
import { splitLine } from "./split";
import type { Line } from "./script";

export interface Said {
  /** The line has been said to the end. */
  done(): void;
  /** Something else stopped it. */
  stopped(why?: string): void;
}
/** Says one line. `from`: seconds into it, as near as the voice can. */
export interface Voice {
  say(line: Line, rate: number, from: number, next: Line | undefined, on: Said): void;
  /** How far into the line it is, in seconds. */
  at(): number;
  /** About how long the line takes. */
  length(line: Line, rate: number): number;
  stop(): void;
  setRate(rate: number): void;
  /** Called during a tap. */
  prime(): void;
}

/** The device's voices. Without one, the words move on by themselves at a reading pace. */
export function deviceVoice(pair: () => Pair, synth: SpeechSynthesis | undefined = window.speechSynthesis, lang = ""): Voice {
  let run = 0, started = 0, skipped = 0, timer = 0, speaking = false;
  // The device has one queue for every voice on the page: only what this one put there is taken back out. Closing a
  // paused conversation, or its time running out, mustn't cut off whoever is reading by then.
  const stop = () => { run++; clearTimeout(timer); if (speaking) synth?.cancel(); speaking = false; };
  const self: Voice = {
    say(line, rate, from, _next, on) {
      stop();
      // It is about to speak, so nothing else may be waiting in front of it.
      synth?.cancel();
      const mine = run, pieces = splitLine(line.text, lang), { voices, pitch } = pair(), who = line.who === "A" ? 0 : 1;
      let i = 0;
      skipped = 0;
      for (let t = 0; i < pieces.length - 1 && (t += secondsFor(pieces[i], rate)) <= from; i++) skipped = t;
      started = Date.now();
      const guard = (seconds: number, run_: () => void) => { clearTimeout(timer); timer = window.setTimeout(() => mine === run && run_(), seconds * 1000); };
      const next = () => {
        if (mine !== run) return;
        if (i >= pieces.length) { clearTimeout(timer); speaking = false; on.done(); return; }
        const text = pieces[i++];
        if (!synth || !voices) { guard(secondsFor(text, rate), next); return; }
        const u = new SpeechSynthesisUtterance(text);
        u.voice = voices[who];
        u.lang = voices[who].lang || lang;
        u.rate = rate;
        u.pitch = pitch[who];
        u.onend = next;
        u.onerror = () => { if (mine === run) { speaking = false; on.stopped(); } };
        speaking = true;
        synth.speak(u);
        // A voice that never says it has finished (the device took the sound away) mustn't leave it "playing" for good.
        guard(secondsFor(text, rate) * 3 + 8, () => on.stopped());
      };
      next();
    },
    at: () => skipped + (Date.now() - started) / 1000,
    length: (line, rate) => secondsFor(line.text, rate),
    stop,
    setRate() { /* a new speed takes hold when the line is said again */ },
    prime() {},
  };
  return self;
}

/** The paid voices: each line's sound is asked for, kept and played; the next one is fetched while this one plays. */
export function paidVoice(docId: string, player: SoundPlayer = makeSoundPlayer()): Voice {
  let run = 0;
  const whoOf = (l: Line): Speaker => l.who;
  return {
    say(line, rate, from, next, on) {
      const mine = ++run;
      player.pause();
      paidSound(docId, line.text, whoOf(line)).then((sound) => {
        if (mine !== run) return;
        player.play(sound, rate, { ended: () => mine === run && on.done(), interrupted: () => mine === run && on.stopped(), failed: () => mine === run && on.stopped("This sound couldn’t be played.") });
        if (from > 0) player.seek(from * rate);
        if (next) paidSound(docId, next.text, whoOf(next)).catch(() => {});
      }, (e: unknown) => { if (mine === run) on.stopped(e instanceof Error ? e.message : "The paid voice didn’t answer."); });
    },
    at: () => player.at().time,
    length: (line, rate) => secondsFor(line.text, rate),
    stop() { run++; player.stop(); },
    setRate: (rate) => player.setRate(rate),
    prime: () => player.prime(silence()),
  };
}

export interface PlayState {
  index: number;
  playing: boolean;
  rate: number;
  /** Minutes after which it stops by itself (0: not). */
  stopAfter: number;
}
export interface LinePlayer {
  state(): PlayState;
  play(from?: number): void;
  pause(): void;
  /** A line back or on. */
  skip(by: 1 | -1): void;
  /** Seconds back or on. */
  jump(seconds: number): void;
  setRate(rate: number): void;
  setVoice(voice: Voice): void;
  stopAfter(minutes: number): void;
  /** Stops and forgets the timer. */
  close(): void;
}

export function makeLinePlayer(lines: readonly Line[], first: Voice, rate: number, on: { change(s: PlayState): void; ended(): void; failed(why: string): void }): LinePlayer {
  let voice = first, timer = 0;
  const s: PlayState = { index: 0, playing: false, rate, stopAfter: 0 };
  const tell = () => on.change({ ...s });
  const say = (from = 0) => {
    s.playing = true;
    tell();
    voice.say(lines[s.index], s.rate, from, lines[s.index + 1], {
      done: () => {
        if (s.index + 1 < lines.length) { s.index++; say(); return; }
        s.playing = false;
        s.index = 0;
        tell();
        on.ended();
      },
      stopped: (why) => { pause(); if (why) on.failed(why); },
    });
  };
  const pause = () => { voice.stop(); s.playing = false; tell(); };
  const clear = () => { clearTimeout(timer); s.stopAfter = 0; };
  const go = (index: number, from = 0) => {
    s.index = Math.max(0, Math.min(lines.length - 1, index));
    if (s.playing) say(from); else tell();
  };
  return {
    state: () => ({ ...s }),
    play(from) { voice.prime(); if (from !== undefined) s.index = Math.max(0, Math.min(lines.length - 1, from)); say(); },
    pause,
    skip: (by) => go(s.index + by),
    jump(seconds) {
      let i = s.index, at = (s.playing ? voice.at() : 0) + seconds;
      while (at < 0 && i > 0) at += voice.length(lines[--i], s.rate);
      while (i < lines.length - 1 && at >= voice.length(lines[i], s.rate)) at -= voice.length(lines[i++], s.rate);
      go(i, Math.max(0, Math.min(at, voice.length(lines[i], s.rate) - 1)));
    },
    setRate(r) { s.rate = r; voice.setRate(r); tell(); },
    setVoice(v) { const was = s.playing; voice.stop(); voice = v; if (was) say(); },
    stopAfter(minutes) {
      clear();
      s.stopAfter = minutes;
      if (minutes) timer = window.setTimeout(() => { s.stopAfter = 0; pause(); }, minutes * 60_000);
      tell();
    },
    close() { clear(); voice.stop(); s.playing = false; },
  };
}
