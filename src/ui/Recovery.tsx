import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clearCopies, type Target } from "../lib/forever";
import { Forever } from "./Forever";
import { db, type Revision } from "../lib/db";
import { useLive } from "../lib/useLive";
import { listRevisions, onSnapshotProblem, restoreRevision, restoreSnapshot, safetySnapshot, snapshotLibrary, snapshotProblem } from "../lib/recovery";
import { bringBack, keepAsNow, listClashes } from "../lib/clashes";
import { hideGap } from "../lib/recall";
import { snapshotFiles } from "../lib/exporter";
import { listTrash, restoreFromTrash, type TrashTable } from "../lib/trash";
import { stamp } from "./download";
import { downloadFiles } from "./backup";
import { useRoute } from "./router";
import { toast } from "./toast";
import { DictationRecovery } from "./Dictation";

const KIND: Record<TrashTable, string> = { docs: "Reading", notes: "Note", highlights: "Highlight", cards: "Flashcard", tasks: "Action" };
/** Only the everyday versions of notes are cut off: there are so many of them. */
const NOTE_VERSIONS = 60;

export function Recovery() {
  const route = useRoute(); const noteId = route.params.get("note") || "";
  const trash = useLive(listTrash, [], []);
  const clashes = useLive(() => listClashes(noteId), [noteId], []);
  const versions = useLive(() => listRevisions(noteId ? "notes" : undefined, noteId || undefined), [noteId], []);
  const snapshots = useLive(() => db().snapshots.orderBy("createdAt").reverse().toArray(), [], []);
  const problem = useSyncExternalStore(onSnapshotProblem, snapshotProblem);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Recovery couldn't complete. Your existing data is kept."); }
    finally { setBusy(false); }
  }
  async function restore(version: Revision) {
    const snap = await safetySnapshot(); // never throws; a failure comes back as a warning
    await restoreRevision(version.id);
    toast("Version restored. The previous content is kept in history.");
    if (snap.warning) toast(snap.warning, true);
  }
  async function restoreLibrary(id: string, createdAt: number) {
    if (!confirm(`Put your library back to how it was on ${new Date(createdAt).toLocaleString()}?\n\nPaperdesk saves a snapshot of today's library first. Notes changed since then keep their current text in version history, and items added since then move to Trash. Item texts and your settings stay as they are.`)) return;
    const { restored, trashed } = await restoreSnapshot(id);
    toast(!restored && !trashed ? "Your library already matches that snapshot" : `Library restored: ${restored} put back, ${trashed} moved to Trash`);
  }
  async function snapshotNow() {
    const r = await snapshotLibrary(true);
    if (r.saved) toast("Snapshot saved");
    else toast(r.skipped === "unchanged" ? "No changes since the last snapshot" : "No snapshot was needed just now");
  }
  const [asking, setAsking] = useState<Target[] | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), asker = useRef<HTMLElement | null>(null);
  const ask = (targets: Target[]) => { asker.current = document.activeElement as HTMLElement; setAsking(targets); };
  // The row that asked is gone once it is deleted: the heading takes its place.
  const answered = (deleted: boolean) => { if (deleted) asker.current = heading.current; setAsking(null); };
  // Only once the dialog is gone can the page behind it take the focus.
  useEffect(() => { if (!asking) asker.current?.focus(); }, [asking]);
  // Finishes what a closed tab may have left in the copies when something was deleted for good.
  useEffect(() => { void clearCopies().catch(() => {}); }, []);
  let notes = 0;
  const history = versions.filter((v) => v.reason !== "sync-conflict" && (v.table !== "notes" || !!noteId || ++notes <= NOTE_VERSIONS));
  const nameOf = (row: any) => row.title || row.name || hideGap(row.front || "") || row.text?.slice(0, 80) || "Untitled";
  return <main className="wrap page recovery"><h1>Recovery</h1>
    <p className="lead">Restore deleted work and earlier versions. Recovery snapshots stay on this device; download backups for a separate copy.</p>
    {error && <p role="alert" className="status err">{error}</p>}
    {clashes.length > 0 && <section className="card panel"><h2>Changed on two devices</h2>
      <p className="muted">The same thing was changed in two places. This is what was left out.</p>
      <ul className="recovery-list">{clashes.map((clash) => <li key={clash.id} className="recovery-clash">
        <div><b>{clash.name}</b><p className="muted small">{new Date(clash.savedAt).toLocaleString()}</p></div>
        <ul>{clash.differs.map((x) => <li key={x.field}>
          <div><p className="muted small">{x.label}</p><p className="recovery-preview">{x.value}</p></div>
          <button className="btn" disabled={busy} aria-label={`Bring back ${x.label.toLowerCase()}: ${clash.name}`} onClick={() => void run(async () => { await bringBack(clash.id, x.field); toast("Brought back"); })}>Bring back</button>
        </li>)}</ul>
        <button className="btn ghost recovery-keep" disabled={busy} aria-label={`Keep it as it is now: ${clash.name}`} onClick={() => void run(async () => { const undo = await keepAsNow(clash.id, clash.differs.map((x) => x.field)); toast("Kept as it is now", false, { label: "Undo", run: () => void run(undo) }); })}>Keep it as it is now</button>
      </li>)}</ul>
    </section>}
    <DictationRecovery />
    <section className="card panel"><h2 ref={heading} tabIndex={-1}>Trash</h2>
      {!trash.length ? <p className="muted">Nothing in Trash.</p> : <ul className="recovery-list">{trash.map((item) => <li key={`${item.table}:${item.id}`}>
        <div><b>{item.title}</b><p className="muted small">{item.word ? "Saved word" : KIND[item.table]} · {new Date(item.deletedAt).toLocaleString()}</p>
          {!item.canRestore && <p className="muted small">This older deletion has no saved article text. Reimport the original to recover its kept highlights.</p>}</div>
        <div className="recovery-actions">
          <button className="btn" disabled={busy || !item.canRestore} onClick={() => void run(async () => { await restoreFromTrash(item.table, item.id); toast("Restored from Trash"); })}>Restore</button>
          <button className="btn ghost" disabled={busy} aria-label={`Delete for good: ${item.title}`} onClick={() => ask([item])}>Delete for good…</button>
        </div>
      </li>)}</ul>}
      {trash.length > 0 && <button className="btn ghost recovery-empty" disabled={busy} onClick={() => ask(trash)}>Empty Trash…</button>}
      {asking && <Forever targets={asking} onClose={answered} />}
    </section>
    <section className="card panel"><h2>{noteId ? "Note history" : "Version history"}</h2>
      <p className="muted">Earlier note versions are kept as you write. Recovered note copies also appear in Notes.</p>
      {!history.length ? <p>No earlier versions yet.</p> : <ul className="recovery-list">{history.map((version) => <li key={version.id}>
        <div><b>{nameOf(version.row)}</b>
          <p className="muted small">{new Date(version.savedAt).toLocaleString()} · Earlier version</p>
          <p className="recovery-preview">{String(version.row.text || version.row.back || "").slice(0, 260)}</p></div>
        <button className="btn" disabled={busy} onClick={() => void run(() => restore(version))}>Restore version</button>
      </li>)}</ul>}
    </section>
    <section className="card panel"><h2>Library snapshots</h2>
      <p className="muted">Paperdesk copies your library as you work and keeps up to five copies, spread over the last day. The texts of your items aren’t copied: they stay with the items. The copies share this browser's storage, so keep an exported file outside Paperdesk too.</p>
      {problem && <p className="status err" role="status">No new copy could be made: {problem}.</p>}
      <button className="btn" disabled={busy} onClick={() => void run(snapshotNow)}>Create snapshot now</button>
      <ul className="recovery-list">{snapshots.map((snapshot) => <li key={snapshot.id}><div><b>{new Date(snapshot.createdAt).toLocaleString()}</b></div>
        <div className="recovery-actions">
          <button className="btn" disabled={busy} onClick={() => void run(() => restoreLibrary(snapshot.id, snapshot.createdAt))}>Restore this snapshot</button>
          <button className="btn ghost" onClick={() => void run(async () => downloadFiles(await snapshotFiles(snapshot.json), `paperdesk-snapshot-${stamp(new Date(snapshot.createdAt))}`))}>Download</button>
        </div></li>)}</ul>
    </section>
  </main>;
}
