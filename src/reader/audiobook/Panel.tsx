// Adding a recording, seeing which file reads what, and taking it away again. On the item's page and in the voice sheet.
import { useRef, useState } from "react";
import { shift } from "../../lib/audio/match";
import type { Doc } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { ShowMore } from "../../ui/common";
import { chaptersOf, rootOf, type Chapter } from "./chapters";
import { loadSet, removeRecording, saveSet, soundHere, type AudioSet } from "./store";
import "./audiobook.css";

const clockOf = (s: number) => { const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(t % 60).padStart(2, "0")}`; };
const lengthOf = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export interface PanelProps {
  doc: Doc;
  /** The item's chapters, read when they are needed. */
  chapters(): Chapter[];
  /** The kind of button of the screen it is on. */
  button: string;
}

export function RecordingPanel({ doc, chapters, button }: PanelProps) {
  const set = useLive<AudioSet | null | undefined>(() => loadSet(doc.id).catch(() => null), [doc.id], undefined);
  const here = useLive(async () => (set ? soundHere(doc.id, set).catch(() => false) : false), [doc.id, set?.stamp, set?.from], false);
  const [busy, setBusy] = useState(""), [problem, setProblem] = useState(""), input = useRef<HTMLInputElement>(null);
  if (set === undefined) return null;

  async function add(files: File[]) {
    if (!files.length) return;
    setProblem(""); setBusy("Reading the recording…");
    try {
      const { addRecording } = await import("./add");
      const { left } = await addRecording(doc.id, files, chapters(), (n, of) => setBusy(`Reading file ${n} of ${of}…`));
      if (left.length) setProblem(`Left out, as ${left.length === 1 ? "it couldn’t" : "they couldn’t"} be read: ${left.slice(0, 5).join(", ")}${left.length > 5 ? "…" : ""}`);
    } catch (e) { setProblem((e as Error).message); }
    setBusy("");
  }
  const remove = () => { if (confirm("Remove this recording from this device?\n\nThe text, your highlights and your notes stay.")) void removeRecording(doc.id).catch(() => setProblem("It couldn’t be removed. Try again.")); };
  const picker = (label: string) => (
    <>
      <button type="button" className={button} disabled={!!busy} onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" hidden multiple aria-label="Sound files" accept="audio/*,.mp3,.m4a,.m4b,.ogg,.oga,.opus,.wav,.zip" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </>
  );
  return (
    <div className="ab-panel">
      {!set && <>
        {picker("Add a recording")}
        <p className="ab-note">A reading of this text in sound files, or a zip of them. It stays on this device. <a href="https://librivox.org" target="_blank" rel="noopener noreferrer">LibriVox (librivox.org)</a> has free recordings of old books.</p>
      </>}
      {set && !here && (set.from === "book"
        ? <p className="ab-note">The sound is on your other device. This book brought its own narration: add the book’s file on this device to hear it.</p>
        : <><p className="ab-note">The sound is on your other device. Recordings aren’t copied between devices.</p>{picker("Add it here too")}</>)}
      {set && here && set.from === "book" && <p className="ab-note">This book brought its own narration, in {set.files.length === 1 ? "one file" : `${set.files.length} files`}.</p>}
      {set && here && set.from === "own" && <>
        <p className="ab-note">{set.files.length === 1 ? set.files[0].name : `${set.files.length} files`}, {lengthOf(set.files.reduce((a, f) => a + f.seconds, 0))}.</p>
        <Matching docId={doc.id} set={set} chapters={chapters} />
        <button type="button" className={button} onClick={remove}>Remove the recording</button>
      </>}
      {busy && <p className="ab-note" role="status">{busy}</p>}
      {problem && <p className="ab-problem" role="alert">{problem}</p>}
    </div>
  );
}

/** Which chapter each file reads, to be put right where the guess is wrong. */
function Matching({ docId, set, chapters }: { docId: string; set: AudioSet; chapters(): Chapter[] }) {
  const [open, setOpen] = useState(false), [shown, setShown] = useState(60);
  const list = open ? chapters() : [];
  const move = (i: number, chapter: number) => void saveSet(docId, { ...set, reads: shift(set.reads, i, chapter, list.length) });
  return (
    <details className="ab-match" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Which part reads what</summary>
      {open && (list.length < 2 ? <p className="ab-note">This text has no chapters, so the whole recording reads the whole of it.</p> : <>
        <p className="ab-note">If one is wrong, choose its chapter. Those after it move along with it.</p>
        <ol>
          {set.stretches.slice(0, shown).map((s, i) => {
            const read = set.reads[i], last = read.count > 1 ? list[Math.min(list.length, read.chapter + read.count) - 1] : null;
            return (
              <li key={`${s.file}-${s.t0}`}>
                <span className="ab-name">{s.name}</span> <span className="ab-time">{clockOf(s.t1 - s.t0)}</span>
                <select aria-label={`${s.name} reads`} value={read.count ? read.chapter : -1} onChange={(e) => move(i, +e.target.value)}>
                  <option value={-1}>Nothing in the text</option>
                  {list.map((c, n) => <option key={c.start} value={n}>{c.title || `Part ${n + 1}`}</option>)}
                </select>
                {last && <span className="ab-time">on to {last.title}</span>}
              </li>
            );
          })}
        </ol>
        {set.stretches.length > shown && <ShowMore left={set.stretches.length - shown} onMore={() => setShown(shown + 60)} />}
      </>)}
    </details>
  );
}

/** The item's page: folded away until asked for. A book's own narration is looked for here too. */
export function ItemSound({ doc }: { doc: Doc }) {
  const [open, setOpen] = useState(false);
  const chapters = () => chaptersOf(rootOf(doc.html));
  const toggle = (now: boolean) => {
    setOpen(now);
    if (now && doc.extractor === "epub") void import("./add").then((m) => m.bookNarration(doc, () => rootOf(doc.html).textContent ?? "")).catch(() => {});
  };
  return (
    <details className="ab-item" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Recording</summary>
      {open && <RecordingPanel doc={doc} chapters={chapters} button="btn" />}
    </details>
  );
}
