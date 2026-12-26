import { aiHold, type Hold } from "./aiHold";
import { assertCurrentVersion, db, mapStorageError, type DictationDraft } from "./db";
import { isOnline } from "./online";
import { getSettings } from "./repo";
import { apiFetch } from "./workspace";

/** Matches the server's limit: two minutes at the 64 kbps the recorder uses. */
export const MAX_RECORDING_BYTES = 1024 * 1024;
export const MAX_RECORDING_MS = 120_000;
export const voiceProblem = (e: unknown) => e instanceof TypeError && !isOnline() ? "You’re offline. Your recording is saved. Turn it into text when you’re connected."
  : e instanceof Error ? e.message : "Voice dictation failed. Your saved recordings are in Recovery.";

/** The item a recording is about (see DictationDraft). */
export type RecordingOf = Pick<DictationDraft, "docId" | "held">;

/** Why this recording may not be turned into text now ("" when it may): what holds for its item, today. */
export async function recordingHold({ docId, held }: RecordingOf): Promise<Hold> {
  if (!docId) return "";
  const row = await db().docs.get(docId);
  if (!row && held) return "away";
  return aiHold({ id: docId, noAi: row?.noAi });
}
export const HELD: Record<Exclude<Hold, "">, string> = {
  away: "You keep this item away from AI, so this recording isn’t turned into text.",
  checking: "This recording isn’t turned into text until your other devices have been checked.",
};

/** With AI switched off no recording leaves the device, whoever asks. */
export const AI_OFF = "AI is off, so nothing is sent. Your recording is kept in Recovery, and can be turned into text once AI is on.";

const inFlight = new Map<string, Promise<DictationDraft>>();
/** One paid request per recording at a time: a second call while one is running (a double click on Retry) shares it. */
export function transcribeDraft(id: string): Promise<DictationDraft> {
  const running = inFlight.get(id);
  if (running) return running;
  const started = transcribe(id).finally(() => { inFlight.delete(id); });
  inFlight.set(id, started);
  return started;
}

async function transcribe(id: string): Promise<DictationDraft> {
  const d = db(); const draft = await d.dictations.get(id);
  if (!draft) throw new Error("That recording is no longer on this device.");
  if (draft.text) return draft; // Inserting/recovering a finished transcript never makes another paid call.
  const hold = await recordingHold(draft);
  if (hold) throw new Error(`${HELD[hold]} It is kept in Recovery.`);
  try {
    if (!(await getSettings()).ai.enabled) throw new Error(AI_OFF);
    if (draft.audio.size > MAX_RECORDING_BYTES) throw new Error("This recording is over 1 MB. Download it and split it into recordings of two minutes or less.");
    const response = await apiFetch("/api/transcribe", {
      method: "POST", headers: { "content-type": draft.audio.type || "audio/webm" }, body: draft.audio,
      signal: AbortSignal.timeout(100_000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Transcription failed. Retry your saved recording.");
    if (typeof data.text !== "string" || !data.text.trim() || data.text.length > 100_000) throw new Error("No usable transcript was returned. Your recording is kept.");
    const result = { ...draft, text: data.text.trim(), error: "" };
    assertCurrentVersion(d);
    try { await d.dictations.put(result); } catch (e) { throw mapStorageError(e); }
    return result;
  } catch (e) {
    // Noting the failure on the recording is best effort: if that fails too, the original error is the one to show.
    await d.dictations.update(id, { error: voiceProblem(e) }).catch(() => {});
    throw e;
  }
}

// While recording, each chunk is stored as its own small row in the meta table (key dictation-chunk:<id>:<n>), so a
// second of audio costs one small write however long the recording is. When recording stops, the chunks are
// joined into the recording's row in dictations (before any paid request) and the chunk rows are removed. Chunks
// left behind by a crashed tab are joined into a recording by recoverInterruptedRecordings.
const CHUNK_PREFIX = "dictation-chunk:";
interface ChunkRow extends RecordingOf { id: string; noteId: string; createdAt: number; seq: number; at: number; type: string; blob: Blob }
const chunkKey = (id: string, seq: number) => `${CHUNK_PREFIX}${id}:${String(seq).padStart(6, "0")}`;
const recording = new Set<string>();

/** Only what says which item it is about, and nothing when it is about none. */
const about = ({ docId, held }: RecordingOf = {}): RecordingOf => (docId ? { docId, ...(held ? { held } : {}) } : {});

/** Joins chunks left by a recording that was cut off (tab closed or crashed) into a recording in Recovery. Returns how many. Skips recordings still in progress. */
export async function recoverInterruptedRecordings(): Promise<number> {
  const d = db();
  const rows = (await d.meta.where("key").startsWith(CHUNK_PREFIX).toArray()).map((r) => ({ key: r.key, v: r.value as ChunkRow })).filter((r) => r.v && typeof r.v.id === "string" && r.v.blob instanceof Blob);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.v.id, [...(groups.get(r.v.id) || []), r]);
  let recovered = 0;
  for (const [id, list] of groups) {
    list.sort((a, b) => a.v.seq - b.v.seq);
    if (recording.has(id) || Date.now() - Math.max(...list.map((r) => r.v.at)) < 60_000) continue; // another tab may still be recording
    const first = list[0].v;
    const existing = await d.dictations.get(id);
    const draft: DictationDraft | null = existing ? null : { ...about(first), id, noteId: first.noteId, createdAt: first.createdAt, audio: new Blob(list.map((r) => r.v.blob), { type: first.type }), text: "", error: "This recording was interrupted. The audio captured before that is kept here." };
    try {
      await d.transaction("rw", d.dictations, d.meta, async () => {
        if (draft) await d.dictations.put(draft);
        await d.meta.bulkDelete(list.map((r) => r.key));
      });
    } catch (e) { throw mapStorageError(e); }
    if (draft) recovered++;
  }
  return recovered;
}

/** Persist short recordings as they arrive, then persist the final container before any paid request. */
export async function startRecording(noteId: string, callbacks: {
  onStopped: (draft: DictationDraft) => void;
  onError: (error: unknown) => void;
  signal?: AbortSignal;
  of?: RecordingOf;
}): Promise<{ stop(): void; stream?: MediaStream }> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("Microphone recording needs HTTPS and a supported browser. You can upload an audio file instead.");
  const signal = callbacks.signal, of = about(callbacks.of);
  signal?.throwIfAborted();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // getUserMedia has no cancel API. Release any stream granted after closing the prompt.
  if (signal?.aborted) {
    stream.getTracks().forEach(track => track.stop());
    throw signal.reason;
  }
  const d = db();
  let recorder: MediaRecorder;
  try {
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
  } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
  const id = crypto.randomUUID(); const createdAt = Date.now(); const chunks: Blob[] = [];
  let chain = Promise.resolve(); let total = 0; let timer: ReturnType<typeof setTimeout>;
  const mime = () => recorder.mimeType || chunks[0]?.type || "audio/webm";
  const audio = () => new Blob(chunks, { type: mime() });
  let seq = 0;
  const persist = (blob: Blob) => {
    const row: ChunkRow = { ...of, id, noteId, createdAt, seq: seq++, at: Date.now(), type: mime(), blob };
    chain = chain.then(() => d.meta.put({ key: chunkKey(id, row.seq), value: row })).then(() => {}).catch((e) => { callbacks.onError(mapStorageError(e)); stop(); });
  };
  const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
  recorder.ondataavailable = (event) => {
    if (!event.data.size) return;
    chunks.push(event.data); total += event.data.size;
    persist(event.data);
    if (total >= MAX_RECORDING_BYTES - 64_000) stop();
  };
  recorder.onerror = () => { callbacks.onError(new Error("The microphone stopped unexpectedly. Any captured audio is kept in Recovery.")); stop(); };
  recorder.onstop = () => {
    clearTimeout(timer); stream.getTracks().forEach((t) => t.stop());
    void chain.then(async () => {
      if (!chunks.length) throw new Error("The microphone returned no audio. Try again or upload a recording.");
      const draft: DictationDraft = { ...of, id, noteId, createdAt, audio: audio(), text: "", error: "" };
      try {
        await d.transaction("rw", d.dictations, d.meta, async () => {
          await d.dictations.put(draft);
          await d.meta.bulkDelete(Array.from({ length: seq }, (_, n) => chunkKey(id, n)));
        });
      } catch (e) { throw mapStorageError(e); }
      callbacks.onStopped(draft);
    }).catch(callbacks.onError).finally(() => { recording.delete(id); });
  };
  recording.add(id);
  try { recorder.start(1000); timer = setTimeout(stop, MAX_RECORDING_MS); }
  catch (e) { recording.delete(id); stream.getTracks().forEach((t) => t.stop()); throw e; }
  return { stop, stream };
}

export async function saveAudioFile(file: File, noteId: string, of?: RecordingOf): Promise<DictationDraft> {
  if (!file.size || file.size > MAX_RECORDING_BYTES) throw new Error("Choose a nonempty audio file up to 1 MB.");
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  const types: Record<string, string> = { webm: "audio/webm", mp4: "audio/mp4", m4a: "audio/m4a", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", flac: "audio/flac" };
  const type = extension && types[extension];
  if (!type) throw new Error("Choose WebM, MP4, M4A, MP3, Ogg, WAV or FLAC audio.");
  // Transcription is billed by the minute, and a small, highly compressed file can still be long.
  const seconds = await audioSeconds(file);
  if (seconds !== null && seconds > MAX_RECORDING_MS / 1000 + 5) throw new Error(`This audio is ${Math.round(seconds / 60)} minutes long. Choose a recording of two minutes or less.`);
  const draft: DictationDraft = { ...about(of), id: crypto.randomUUID(), noteId, createdAt: Date.now(), audio: new Blob([file], { type }), text: "", error: "" };
  const d = db(); assertCurrentVersion(d);
  try { await d.dictations.put(draft); } catch (e) { throw mapStorageError(e); }
  return draft;
}

/** How long an audio file plays, read by the browser; null when it can't tell (the server's size limit still applies). */
export function audioSeconds(blob: Blob, timeoutMs = 4000): Promise<number | null> {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(blob);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (v: number | null) => { clearTimeout(timer); audio.removeAttribute("src"); URL.revokeObjectURL(url); resolve(v); };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => done(null);
    timer = setTimeout(() => done(null), timeoutMs);
    audio.src = url;
  });
}
