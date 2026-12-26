// "Upload a file" on the Add screen. One file is shown before it is saved, like a link. Several go into a list and are
// saved straight away.
import { useEffect, useRef, useState } from "react";
import type { Progress } from "../lib/import";
import { ENCODINGS } from "../lib/import/encodings";
import { ACCEPT, fileKey, findBySource, importFile, wasStopped } from "./deps";
import { bringOriginal, draftOf, readingTime, type Draft } from "./draft-logic";
import { messageFor } from "./errors";
import { FileList } from "./FileList";
import { addFiles, clearFiles, filesIn, isBusy, onHanded, takeFiles, useQueue } from "./file-queue";
import { Icon } from "./icons";
import { ShopHelp } from "./ShopHelp";
import { StatusLine, type Status } from "./StatusLine";
import "./files.css";

export function FilePanel({ folder, onDraft, onFiles }: { folder: string; onDraft: (d: Draft | null) => void; onFiles: () => void }) {
  const [now, setNow] = useState<Progress & { name: string } | null>(null), [status, setStatus] = useState<Status>(null), [over, setOver] = useState(false);
  const running = useRef<AbortController | null>(null), picker = useRef<HTMLInputElement>(null), panel = useRef<HTMLLabelElement>(null);
  const { rows } = useQueue(), listed = rows.some(isBusy);
  const busy = !!now, hadKeys = useRef(false);
  // A text file whose letters had to be guessed: the person can say which alphabet it is.
  const [letters, setLetters] = useState<{ file: File; encoding: string } | null>(null);
  // While a file is read the picker can't be used, and Cancel and the list go away when they are done with. The browser lets
  // go of the keyboard then: the picker gets it back.
  useEffect(() => {
    if (busy || !hadKeys.current) return;
    hadKeys.current = false;
    if (document.activeElement === document.body) picker.current?.focus({ preventScroll: true });
  }, [busy, rows.length]);

  async function one(file: File, encoding?: string) {
    running.current?.abort();
    const stop = (running.current = new AbortController());
    hadKeys.current = document.activeElement === picker.current;
    // Dropped while an earlier file was looked at further down: go where it is told how this one is getting on.
    if ((panel.current?.getBoundingClientRect().top ?? 0) < 0) panel.current!.scrollIntoView({ block: "center" });
    setStatus(null);
    setLetters(encoding ? { file, encoding } : null);
    setNow({ name: file.name, text: "Opening the file", done: 0, total: 0 });
    try {
      const key = await fileKey(file), known = await findBySource(key).catch(() => undefined);
      if (known) {
        const more = (await bringOriginal(known, file)) ? " Its original file is now on this device too." : undefined;
        onDraft(null);
        return setStatus({ text: "", twin: known, more });
      }
      const made = await importFile(file, (p) => { if (!stop.signal.aborted) setNow({ ...p, name: file.name }); }, { signal: stop.signal, key, encoding });
      setLetters(made.encoding ? { file, encoding: made.encoding } : null);
      setStatus({ text: `Done: ${made.pages ? `${made.pages} page${made.pages === 1 ? "" : "s"}, ` : ""}about ${readingTime(made.result.words)} of reading.` });
      onDraft(draftOf(made, file));
    } catch (e) {
      if (!wasStopped(e)) setStatus({ text: messageFor(e), err: true });
    } finally {
      if (running.current === stop) { running.current = null; setNow(null); }
    }
  }
  function cancel() {
    running.current?.abort();
    running.current = null;
    hadKeys.current = true;
    setNow(null);
    setStatus({ text: "Stopped. Nothing was added." });
  }
  useEffect(() => () => running.current?.abort(), []);

  function take(files: File[]) {
    if (!files.length || running.current) return; // one at a time: a second would race the first
    onFiles();
    setLetters(null);
    if (files.length === 1 && !listed) return void one(files[0]);
    onDraft(null);
    setStatus(null);
    addFiles(files, folder);
  }
  // Files dropped somewhere else in the app come here.
  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    const look = () => latest.current(takeFiles());
    const t = setTimeout(look), off = onHanded(look);
    return () => { clearTimeout(t); off(); };
  }, []);

  const pct = now?.total ? Math.round((now.done / now.total) * 100) : 0;
  return (
    <>
      {rows.length > 0 && <FileList onClear={() => { hadKeys.current = true; clearFiles(); }} />}
      <label ref={panel} className={`drop${over && !busy ? " over" : ""}${rows.length ? " small" : ""}`} aria-disabled={busy}
        onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void filesIn(e.dataTransfer).then(take); }}>
        <Icon name="upload" />
        <b>{rows.length ? "Add more files" : <>Choose a file<span className="by-mouse"> or drop it here</span></>}</b>
        <span className="muted">EPUB, PDF, Word, Markdown, text or web page. You can choose several.</span>
        <input ref={picker} className="sr" type="file" multiple accept={ACCEPT} disabled={busy}
          onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; take(files); }} />
      </label>
      {/* Said once: the chapters go by too fast to be read out. The bar can be asked. */}
      <p className="sr" role="status">{now && `Opening ${now.name}`}</p>
      {now && (
        <div className="progress">
          <div className="bar" role="progressbar" aria-label={`Opening ${now.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={now.text}><span style={{ width: `${pct}%` }} /></div>
          <div className="progress-row"><span aria-hidden="true">{now.text}…</span><button type="button" className="btn" onClick={cancel}>Cancel</button></div>
        </div>
      )}
      <StatusLine status={status} />
      {letters && (
        <label className="field" style={{ marginTop: 12 }}>Letters look wrong?
          <select value={letters.encoding} onChange={(e) => void one(letters.file, e.target.value)}>{ENCODINGS.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        </label>
      )}
      <ShopHelp />
    </>
  );
}
