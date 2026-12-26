// The one drop area for every kind of file, with a way to paste, and the Kobo's drive for browsers that can open it.
import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { Icon } from "../icons";

interface Folder {
  getDirectoryHandle(name: string): Promise<Folder>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<File> }>;
}
const picker = () => (window as unknown as { showDirectoryPicker?: () => Promise<Folder> }).showDirectoryPicker;

/** The Kobo's database (and the newest changes beside it) from the chosen drive or its ".kobo" folder. */
async function koboFiles(root: Folder): Promise<File[]> {
  const folder = await root.getDirectoryHandle(".kobo").catch(() => root);
  const get = async (name: string) => (await folder.getFileHandle(name)).getFile();
  const db = await get("KoboReader.sqlite");
  return [db, ...(await get("KoboReader.sqlite-wal").then((f) => [f], () => []))];
}

/** What was dropped, with what is inside dropped folders. */
export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory)) return [...data.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
    if (out.length >= 500 || depth > 5) return;
    if (entry.isFile) out.push(await new Promise<File>((yes, no) => (entry as FileSystemFileEntry).file(yes, no)));
    else {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const some = await new Promise<FileSystemEntry[]>((yes, no) => reader.readEntries(yes, no));
        if (!some.length) break;
        for (const child of some) await walk(child, depth + 1);
      }
    }
  };
  for (const e of entries) await walk(e, 0);
  return out;
}

export function Drop(props: { kobo: boolean; pasteOpen: boolean; busy: boolean; onFiles: (files: File[]) => void; onPaste: (html: string, text: string) => void }) {
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(props.pasteOpen);
  const [trouble, setTrouble] = useState("");
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const openKobo = async () => {
    setTrouble("");
    try {
      const root = await picker()!();
      props.onFiles(await koboFiles(root));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setTrouble("No Kobo database was found there. Choose the drive “KOBOeReader” itself, or choose the file.");
    }
  };
  const paste = (e: ClipboardEvent) => {
    const html = e.clipboardData.getData("text/html"), text = e.clipboardData.getData("text/plain");
    if (!html && !text) return;
    e.preventDefault();
    props.onPaste(html, text);
  };

  return (
    <div className="bring-drop" data-over={over || undefined}
      onDragOver={(e: DragEvent) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
      {props.kobo && !!picker() && (
        <button type="button" className="btn primary" disabled={props.busy} onClick={() => void openKobo()}><Icon name="folder" />Open the Kobo drive</button>
      )}
      <button type="button" className={`btn${props.kobo && picker() ? "" : " primary"}`} disabled={props.busy} onClick={() => input.current?.click()}><Icon name="upload" />Choose files</button>
      <p className="muted small">or drop them here</p>
      <input ref={input} type="file" multiple hidden aria-label="Choose files to bring in" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) props.onFiles(files); }} />
      {pasting
        ? <>
          <textarea className="bring-paste" rows={3} aria-label="Paste your highlights here" placeholder="Paste your highlights here" value={typed} onChange={(e) => setTyped(e.target.value)} onPaste={paste} disabled={props.busy} />
          {typed.trim() && <button type="button" className="btn sm" disabled={props.busy} onClick={() => props.onPaste("", typed)}>Read this text</button>}
        </>
        : <button type="button" className="btn sm ghost" onClick={() => setPasting(true)}>Paste text instead</button>}
      {trouble && <p className="danger small" role="alert">{trouble}</p>}
    </div>
  );
}
