// Lists of a catalogue: folders and books, filters, and the next page once the end is reached (never before:
// the libraries ask for that). Also signing in, when a catalogue asks.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { said } from "../../lib/feeds/server";
import { keepSecret, loadCatalogue, originOf, SignIn } from "../../lib/opds/client";
import type { Source } from "../../lib/opds/catalogues";
import type { Catalogue, Entry } from "../../lib/opds/parse";
import { ShowMore } from "../common";

export function Rows({ entries, onBook, onFolder }: { entries: { entry: Entry; note?: string }[]; onBook: (e: Entry) => void; onFolder?: (e: Entry) => void }) {
  return (
    <ul className="bk-list">
      {entries.map(({ entry: e, note }, i) => (
        <li key={`${e.id || e.href || e.title}:${i}`}>
          <button type="button" className="bk-row" onClick={() => (e.type === "book" ? onBook(e) : onFolder?.(e))}>
            <b dir="auto" lang={e.language || undefined}>{e.title}</b>
            <span className="muted" dir="auto">{note ?? (e.authors.join(", ") || (e.type === "folder" ? e.summary.slice(0, 100) : ""))}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SignInForm({ error, member, onDone }: { error: SignIn; member?: boolean; onDone: () => void }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    keepSecret(error.url, { user: user.trim(), password: member ? "" : password });
    onDone();
  };
  return (
    <form className="card panel bk-signin" onSubmit={submit}>
      <p role="alert">{error.message}</p>
      <p>You are signing in to <b>{new URL(originOf(error.url)).host}</b>.</p>
      <label className="field">{member ? "Your membership e-mail" : "Name"}<input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" type={member ? "email" : "text"} required /></label>
      {!member && <label className="field">Password (can be empty)<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>}
      <p className="note">Kept on this device only.</p>
      <button type="submit" className="btn primary">Sign in</button>
    </form>
  );
}

export function Shelf({ url, source, onBook, onFolder, onSearch }: { url: string; source: Source; onBook: (e: Entry) => void; onFolder: (e: Entry) => void; onSearch?: (c: Catalogue) => void }) {
  const [first, setFirst] = useState<Catalogue | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState("");
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const [round, setRound] = useState(0);
  const [upTo, setUpTo] = useState(100);
  const end = useRef<HTMLDivElement>(null);
  const loading = useRef<AbortController | null>(null);

  const fail = (e: unknown) => { if (e instanceof SignIn) setSignIn(e); else setProblem(said(e)); };
  useEffect(() => {
    const c = (loading.current = new AbortController());
    setBusy(true); setProblem(""); setSignIn(null); setEntries([]); setNext(""); setFirst(null);
    loadCatalogue(url, c.signal).then((found) => {
      setFirst(found); setEntries(found.entries); setNext(found.next); onSearch?.(found);
    }, (e) => { if (!c.signal.aborted) fail(e); }).finally(() => { if (!c.signal.aborted) { setBusy(false); loading.current = null; } });
    return () => c.abort();
  }, [url, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = useCallback(async () => {
    if (!next || loading.current) return;
    const c = (loading.current = new AbortController());
    setBusy(true); setProblem("");
    try {
      const found = await loadCatalogue(next, c.signal, url);
      if (c.signal.aborted) return;
      setEntries((all) => [...all, ...found.entries]);
      // A catalogue that points back at itself would go round for ever.
      setNext(found.next === next ? "" : found.next);
    } catch (e) { if (!c.signal.aborted) fail(e); }
    finally { if (!c.signal.aborted) { setBusy(false); loading.current = null; } }
  }, [next, url]);
  const latest = useRef(more);
  latest.current = more;
  useEffect(() => {
    if (!next || problem || typeof IntersectionObserver === "undefined") return;
    // No margin: only once the end is really on the screen.
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) void latest.current(); });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [next, problem]);

  const groups = [...new Set(first?.facets.map((f) => f.group))];
  return (
    <div aria-busy={busy}>
      {groups.length > 0 && (
        <details className="adv">
          <summary>Filters</summary>
          {groups.map((g) => (
            <p key={g} className="bk-acts" role="group" aria-label={g || "Filter"}>
              <span className="muted">{g}</span>
              {first!.facets.filter((f) => f.group === g).map((f) => (
                <button key={f.href + f.title} type="button" className="chip" aria-pressed={f.active} onClick={() => onFolder({ type: "folder", href: f.href, title: f.title } as Entry)}>{f.title}{f.count ? <span className="n">{f.count}</span> : null}</button>
              ))}
            </p>
          ))}
        </details>
      )}
      <Rows entries={entries.slice(0, upTo).map((entry) => ({ entry }))} onBook={onBook} onFolder={onFolder} />
      {entries.length > upTo && <ShowMore left={entries.length - upTo} onMore={(all) => setUpTo(all ? entries.length : upTo + 100)} />}
      {signIn && <SignInForm error={signIn} member={source.member} onDone={() => setRound(round + 1)} />}
      {problem && <p className="bk-problem" role="alert">{problem} <button type="button" className="btn" onClick={() => (first ? void more() : setRound(round + 1))}>Try again</button></p>}
      {busy && <p className="muted" role="status">Asking {source.name}… Some libraries take ten seconds or more.</p>}
      {!busy && !problem && !signIn && !entries.length && <p className="muted">Nothing here.</p>}
      <div ref={end} hidden={entries.length > upTo} />
      {next && !busy && !problem && <p className="btns show-more"><button type="button" className="btn" onClick={() => void more()}>More</button></p>}
    </div>
  );
}
