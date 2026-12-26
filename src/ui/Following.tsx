// "#/following": blogs, newsletters and research. A calm list, newest first, and nothing that counts or pushes.
// Reading from here doesn't add to the library (lib/feeds/loose.ts).
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { exportOpml, findFeeds, follow, importOpml, lookedAt, sources as listSources, unfollow } from "../lib/feeds/follow";
import type { Found } from "../lib/feeds/find";
import { fetchFull, openItem, saveItem, setHidden } from "../lib/feeds/items";
import { checkDue, SAYS_AFTER, DAY } from "../lib/feeds/poll";
import { AskError, NO_SERVER, said } from "../lib/feeds/server";
import { changeState, getStates, type Following as Followed, type ListItem, type SourceState } from "../lib/feeds/store";
import { useOnline } from "../lib/online";
import { inMinutes } from "../lib/reading";
import { addFeed, removeFeed } from "../lib/study";
import { ShowMore } from "./common";
import { listFolders, useLive } from "./deps";
import { downloadBlob, stamp } from "./download";
import { Icon } from "./icons";
import { hrefFor, navigate } from "./router";
import { toast } from "./toast";
import "./following.css";

const EVERY = 15 * 60_000, FIRST = 60;
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const minutes = (words: number) => inMinutes(Math.max(1, Math.round(words / 230)));

interface Row { source: Followed; item: ListItem }

export function Following() {
  const feeds = useLive(() => listSources(), [], null as Followed[] | null);
  const states = useLive(() => getStates(), [], new Map<string, SourceState>());
  const [looked, setLooked] = useState<number | null>(null);
  const [noServer, setNoServer] = useState(false);
  const [checking, setChecking] = useState(false);
  const [upTo, setUpTo] = useState(FIRST);
  const online = useOnline();
  const latest = useRef(feeds);
  latest.current = feeds;

  useEffect(() => { void lookedAt().then(setLooked); }, []);

  async function check(asked: boolean) {
    if (!latest.current?.length) return;
    setChecking(true);
    try {
      await checkDue(latest.current, { asked });
      setNoServer(false);
    } catch (e) {
      if (e instanceof AskError && e.code === "no-server") setNoServer(true);
      else toast(said(e), true);
    } finally {
      setChecking(false);
    }
  }
  const ready = !!feeds?.length;
  useEffect(() => {
    if (!ready || !online) return;
    void check(false);
    const t = setInterval(() => void check(false), EVERY);
    return () => clearInterval(t);
  }, [ready, online]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (feeds ?? [])
    .flatMap((source) => (states.get(source.id)?.items ?? []).filter((item) => !item.hidden).map((item) => ({ source, item })))
    .sort((a, b) => b.item.published - a.item.published), [feeds, states]);
  const isNew = (r: Row) => looked !== null && r.item.firstSeen > looked && !r.item.openedAt;
  const shown = rows.slice(0, upTo);
  const groups = [["New", shown.filter(isNew)], ["Earlier", shown.filter((r) => !isNew(r))]] as const;

  async function clear() {
    const by = new Map<string, string[]>();
    for (const { source, item } of rows) by.set(source.id, [...(by.get(source.id) ?? []), item.key]);
    for (const [id, keys] of by) await setHidden(id, keys, true);
    toast("The list is empty", false, { label: "Undo", run: () => { for (const [id, keys] of by) void setHidden(id, keys, false); } });
  }

  return (
    <main className="wrap page following">
      <h1>Following</h1>
      <Add onNoServer={() => setNoServer(true)} />
      {noServer && <p className="note" role="status">{NO_SERVER} You can still bring in a list from an OPML file, and read what is already here.</p>}
      {!online && <p className="note">You’re offline. What is already here can be read.</p>}

      {feeds && !feeds.length && <div className="empty"><b>Follow a writer</b>Paste the address of a blog, newsletter or research list above. New pieces wait here, and nothing is added to your library unless you save it.</div>}

      {ready && <>
        <p className="note fw-quiet">Reading here doesn’t add to your library. Save, highlight or read on, and it stays.</p>
        <div className="fw-tools">
          <button type="button" className="btn" disabled={checking || !online} onClick={() => void check(true)}><Icon name="refresh" />{checking ? "Checking…" : "Check now"}</button>
          {rows.length > 0 && <button type="button" className="btn ghost" onClick={() => void clear()}>Clear</button>}
        </div>
        {!rows.length && !checking && <p className="muted">Nothing waiting. New pieces show up here when you open this page.</p>}
      </>}

      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title} aria-label={title}>
          <h2>{title}</h2>
          <ul className="fw-list">{list.map((r) => <Item key={r.item.docId} {...r} />)}</ul>
        </section>
      ))}
      {rows.length > upTo && <ShowMore left={rows.length - upTo} onMore={(all) => setUpTo(all ? rows.length : upTo + FIRST)} />}

      {ready && <Sources feeds={feeds} states={states} />}
    </main>
  );
}

function Item({ source, item }: Row) {
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const run = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setProblem("");
    try { await work(); } catch (e) { setProblem(said(e)); } finally { setBusy(""); }
  };
  const read = () => run("read", async () => navigate(hrefFor.read(await openItem(source, item))));
  const full = () => run("full", async () => {
    const whole = await fetchFull(source, item);
    navigate(hrefFor.read(await openItem(source, whole)));
  });
  const hide = () => {
    void setHidden(source.id, [item.key], true).then(() => toast("Put aside", false, { label: "Undo", run: () => void setHidden(source.id, [item.key], false) }));
  };
  const teaser = !item.full && !!item.link;
  return (
    <li className="fw-item">
      <p className="fw-from">{source.title} · {WHEN.format(item.published)}{teaser ? "" : ` · ${minutes(item.words)}`}{item.saved ? " · In your library" : ""}</p>
      <h3 lang={item.lang || undefined} dir="auto">{item.title}</h3>
      {item.summary && <p className="fw-summary" lang={item.lang || undefined} dir="auto">{item.summary}</p>}
      <div className="fw-acts">
        {teaser && <button type="button" className="btn" disabled={!!busy} onClick={() => void full()}>{busy === "full" ? "Fetching…" : "Get the full article"}</button>}
        <button type="button" className="btn" disabled={!!busy} onClick={() => void read()}>Read{teaser ? " the summary" : ""}</button>
        {!item.saved && <button type="button" className="btn ghost" disabled={!!busy} onClick={() => void run("save", async () => { await saveItem(source, item); toast("Saved to your library"); })}>Save for later</button>}
        <button type="button" className="btn ghost" onClick={hide}>Not for me</button>
      </div>
      {problem && <p className="fw-problem" role="alert">{problem} {item.link && <a href={item.link} target="_blank" rel="noopener noreferrer">Open it there</a>}</p>}
    </li>
  );
}

/** The box for an address, what was found there, and lists from and to a file. */
function Add({ onNoServer }: { onNoServer: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; err?: boolean } | null>(null);
  const [choice, setChoice] = useState<Found[]>([]);
  const file = useRef<HTMLInputElement>(null);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); } catch (e) {
      if (e instanceof AskError && e.code === "no-server") { onNoServer(); setStatus(null); }
      else setStatus({ text: said(e), err: true });
    } finally { setBusy(false); }
  }
  async function take(found: Found) {
    const source = await follow(found);
    setChoice([]);
    setTyped("");
    setStatus({ text: `Following ${source.title}.` });
  }
  async function list(text: string) {
    const done = await importOpml(text);
    if (!done) return setStatus({ text: "That isn’t an OPML list of feeds.", err: true });
    setTyped("");
    setStatus({ text: `Added ${done.added} ${done.added === 1 ? "source" : "sources"}${done.known ? `; ${done.known} you follow already` : ""}.` });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const value = typed.trim();
    if (!value || busy) return;
    void attempt(async () => {
      if (/^<(\?xml|opml)/i.test(value)) return list(value);
      setChoice([]);
      setStatus({ text: "Looking for a feed there…" });
      const found = await findFeeds(value);
      if (found.length === 1) return take(found[0]);
      setChoice(found);
      setStatus({ text: "There are several. Choose what to follow." });
    });
  }
  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void attempt(async () => list(await f.text()));
  };
  const save = () => void attempt(async () => {
    downloadBlob(new Blob([await exportOpml()], { type: "text/x-opml" }), `paperdesk-following-${stamp()}.opml`);
    setStatus({ text: "Your list is downloading." });
  });

  return (
    <section className="card panel fw-add">
      <form className="urlrow" onSubmit={submit}>
        <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Blog or newsletter address" aria-label="Address to follow" />
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Looking…" : "Follow"}</button>
      </form>
      <p className="note fw-status" role="status">{status && <span className={status.err ? "fw-problem" : undefined}>{status.text}</span>}</p>
      {choice.length > 0 && (
        <ul className="fw-choice">{choice.map((c) => <li key={c.url}><button type="button" className="btn" disabled={busy} onClick={() => void attempt(() => take(c))}>{c.title || c.url}</button></li>)}</ul>
      )}
      <details className="adv">
        <summary>A whole list (OPML)</summary>
        <div className="fw-acts">
          <button type="button" className="btn" onClick={() => file.current?.click()}><Icon name="upload" />Choose an OPML file</button>
          <button type="button" className="btn" onClick={save}><Icon name="download" />Save my list</button>
        </div>
        <p className="muted small">The list holds each feed’s address. A private or paid feed’s address can let anyone read it, so take care who gets the file.</p>
        <input ref={file} type="file" accept=".opml,.xml,text/x-opml,application/xml,text/xml" hidden onChange={chosen} aria-label="OPML file" />
      </details>
    </section>
  );
}

function Sources({ feeds, states }: { feeds: Followed[]; states: Map<string, SourceState> }) {
  const troubled = feeds.filter((f) => trouble(states.get(f.id)) || states.get(f.id)?.movedTo);
  return (
    <details className="adv fw-sources" open={troubled.length > 0}>
      <summary>What you follow ({feeds.length})</summary>
      <ul>{feeds.map((f) => <Source key={f.id} source={f} state={states.get(f.id)} />)}</ul>
    </details>
  );
}

/** What to say about a source that isn't working: only once it has failed for days, or stopped. */
function trouble(s: SourceState | undefined, now = Date.now()): string {
  if (!s) return "";
  if (s.stopped) return s.error;
  if (!s.failingSince || now - s.failingSince < SAYS_AFTER) return "";
  return `Couldn’t be checked for ${Math.floor((now - s.failingSince) / DAY)} days. ${s.error}`;
}

function Source({ source, state }: { source: Followed; state?: SourceState }) {
  const folders = useLive(() => listFolders(), [], []);
  const change = (patch: Partial<Followed>) => addFeed({ ...source, ...patch });
  const stop = async () => {
    await unfollow(source);
    toast(`No longer following ${source.title}`, false, { label: "Undo", run: () => void addFeed(source).then(() => changeState(source.id, () => undefined)) });
  };
  const text = trouble(state);
  return (
    <li className="fw-source">
      <p><b>{source.title}</b>{source.paused ? " · Paused" : ""}</p>
      {text && <p className="fw-problem">{text}</p>}
      {state?.movedTo && (
        <p className="fw-problem">It moved to {new URL(state.movedTo).host}.{" "}
          <button type="button" className="btn" onClick={() => void change({ url: state.movedTo }).then(() => changeState(source.id, (s) => ({ ...s, movedTo: "", etag: "", modified: "" })))}>Use the new address</button></p>
      )}
      <details>
        <summary aria-label={`Manage ${source.title}`}>Manage</summary>
        <label className="field">Name<input defaultValue={source.title} onBlur={(e) => { const title = e.target.value.trim(); if (title && title !== source.title) void change({ title }); }} /></label>
        <label className="field">Folder for what you save from it
          <select value={source.folderId ?? ""} onChange={(e) => void change({ folderId: e.target.value })}>
            <option value="">No folder</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="field">Tag for what you save from it<input defaultValue={source.tag ?? ""} onBlur={(e) => { const tag = e.target.value.trim(); if (tag !== (source.tag ?? "")) void change({ tag }); }} /></label>
        <div className="fw-acts">
          <button type="button" className="btn" onClick={() => void change({ paused: !source.paused })}>{source.paused ? "Check it again" : "Pause"}</button>
          <button type="button" className="btn danger" onClick={() => void stop()}>Stop following</button>
        </div>
        <p className="note">{source.url}</p>
      </details>
    </li>
  );
}

export default Following;
