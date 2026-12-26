// "Upload a file" on the Add screen. One file is shown before it is saved, like a link. Several go into a list and are
// saved straight away. The work itself is in file-queue.ts, so it goes on when this screen is left.
import { useEffect, useRef, useState } from "react";
import { ENCODINGS } from "../lib/import/encodings";
import { ACCEPT } from "./deps";
import { FileList } from "./FileList";
import { cancelOne, clearFiles, filesIn, NOTHING_THERE, onHanded, readOne, seeOne, takeFiles, takeIn, useQueue } from "./file-queue";
import { Icon } from "./icons";
import { ShopHelp } from "./ShopHelp";
import { StatusLine } from "./StatusLine";
import { toast } from "./toast";
import "./files.css";

export function FilePanel({ folder, visible, onFiles }: { folder: string; visible: boolean; onFiles: () => void }) {
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null), panel = useRef<HTMLLabelElement>(null);
  const { rows, one } = useQueue(), now = one?.progress ? { ...one.progress, name: one.file.name } : null;
  const busy = !!now, draft = one?.draft ?? null, hadKeys = useRef(false);
  // Cancel and the list go away when they are done with, and the browser lets go of the keyboard then: the picker gets it back.
  useEffect(() => {
    if (busy || !hadKeys.current) return;
    hadKeys.current = false;
    if (document.activeElement === document.body) picker.current?.focus({ preventScroll: true });
  }, [busy, rows.length]);
  useEffect(() => { if (visible) seeOne(); }, [visible, one?.status]);

  function cancel() {
    hadKeys.current = true;
    cancelOne();
  }

  function take(files: File[]) {
    if (!files.length) return;
    onFiles();
    const where = takeIn(files, folder);
    // The file that waits to be saved, chosen again: its preview is what there is to see.
    if (draft && files.every((f) => f.name === one!.file.name && f.size === one!.file.size)) panel.current?.closest("main")?.querySelector(".result:not([hidden])")?.scrollIntoView?.({ block: "start" });
    if (where !== "one") return;
    hadKeys.current = document.activeElement === picker.current;
    // Dropped while an earlier file was looked at further down: go where it is told how this one is getting on.
    if ((panel.current?.getBoundingClientRect().top ?? 0) < 0) panel.current!.scrollIntoView({ block: "center" });
  }
  // Files dropped somewhere else in the app come here.
  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    const look = () => latest.current(takeFiles());
    const t = setTimeout(look), off = onHanded(look);
    return () => { clearTimeout(t); off(); };
  }, []);

  const pct = now?.total ? Math.round((now.done / now.total) * 100) : 0, more = rows.length > 0 || busy || !!draft;
  return (
    <>
      {rows.length > 0 && <FileList onClear={() => { hadKeys.current = true; clearFiles(); }} />}
      <label ref={panel} className={`drop${over ? " over" : ""}${rows.length ? " small" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void filesIn(e.dataTransfer).then((list) => (list.length ? take(list) : toast(NOTHING_THERE, true))); }}>
        <Icon name="upload" />
        <b>{more ? "Add more files" : <>Choose a file<span className="by-mouse"> or drop it here</span></>}</b>
        <span className="muted">EPUB, PDF, Word, Markdown, text or web page. You can choose several.</span>
        <input ref={picker} className="sr" type="file" multiple accept={ACCEPT}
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
      <StatusLine status={one?.status ?? null} />
      {one?.encoding && (
        <label className="field" style={{ marginTop: 12 }}>Letters look wrong?
          <select value={one.encoding} onChange={(e) => readOne(one.file, e.target.value)}>{ENCODINGS.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        </label>
      )}
      <ShopHelp />
    </>
  );
}
