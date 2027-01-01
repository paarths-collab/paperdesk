import { useService } from "../lib/service";
import { useEffect, useRef, useState } from "react";
import type { DictationDraft } from "../lib/db";
import { startRecording, saveAudioFile, transcribeDraft, voiceProblem, type RecordingOf } from "../lib/dictation";
import { apiFetch, isLocalReader } from "../lib/workspace";
import { useAiSettings } from "../lib/ai";
import { toast } from "./toast";
import { Icon } from "./icons";
import "./composer.css";

type Phase = "idle" | "checking" | "starting" | "recording" | "transcribing" | "revealing";
/** `of`: the item the words are about. The recording keeps it, and `held` says that it may not be turned into text now. */
export function useVoiceInput(noteId: string, onInsert: (text: string) => Promise<void>, of?: RecordingOf) {
  const service = useService();
  const off = !useAiSettings().enabled; // then recordings are only kept, never sent
  const [phase, setPhase] = useState<Phase>("idle");
  const opening = useRef<AbortController | null>(null);
  const [setup, setSetup] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (phase !== "revealing") return;
    const timeout = setTimeout(() => { setPhase("idle"); setPreview(""); }, 1150);
    return () => clearTimeout(timeout);
  }, [phase]);
  const [stream, setStream] = useState<MediaStream>();
  const recorder = useRef<Awaited<ReturnType<typeof startRecording>> | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const insert = useRef(onInsert);
  insert.current = onInsert;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      opening.current?.abort();
      if (recorder.current) {
        recorder.current.stop();
        toast("Recording stopped. It was saved in Recovery, under Saved recordings.");
      }
    };
  }, []);

  function fail(e: unknown) {
    if (!active.current) return;
    setError(voiceProblem(e)); setPhase("idle"); setStream(undefined);
  }
  async function transcribe(draft: DictationDraft) {
    if (!active.current) return;
    setStream(undefined); setPhase("transcribing");
    try {
      const result = await transcribeDraft(draft.id);
      if (!active.current) return;
      await insert.current(result.text);
      if (!active.current) return;
      // Preview only words returned by the real transcription, after inserting the full text.
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setPhase("idle");
      else { setPreview(result.text.slice(0, 90)); setPhase("revealing"); }
    } catch (e) { fail(e); }
  }
  function cancelOpening() {
    opening.current?.abort();
    opening.current = null;
    setPhase("idle");
  }

  async function record(saveOnly = off) {
    if (phase !== "idle" || opening.current) return;
    const controller = new AbortController();
    opening.current = controller;
    const { signal } = controller;
    setError(""); setSetup(false); setLocalOnly(saveOnly);
    try {
      if (!saveOnly) {
        setPhase("checking");
        // A missing key is different from a blocked mic. Preserve offline capture if the check fails.
        const status = await apiFetch("/api/ai/usage", {
          signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
        }).then(r => r.ok ? r.json() : null).catch(() => null);
        if (signal.aborted) return;
        if (status?.available === false) {
          setSetup(true); setPhase("idle");
          return;
        }
      }
      setPhase("starting");
      const control = await startRecording(noteId, {
        of,
        signal,
        onStopped: draft => {
          recorder.current = null;
          if (!active.current) return;
          if (saveOnly) {
            setStream(undefined); setPhase("idle");
            toast(off ? "Recording saved in Recovery. AI is off, so nothing was sent." : of?.held ? "Recording saved in Recovery." : "Recording saved in Recovery. You can transcribe it there later.");
          } else void transcribe(draft);
        },
        onError: fail,
      });
      if (signal.aborted || !active.current) { control.stop(); return; }
      recorder.current = control;
      setStream(control.stream); setPhase("recording");
    } catch (e) {
      if (signal.aborted) return;
      const name = e instanceof Error || e instanceof DOMException ? e.name : "";
      if (name === "NotAllowedError") fail(new Error("Microphone access is blocked. Allow the microphone for this site and browser, then try again."));
      else if (name === "NotFoundError") fail(new Error("No microphone found. Connect one or upload audio."));
      else fail(e);
    } finally {
      if (opening.current === controller) opening.current = null;
    }
  }
  const extras = <>
    {setup && <div className="voice-setup" role="alert">
      <strong>{service.openAi ? "Transcription needs an OpenAI key." : "Transcription isn’t set up on this server."}</strong>
      {service.openAi && <p>{isLocalReader() ? "Set OPENAI_API_KEY in .env.local and restart Paperdesk." : "Set OPENAI_API_KEY in Railway Variables and redeploy the backend."}</p>}
      <button type="button" onClick={() => void record(true)}>Record without transcription</button>
      <a href="#/recovery">Saved recordings</a>
    </div>}
    {error && <p className="voice-error" role="alert">{error} <a href="#/recovery">Open saved recordings</a></p>}
    <input ref={file} type="file" accept=".webm,.mp4,.m4a,.mp3,.ogg,.wav,.flac" hidden onChange={event => {
      const selected = event.target.files?.[0]; event.target.value = "";
      if (selected && phase === "idle") {
        setPhase("transcribing"); setError(""); setSetup(false);
        void saveAudioFile(selected, noteId, of).then(transcribe).catch(fail);
      }
    }} />
  </>;
  return { phase, stream, preview, localOnly, cancelOpening, record: () => void record(), off, keep: () => void record(true), stop: () => recorder.current?.stop(), upload: () => file.current?.click(), extras };
}
type Voice = ReturnType<typeof useVoiceInput>;

// The analyser taps the recorder's existing stream. No second permission or audio output.
function Mound({ stream, phase }: Pick<Voice, "stream" | "phase">) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !window.CanvasRenderingContext2D) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let audio: AudioContext | undefined, analyser: AnalyserNode | undefined;
    if (stream && !reduce && window.AudioContext) {
      try {
        audio = new AudioContext();
        const source = audio.createMediaStreamSource(stream);
        analyser = audio.createAnalyser(); analyser.fftSize = 512;
        source.connect(analyser);
        void audio.resume().catch(() => {});
      } catch { analyser = undefined; } // Recording also works without Web Audio.
    }
    const samples = new Uint8Array(512);
    let frame = 0, previous = -100, level = 0;
    const start = performance.now();
    const words = Array.from(el.parentElement?.querySelectorAll<HTMLElement>(".voice-words span") ?? []);
    const targets = words.map(word => ({ x: word.offsetLeft + word.offsetWidth / 2, y: word.offsetTop + 12 }));
    const glyphs = ".:+=*%^#@WM8AZ013xv|";
    function draw(now: number) {
      if (!ctx || !el) return;
      if (!reduce) frame = requestAnimationFrame(draw);
      if (now - previous < 32) return;
      previous = now;
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const t = now / 1000;
      let energy = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(samples);
        for (const v of samples) energy += ((v - 128) / 128) ** 2;
      }
      const target = analyser ? Math.min(1, Math.sqrt(energy / samples.length) * 8) : 0.26 + 0.18 * Math.sin(4 * t);
      level += (target - level) * (target > level ? .54 : .18);
      const elapsed = Math.max(0, now - start);
      const settle = targets.length ? Math.max(0, 1 - elapsed / 1000) : 1;
      const peak = reduce ? 42 : (25 + level * 48 + 3 * Math.sin(t * 5)) * settle;
      const center = w * .48, radius = Math.min(144, w * .36);
      ctx.fillStyle = "#fff"; ctx.font = "8px ui-monospace, monospace";
      for (let x = -radius, i = 0; x < radius; x += 5, i++) {
        const height = peak * Math.exp(-5 * (x / radius) ** 2) + 4 + Math.sin(i * 3 + t * 6) * 3;
        for (let j = 0; j * 7 < height; j++) {
          const seed = i * 73 + j * 103 + Math.floor(t * 6 + Math.cos(i + j) * 4);
          ctx.globalAlpha = settle * (.35 + .63 * Math.abs(Math.cos(seed))) * (1 - (x / radius) ** 2);
          ctx.fillText(glyphs[seed % glyphs.length], center + x, h - 6 - j * 7);
        }
      }
      if (reduce) return;
      // A shallow arc of lit grains travels from the heap to the status line.
      ctx.shadowColor = "#fff"; ctx.shadowBlur = 5;
      for (let i = 0; i < 26; i++) {
        const index = targets.length ? i % targets.length : 0;
        const dest = targets[index];
        const u = dest ? (elapsed - 70 * index - (i % 5) * 17) / 310 : (t * (.72 + (i % 7) * .033) + i * .618) % 1;
        if (u <= 0 || u >= 1) continue;
        const origin = center + 20 * Math.sin(i * 57);
        const x = origin * (1 - u) + (dest?.x ?? w * .31) * u + Math.sin(u * Math.PI) * (i % 2 ? 38 : -28);
        const y = (h - peak * .6) * (1 - u) + (dest?.y ?? 23) * u - Math.sin(u * Math.PI) * (i % 5) * 7;
        ctx.globalAlpha = Math.sin(u * Math.PI) * .9; ctx.fillRect(x, y, 1.5, 1.5);
      }
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    draw(0);
    return () => { cancelAnimationFrame(frame); void audio?.close().catch(() => {}); };
  }, [stream, phase]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

export function VoiceCard({ voice }: { voice: Voice }) {
  const { phase, stream } = voice;
  const [seconds, setSeconds] = useState(0);
  const recording = phase === "recording";
  const stopLabel = voice.localOnly ? "Stop and save" : "Stop and transcribe";
  useEffect(() => {
    if (!recording) return;
    const start = Date.now(); setSeconds(0);
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  return <div className="voice-card" data-phase={phase}>
    {phase !== "idle" && <Mound stream={stream} phase={phase} />}
    {phase === "revealing" ? <div className="voice-words" role="status">
      {voice.preview.split(/\s+/).slice(0, 9).map((word, i) =>
        <span key={i} style={{ animationDelay: (210 + i * 70) + "ms" }}>{word} </span>)}
    </div> : <span role="status">{recording ? (voice.localOnly ? "Recording locally…" : "Listening…") : phase === "checking" ? "Checking transcription…" : phase === "starting" ? "Allow microphone access in your browser…" : phase === "transcribing" ? "Transcribing…" : "Tap the mic and speak"}</span>}
    {recording && <time>● {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>}
    {(phase === "starting" || phase === "checking") && <button type="button" onClick={voice.cancelOpening} aria-label="Cancel microphone" title="Cancel"><Icon name="x" /></button>}
    {recording ? <button type="button" onClick={voice.stop} title={stopLabel}><span className="sr-only">{stopLabel}</span><span className="voice-square" /></button>
      : phase === "idle" && <button type="button" onClick={voice.record} title="Dictate"><Icon name="mic" /><span className="sr-only">Dictate</span></button>}
  </div>;
}
