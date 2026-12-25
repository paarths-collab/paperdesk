import { useState } from "react";
import { db, type Revision } from "../lib/db";
import { useLive } from "../lib/useLive";
import { listRevisions, restoreRevision, restoreSnapshot, safetySnapshot, snapshotLibrary } from "../lib/recovery";
import { snapshotFile } from "../lib/exporter";
import { listTrash, restoreFromTrash } from "../lib/trash";
import { downloadBlob, stamp } from "./download";
import { useRoute } from "./router";
import { toast } from "./toast";
import { DictationRecovery } from "./Dictation";

export function Recovery() {
  const route = useRoute(); const noteId = route.params.get("note") || "";
  const trash = useLive(listTrash, [], []);
  const versions = useLive(() => listRevisions(noteId ? "notes" : undefined, noteId || undefined), [noteId], []);
  const snapshots = useLive(() => db().snapshots.orderBy("createdAt").reverse().toArray(), [], []);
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
    if (!confirm(`Put your library back to how it was on ${new Date(createdAt).toLocaleString()}?\n\nPaperdesk saves a snapshot of today's library first. Notes changed since then keep their current text in version history, and items added since then move to Trash. Your settings stay as they are.`)) return;
    const { restored, trashed } = await restoreSnapshot(id);
    toast(!restored && !trashed ? "Your library already matches that snapshot" : `Library restored: ${restored} put back, ${trashed} moved to Trash`);
  }
  async function snapshotNow() {
    const r = await snapshotLibrary(true);
    if (r.warning) toast(r.warning, true);
    else if (r.saved) toast("Snapshot saved");
    else toast(r.skipped === "unchanged" ? "No changes since the last snapshot" : "No snapshot was needed just now");
  }
  return <main className="wrap page recovery"><h1>Recovery</h1>
    <p className="lead">Restore deleted work and earlier versions. Recovery snapshots stay on this device; download backups for a separate copy.</p>
    {error && <p role="alert" className="status err">{error}</p>}
    <DictationRecovery />
    <section className="card panel"><h2>Trash</h2>
      {!trash.length ? <p className="muted">Nothing in Trash.</p> : <ul className="recovery-list">{trash.map((item) => <li key={`${item.table}:${item.id}`}>
        <div><b>{item.title}</b><p className="muted small">{item.table === "docs" ? "Reading" : item.table === "notes" ? "Note" : "Highlight"} · {new Date(item.deletedAt).toLocaleString()}</p>
          {!item.canRestore && <p className="muted small">This older deletion has no saved article text. Reimport the original to recover its kept highlights.</p>}</div>
        <button className="btn" disabled={busy || !item.canRestore} onClick={() => void run(async () => { await restoreFromTrash(item.table, item.id); toast("Restored from Trash"); })}>Restore</button>
      </li>)}</ul>}
    </section>
    <section className="card panel"><h2>{noteId ? "Note history" : "Version history"}</h2>
      <p className="muted">Earlier note versions are kept as you write. Concurrent edits are preserved here; recovered note copies also appear in Notes.</p>
      {!versions.length ? <p>No earlier versions yet.</p> : <ul className="recovery-list">{[...versions].sort((a,b) => b.savedAt - a.savedAt).slice(0, 60).map((version) => <li key={version.id}>
        <div><b>{version.row.title || version.row.text?.slice(0, 80) || "Untitled"}</b>
          <p className="muted small">{new Date(version.savedAt).toLocaleString()} · {version.reason === "sync-conflict" ? "Concurrent change" : "Earlier version"}</p>
          <p className="recovery-preview">{String(version.row.text || "").slice(0, 260)}</p></div>
        <button className="btn" disabled={busy} onClick={() => void run(() => restore(version))}>Restore version</button>
      </li>)}</ul>}
    </section>
    <section className="card panel"><h2>Library snapshots</h2>
      <p className="muted">Paperdesk saves the whole library as you work and keeps up to five copies, spread over the last day. They share this browser's storage, so keep an exported file outside Paperdesk too.</p>
      <button className="btn" disabled={busy} onClick={() => void run(snapshotNow)}>Create snapshot now</button>
      <ul className="recovery-list">{snapshots.map((snapshot) => <li key={snapshot.id}><div><b>{new Date(snapshot.createdAt).toLocaleString()}</b></div>
        <div className="recovery-actions">
          <button className="btn" disabled={busy} onClick={() => void run(() => restoreLibrary(snapshot.id, snapshot.createdAt))}>Restore this snapshot</button>
          <button className="btn ghost" onClick={() => void run(async () => downloadBlob(await snapshotFile(snapshot.json), `paperdesk-snapshot-${stamp(new Date(snapshot.createdAt))}.json`))}>Download</button>
        </div></li>)}</ul>
    </section>
  </main>;
}
