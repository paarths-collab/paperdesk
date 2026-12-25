import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { setAutoSync, syncChoice } from "../lib/autoSync";
import { useOnline } from "../lib/online";
import { isLocalReader, openWorkspace, signIn, useWorkspaceAccess } from "../lib/workspace";
import "./sign-in.css";

export function AccessGate({ children }: { children: ReactNode }) {
  const allowed = useWorkspaceAccess(), online = useOnline();
  const [checking, setChecking] = useState(!isLocalReader());
  const [unreachable, setUnreachable] = useState(false);
  async function check() {
    setChecking(true);
    setUnreachable(false);
    try { await openWorkspace(); }
    catch { setUnreachable(true); }
    finally { setChecking(false); }
  }
  useEffect(() => { if (!isLocalReader()) void check(); }, []);
  // The connection is back: no need to press "Try again".
  useEffect(() => { if (online && unreachable) void check(); }, [online]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!allowed) document.title = "Sign in · Paperdesk"; }, [allowed]);
  if (allowed) return children;
  return <div className="ui"><main className="login pd-login">
    <section className="card login-card" aria-labelledby="welcome">
      <img src="/icons/margin-note.svg" width="46" height="46" alt="" />
      <h1 id="welcome">Paperdesk</h1>
      {checking ? <p role="status" className="muted">Checking your session…</p> :
        unreachable ? <>
          <p role="alert">Couldn’t reach Paperdesk to verify your session. Check your connection and try again.</p>
          <button className="btn primary" onClick={() => void check()}>Try again</button>
        </> : <PasswordForm />}
    </section>
  </main></div>;
}

function PasswordForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await signIn(String(data.get("password")), data.has("remember"));
      setAutoSync(data.has("sync"));
    }
    catch (e) {
      setError(e instanceof Error && e.name === "Error" ? e.message : "Couldn’t reach Paperdesk. Please try again.");
      setBusy(false);
    }
  }
  return <form onSubmit={submit} method="post">
    <p className="muted">Sign in to your private library.</p>
    <input type="hidden" name="username" value="Paperdesk" autoComplete="username" />
    <div className="field">
      <label htmlFor="password">Password</label>
      <div className="pd-password">
        <input id="password" name="password" type={visible ? "text" : "password"} required autoComplete="current-password"
          spellCheck={false} autoCapitalize="none" aria-invalid={!!error} />
        <button type="button" onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>
      </div>
    </div>
    <label className="pd-remember"><input type="checkbox" name="remember" /><span>Remember this device for 30 days<small>Then your library also opens offline.</small></span></label>
    {/* On by itself: whoever signs in expects to find their library, and to read on where the other device stopped. */}
    <label className="pd-remember"><input type="checkbox" name="sync" defaultChecked={syncChoice() !== false} />Keep this device in sync with my library</label>
    {error && <p role="alert" className="status err">{error}</p>}
    <button type="submit" className="btn primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
  </form>;
}
