// The recording as one more voice of the reader (narrator.ts, PaidVoice): it is given a sentence at a time, plays the
// stretch of sound that says it, and tells when that is over. As long as one sentence follows another the sound just
// runs on. What the recording doesn't have is said by the device's own voice.
import { silence } from "../listen/device";
import type { PaidVoice } from "../kit";
import type { Cue } from "./find";

export interface RecordedHost {
  /** Where the sound of the words the narrator is at is: a cue, "none" (not in the recording), or what is wrong with
   *  a file that is needed. Working that out may take a while the first time. */
  cue(): Promise<Cue | "none" | { why: string }>;
  file(i: number): Promise<Blob | null>;
  playing(): boolean;
  /** How this sentence is to be marked. */
  sure(yes: boolean): void;
  toast(msg: string): void;
  /** The device's own voice, for what the recording lacks. */
  say(text: string, rate: number, done: () => void): () => void;
}

export interface Recorded extends PaidVoice {
  /** Where the sound is now, or null when the device is speaking. */
  now(): { file: number; time: number } | null;
  dispose(): void;
}

/** How far past a sentence's beginning the sound may have run on and still be left alone. */
const RUN_ON = 2;

export function makeRecorded(host: RecordedHost, audio: HTMLAudioElement = new Audio()): Recorded {
  let run = 0, file = -1, url = "", speed = 1, timer = 0, onward = false, unlocked = false, gone = false, hush: (() => void) | null = null;
  const told = new Set<string>();
  const once = (msg: string) => { if (!told.has(msg)) { told.add(msg); host.toast(msg); } };
  const unwatch = () => { clearTimeout(timer); audio.ontimeupdate = audio.onended = audio.onpause = audio.onerror = null; };
  const quiet = () => { unwatch(); audio.pause(); hush?.(); hush = null; };

  async function load(i: number): Promise<boolean> {
    if (i === file) return true;
    const blob = await host.file(i);
    if (!blob || gone) return false;
    if (url) URL.revokeObjectURL(url);
    audio.src = url = URL.createObjectURL(blob);
    file = i;
    // The time can only be set once the browser knows how long the file is.
    if (audio.readyState < 1) await new Promise<void>((done) => { const ready = () => { audio.removeEventListener("loadedmetadata", ready); audio.removeEventListener("error", ready); done(); }; audio.addEventListener("loadedmetadata", ready); audio.addEventListener("error", ready); audio.load(); });
    return !audio.error;
  }

  const self: Recorded = {
    prime() {
      if (unlocked) return;
      // A sound started during the tap lets later ones start by themselves (iPhones).
      unlocked = true;
      const blank = URL.createObjectURL(silence());
      file = -1;
      audio.src = blank;
      void Promise.resolve(audio.play()).catch(() => { unlocked = false; }).finally(() => { if (audio.src === blank) audio.pause(); URL.revokeObjectURL(blank); });
    },
    say(text, rate, _ahead, on) {
      const mine = ++run, straight = onward;
      onward = false;
      speed = rate;
      unwatch();
      hush?.(); hush = null;
      const device = (why: string) => {
        if (why) once(why);
        audio.pause();
        host.sure(true);
        hush = host.say(text, speed, () => { if (mine === run) { hush = null; on.ended(); } });
      };
      // Working the place out can take a while: the sound doesn't run on meanwhile.
      const waits = window.setTimeout(() => { if (mine === run) audio.pause(); }, 250);
      void (async () => {
        const cue = await host.cue();
        clearTimeout(waits);
        if (mine !== run) return;
        if (cue === "none") return device("Part of this isn’t in the recording. Your device’s voice reads it.");
        if ("why" in cue) return device(`${cue.why} Your device’s voice reads that part.`);
        if (!(await load(cue.file))) return device(mine === run ? "A sound file is missing. Your device’s voice reads that part." : "");
        if (mine !== run) return;
        host.sure(cue.sure);
        audio.playbackRate = audio.defaultPlaybackRate = speed;
        const along = straight && audio.currentTime >= cue.from - 0.5 && audio.currentTime < cue.from + RUN_ON;
        if (!along) audio.currentTime = cue.from;
        const over = () => { if (mine !== run) return; unwatch(); onward = true; on.ended(); };
        const watch = () => {
          if (mine !== run) return;
          const left = cue.to - audio.currentTime;
          clearTimeout(timer);
          if (left <= 0.04) over();
          else timer = window.setTimeout(watch, Math.min(500, Math.max(20, (left / speed) * 1000)));
        };
        audio.ontimeupdate = () => { if (audio.currentTime >= cue.to - 0.04) over(); };
        audio.onended = over;
        audio.onerror = () => { if (mine === run) { unwatch(); on.failed("This sound couldn’t be played. Your device’s voice reads on."); } };
        audio.onpause = () => { if (mine === run && !audio.ended && audio.paused && host.playing()) { unwatch(); on.interrupted(); } };
        try { await audio.play(); } catch { if (mine === run) on.interrupted(); return; }
        watch();
      })();
    },
    stop() {
      run++;
      unwatch();
      hush?.(); hush = null;
      // Between two sentences the narrator stops and starts again: the sound only stops if the reading has.
      queueMicrotask(() => { if (gone || !host.playing()) { onward = false; audio.pause(); } });
    },
    rate(r) { speed = r; audio.playbackRate = audio.defaultPlaybackRate = r; },
    now: () => (file < 0 || hush ? null : { file, time: audio.currentTime }),
    dispose() {
      gone = true; run++;
      quiet();
      audio.removeAttribute("src");
      if (url) URL.revokeObjectURL(url);
    },
  };
  return self;
}

/** The device's own voice for a sentence, or a wait as long as it would take where there is none. */
export function deviceSay(lang: string, name: string): (text: string, rate: number, done: () => void) => () => void {
  return (text, rate, done) => {
    const synth = window.speechSynthesis;
    let timer = 0, over = false;
    const end = () => { if (over) return; over = true; clearTimeout(timer); done(); };
    const voices = synth?.getVoices() ?? [], base = lang.slice(0, 2).toLowerCase();
    const voice = voices.find((v) => v.name === name) ?? voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(base));
    const about = (text.length * 75) / rate;
    if (synth && voice) {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice; u.lang = voice.lang; u.rate = rate; u.onend = end; u.onerror = end;
      synth.speak(u);
      timer = window.setTimeout(end, about * 3 + 6000);
    } else timer = window.setTimeout(end, about);
    return () => { over = true; clearTimeout(timer); if (synth && voice) synth.cancel(); };
  };
}
