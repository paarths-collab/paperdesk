// Newsletters without the inbox: a calm list of what arrived, new senders waiting to be let in, and who may send.
import { useEffect, useState } from "react";
import { emptyInbox, useInbox } from "../lib/inbox";
import { unsubscribeAt } from "../lib/mail/addresses";
import { addLetter, allSenders, block, dropWaiting, forget, letIn, sortFrom, waitingLettersHere, type Sender, type Waiting } from "../lib/mail/senders";
import type { Doc, Folder } from "../lib/types";
import { listDocs, listFolders, sanitizeArticle, useLive } from "./deps";
import { Empty, otherLang } from "./common";
import { messageFor } from "./errors";
import { hrefFor } from "./router";
import { toast } from "./toast";
import "./letters.css";

const OLD = 14 * 86_400_000;
const day = (d: Doc) => new Date(d.published || d.addedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const failed = (e: unknown) => toast(messageFor(e), true);

function Unsubscribe({ sender }: { sender: Sender }) {
  const [sent, setSent] = useState(false), u = sender.unsubscribe;
  if (!u) return <p className="muted small">These letters don’t say how to unsubscribe. “Block here” still works.</p>;
  const send = async () => {
    if (!confirm(`Ask ${sender.name} to stop sending? Paperdesk tells their server once.`)) return;
    try { await unsubscribeAt(u.url); setSent(true); toast("They were asked to stop"); } catch (e) { failed(e); }
  };
  if (u.oneClick) return <button type="button" className="btn" disabled={sent} onClick={() => void send()}>{sent ? "Asked to stop" : "Unsubscribe at the sender"}</button>;
  return u.url
    ? <a className="btn" href={u.url} target="_blank" rel="noopener noreferrer">Unsubscribe at the sender</a>
    : <a className="btn" href={u.mail}>Unsubscribe by e-mail</a>;
}

async function blockHere(key: string, name: string) {
  try {
    const undo = await block(key);
    toast(`${name} is blocked`, false, { label: "Undo", run: () => void undo().catch(failed) });
  } catch (e) { failed(e); }
}

async function dropOne(row: string) {
  try {
    const undo = await dropWaiting(row);
    toast("Letter deleted", false, { label: "Undo", run: () => void undo().catch(failed) });
  } catch (e) { failed(e); }
}

/** `one`: the sender is let in already, and only this letter is being decided. */
function WaitingLetter({ w, folders, open, one }: { w: Waiting & { row: string }; folders: Folder[]; open: boolean; one: boolean }) {
  const [folder, setFolder] = useState(""), [shown, setShown] = useState(open);
  return (
    <li className="card letter-new">
      <h3 lang={otherLang(w.doc.lang)}>{w.doc.title}</h3>
      <p className="muted">{w.name}{w.address && w.name !== w.address ? ` · ${w.address}` : ""}</p>
      {!w.checked && <p className="warn-note">Paperdesk couldn’t check that this really comes from that address.</p>}
      {w.gmail?.code && <p className="letter-code">Gmail’s confirmation number: <strong>{w.gmail.code}</strong></p>}
      {w.gmail?.link && <p><a href={w.gmail.link} target="_blank" rel="noopener noreferrer">Open Gmail’s confirmation page</a></p>}
      <details open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
        <summary>Read the letter</summary>
        {shown && <div className="letter-body" tabIndex={0} role="region" aria-label="The letter" lang={w.doc.lang} dir="auto" dangerouslySetInnerHTML={{ __html: sanitizeArticle(w.doc.html) }} />}
      </details>
      <div className="letter-acts">
        {one ? <>
          <button type="button" className="btn" onClick={() => void addLetter(w.row).catch(failed)}>Add this letter</button>
          <button type="button" className="btn" onClick={() => void dropOne(w.row)}>Delete</button>
        </> : <>
          {folders.length > 0 && <label>Folder <select value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">None</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
          <button type="button" className="btn primary" onClick={() => void letIn(w.sender, { folder }).catch(failed)}>Let in</button>
          <button type="button" className="btn" onClick={() => void blockHere(w.sender, w.name)}>Block</button>
        </>}
      </div>
    </li>
  );
}

const Row = ({ d }: { d: Doc }) => (
  <li><a href={hrefFor.read(d.id)}><b lang={otherLang(d.lang)}>{d.title}</b><span className="muted">{d.siteName} · {day(d)}</span></a></li>
);

function SenderRow({ s, folders }: { s: Sender & { key: string }; folders: Folder[] }) {
  const [tags, setTags] = useState(s.tags.join(", "));
  const sort = (folder: string, list: string) => void sortFrom(s.key, folder, list.split(",").map((t) => t.trim()).filter(Boolean)).catch(failed);
  return (
    <li>
      <details>
        <summary><b>{s.name}</b>{s.state === "blocked" && <span className="muted"> · Blocked</span>}</summary>
        {s.state === "blocked" ? <button type="button" className="btn" onClick={() => void forget(s.key).catch(failed)}>Allow again</button> : (
          <div className="letter-sender">
            {folders.length > 0 && <label>Folder <select value={s.folder} onChange={(e) => sort(e.target.value, tags)}><option value="">None</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
            <label>Tags <input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => sort(s.folder, tags)} placeholder="news, work" /></label>
            <p><b>Stop getting this</b></p>
            <div className="letter-acts"><Unsubscribe sender={s} /><button type="button" className="btn" onClick={() => void blockHere(s.key, s.name)}>Block here</button></div>
          </div>
        )}
      </details>
    </li>
  );
}

export default function Letters() {
  const inbox = useInbox();
  const waiting = useLive(() => waitingLettersHere(), [], null);
  const senders = useLive(() => allSenders(), [], []);
  const docs = useLive(async () => (await listDocs()).filter((d) => d.extractor === "mail"), [], null);
  const folders = useLive(() => listFolders(), [], []);
  useEffect(() => { void emptyInbox(); }, []);
  if (!waiting || !docs) return <main className="wrap page letters" aria-busy="true"><h1>Letters</h1></main>;

  // One card for each new sender, its oldest letter that could be checked, if any: the others come in with it. A
  // letter that is waiting although its sender is let in (it couldn't be checked) has a card of its own.
  const allowed = new Set(senders.filter((s) => s.state === "in").map((s) => s.key));
  const first = waiting.filter((w) => allowed.has(w.sender) || w === (waiting.find((x) => x.sender === w.sender && x.checked) ?? waiting.find((x) => x.sender === w.sender)));
  const sorted = [...docs].sort((a, b) => b.addedAt - a.addedAt), limit = Date.now() - OLD;
  const fresh = sorted.filter((d) => !d.openedAt && d.addedAt >= limit), older = sorted.filter((d) => !d.openedAt && d.addedAt < limit), read = sorted.filter((d) => d.openedAt);
  const more = (title: string, list: Doc[]) => list.length > 0 && <details className="letter-more"><summary>{title} ({list.length})</summary><ul className="letter-list">{list.slice(0, 100).map((d) => <Row key={d.id} d={d} />)}</ul></details>;

  return (
    <main className="wrap page letters">
      <h1>Letters</h1>
      {inbox.error && <p className="status err" role="alert">{inbox.error}</p>}
      {first.length > 0 && (
        <section aria-labelledby="new-senders">
          <h2 id="new-senders">{first.some((w) => allowed.has(w.sender)) ? "Waiting for you" : "New senders"}</h2>
          <ul className="letter-waiting">{first.map((w, i) => <WaitingLetter key={w.row} w={w} folders={folders} open={i === 0} one={allowed.has(w.sender)} />)}</ul>
        </section>
      )}
      {fresh.length > 0 && <ul className="letter-list" aria-label="New letters">{fresh.map((d) => <Row key={d.id} d={d} />)}</ul>}
      {!first.length && !docs.length && <Empty title="No letters yet"><p>Make an address in <a href={hrefFor.settings("letters")}>Settings</a>, or add a saved letter (.eml) as a file.</p></Empty>}
      {!first.length && !fresh.length && docs.length > 0 && <p className="muted">Nothing new.</p>}
      {more("Older, not read", older)}
      {more("Read", read)}
      {senders.length > 0 && (
        <details className="letter-more">
          <summary>Senders ({senders.length})</summary>
          <ul className="letter-senders">{senders.map((s) => <SenderRow key={s.key} s={s} folders={folders} />)}</ul>
        </details>
      )}
    </main>
  );
}
