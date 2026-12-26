import { useService, voiceName } from "../lib/service";
import { useEffect, useState } from "react";
import { db } from "../lib/db";
import { useLive } from "../lib/useLive";
import { VoiceCard, useVoiceInput } from "./VoiceInput";
import { HELD, recordingHold, transcribeDraft, voiceProblem } from "../lib/dictation";
import { saveNote } from "../lib/repo";
import { downloadBlob } from "./download";
import { toast } from "./toast";
import { hrefFor } from "./router";

export function Dictation({ noteId, onInsert, onBusy }: { onBusy?: (busy: boolean) => void; noteId: string; onInsert(text: string): Promise<void> }) {
  const by = voiceName(useService());
  const voice = useVoiceInput(noteId, async text => {
    await onInsert(text);
    toast("Transcript added to your note. A recording copy is kept in Recovery.");
  });
  const busy = voice.phase !== "idle";
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  return <div className="dictation-bar">
    <VoiceCard voice={voice} />
    <div className="row">
      {!voice.off && <button className="btn ghost sm" type="button" disabled={busy} onClick={voice.upload}>Upload audio</button>}
      <a className="small" href="#/recovery">Saved recordings</a>
    </div>
    <p className="muted small">{voice.off ? "AI is off, so nothing is sent. A recording is only kept on this device." : by ? `${by[0].toUpperCase()}${by.slice(1)} transcribes when you stop or upload audio. Up to 2 minutes or 1 MB.` : "This server can’t turn speech into text, so a recording is only kept on this device."}</p>
    {voice.extras}
  </div>;
}

function AudioPreview({ audio }: { audio: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const value = URL.createObjectURL(audio); setUrl(value); return () => URL.revokeObjectURL(value); }, [audio]);
  return <audio controls preload="none" src={url} aria-label="Saved voice recording" />;
}

export function DictationRecovery() {
  const drafts = useLive(() => db().dictations.orderBy("createdAt").reverse().toArray(), [], []);
  // For a recording made while reading: which item it is about, and whether its words must stay here.
  const items = useLive(async () => new Map(await Promise.all(drafts.filter((d) => d.docId).map(async (d) => [d.id, { title: (await db().docs.get(d.docId!))?.title, hold: await recordingHold(d) }] as const))), [drafts], null);
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  async function run(id: string, work: () => Promise<void>) {
    setBusy(id); setError(""); try { await work(); } catch (e) { setError(voiceProblem(e)); } finally { setBusy(""); }
  }
  return <section className="card panel"><h2>Voice recordings</h2>
    <p className="muted">Recordings and their transcript copies stay on this device until you remove them. Download audio separately; library backups include saved notes, not these audio files. Review transcripts for recognition mistakes.</p>
    {error && <p className="status err" role="alert">{error}</p>}
    {!drafts.length ? <p>No saved voice recordings.</p> : <ul className="recovery-list">{drafts.map((draft) => <li key={draft.id}><div>
      <b>{new Date(draft.createdAt).toLocaleString()}</b>
      {draft.noteId && <p><a href={`#/notes/${encodeURIComponent(draft.noteId)}`}>Open source note</a></p>}
      {items?.get(draft.id)?.title && <p><a href={hrefFor.read(draft.docId!)}>{items.get(draft.id)!.title}</a></p>}
      <AudioPreview audio={draft.audio} />
      {draft.error && <p className="status err">{draft.error}</p>}
      {draft.text && <p className="voice-transcript">{draft.text}</p>}
      {!draft.text && items?.get(draft.id)?.hold && <p className="muted">{HELD[items.get(draft.id)!.hold as "away" | "checking"]}</p>}
      <div className="row wrap">
        {!draft.text && (!draft.docId || items?.get(draft.id)?.hold === "") && <button className="btn sm" disabled={!!busy} onClick={() => void run(draft.id, async () => { await transcribeDraft(draft.id); })}>{busy === draft.id ? "Transcribing…" : "Retry transcription"}</button>}
        {draft.text && <button className="btn sm" disabled={!!busy} onClick={() => void run(draft.id, async () => {
          // Literal paragraphs: dictated markup must never become HTML or commands.
          const text = draft.text; const doc = { type: "doc", content: text.split(/\n+/).map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) };
          const note = await saveNote({ id: crypto.randomUUID(), title: "Recovered voice note", text, doc });
          if (note) { toast("Transcript saved as a note"); location.hash = `#/notes/${encodeURIComponent(note.id)}`; }
        })}>Save transcript as a new note</button>}
        <button className="btn ghost sm" onClick={() => { const type = draft.audio.type.split(";")[0]; const ext = type.includes("mp4") ? "mp4" : type.includes("mpeg") ? "mp3" : type.includes("wav") ? "wav" : type.includes("ogg") ? "ogg" : type.includes("flac") ? "flac" : type.includes("m4a") ? "m4a" : "webm"; downloadBlob(draft.audio, `paperdesk-voice-${draft.createdAt}.${ext}`); }}>Download audio</button>
        <button className="btn ghost sm" disabled={!!busy} onClick={() => { if (confirm("Remove this recording and its transcript copy from this device? Saved notes stay in your library.")) void run(draft.id, async () => { await db().dictations.delete(draft.id); }); }}>Remove recording</button>
      </div>
    </div></li>)}</ul>}
  </section>;
}
