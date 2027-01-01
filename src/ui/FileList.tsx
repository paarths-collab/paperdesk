// The list of files that are brought in together: how far each one is, what came of it, and a way to open it.
import { PROTECTED } from "../lib/import/protected";
import { memo, useRef, useState } from "react";
import { NO_FOLDER, pathLabel } from "../lib/folders";
import { otherLang } from "./common";
import { fileSize } from "./draft-logic";
import { messageFor } from "./errors";
import { FolderPicker, useFolders } from "./Folders";
import { isBusy, retryFile, setQueueFolder, setQueueKeep, stopFiles, useQueue, type Row } from "./file-queue";
import { Icon } from "./icons";
import { hrefFor } from "./router";
import { Switch } from "./settings/parts";
import { toast } from "./toast";

const count = (rows: Row[], ...states: Row["state"][]) => rows.filter((r) => states.includes(r.state)).length;
/** "Done: 10 added, 1 already in your library, 1 couldn’t be opened." */
function outcome(rows: Row[]): string {
  const parts = ([[count(rows, "added"), "added"], [count(rows, "known"), "already in your library"], [count(rows, "double"), "to look at"], [count(rows, "failed"), "couldn’t be opened"], [count(rows, "stopped"), "not added"]] as const).filter(([n]) => n);
  return `${count(rows, "stopped") ? "Stopped" : "Done"}: ${parts.map(([n, what]) => `${n} ${what}`).join(", ")}.`;
}

const SAID: Record<Row["state"], string> = { waiting: "Waiting", working: "", added: "Added", known: "Already in your library", double: "", failed: "Couldn’t open", stopped: "Not added" };
const ICON: Partial<Record<Row["state"], string>> = { added: "check", known: "check", double: "info", failed: "info" };

const OneFile = memo(function OneFile({ row }: { row: Row }) {
  const line = useRef<HTMLLIElement>(null), { state, doc, text } = row, titled = doc && state !== "double", name = titled ? doc.title : row.file.name;
  const words = state === "working" ? `${text}…` : [SAID[state], text].filter(Boolean).join(state === "failed" ? ": " : ". ");
  /** The button goes away, so the keyboard waits on the line, where "Open" comes. */
  const again = (anyway: boolean) => { line.current?.focus(); retryFile(row.id, anyway); };
  return (
    <li ref={line} tabIndex={-1} className={`file is-${state}`}>
      <div className="file-words">
        <b lang={titled ? otherLang(doc.lang) : undefined}>{name}</b>
        <span className="file-state">{ICON[state] && <Icon name={ICON[state]} />}<span>{words}</span></span>
        {state === "working" && <div className="bar"><span style={{ width: `${Math.round(row.part * 100)}%` }} /></div>}
      </div>
      <div className="file-does">
        {text === PROTECTED && <a className="btn" href={hrefFor.bring()}>Bring highlights</a>}
        {(state === "added" || state === "known") && doc && <a className="btn" href={hrefFor.read(doc.id)} aria-label={`Open ${doc.title}`}>Open</a>}
        {state === "double" && doc && <>
          <a className="btn" href={hrefFor.read(doc.id)} aria-label={`Open that one: ${doc.title}`}>Open that one</a>
          <button type="button" className="btn" onClick={() => again(true)} aria-label={`Add it anyway: ${row.file.name}`}>Add it anyway</button>
        </>}
        {state === "stopped" && <button type="button" className="btn" onClick={() => again(false)} aria-label={`Add ${row.file.name}`}>Add</button>}
      </div>
    </li>
  );
});

export function FileList({ onClear }: { onClear: () => void }) {
  const { rows, folder, keep } = useQueue(), { folders, tree } = useFolders(), [picking, setPicking] = useState(false);
  const busy = rows.some(isBusy), done = rows.filter((r) => !isBusy(r)).length, inFolder = folder && tree.byId.has(folder) ? folder : NO_FOLDER;
  // Originals are kept of books and PDFs only; until a file was read, its name tells.
  const worth = rows.filter((r) => r.worth ?? (isBusy(r) && /\.(epub|pdf)$/i.test(r.file.name))).reduce((n, r) => n + r.file.size, 0);
  const place = inFolder ? pathLabel(tree, inFolder) : "No folder";
  return (
    <section className="files" aria-label="Files">
      <div className="files-top">
        <p role="status">{busy ? `${done} of ${rows.length} files` : outcome(rows)}</p>
        {busy ? <button type="button" className="btn" onClick={stopFiles}>Stop</button> : <button type="button" className="btn ghost" onClick={onClear}>Clear the list</button>}
      </div>
      <ul>{rows.map((r) => <OneFile key={r.id} row={r} />)}</ul>
      <div className="files-line">
        <span>Saved in</span>
        <button type="button" className="btn folderpick" onClick={() => setPicking(true)} aria-label={`Folder: ${place}. Change`}><Icon name={inFolder ? "folder" : "inbox"} /><span>{place}</span></button>
      </div>
      {worth > 0 && (
        <div className="files-line keep-file">
          <span>Keep the original files on this device<span className="muted">{fileSize(worth)}</span></span>
          <Switch name="Keep the original files on this device" on={keep} onChange={(v) => { setQueueKeep(v).catch((e) => toast(messageFor(e), true)); }} />
        </div>
      )}
      {!keep && rows.some((r) => r.left) && <p className="muted files-left">Some pictures are only in the original files. Without them you see a short note in their place.</p>}
      {picking && (
        <FolderPicker folders={folders} title="Save in folder" confirm="Choose" noneLabel="No folder" initial={inFolder}
          onPick={(id) => setQueueFolder(id).catch((e) => toast(messageFor(e), true))} onClose={() => setPicking(false)} />
      )}
    </section>
  );
}
