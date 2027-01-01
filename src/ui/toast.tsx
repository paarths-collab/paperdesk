import { useEffect, useState } from "react";

// One small message at a time, like the prototypes' Kit.toast. A warning stays longer (8 s), is announced
// at once (role="alert") and isn't replaced by an ordinary message straight away. A message sent before
// the Toaster has mounted (at start-up) is kept and shown when it does, if it hasn't run out. A message may carry one
// button (Undo): it then stays long enough to reach it.
export type ToastAction = { label: string; run: () => void };
type Msg = { text: string; warn: boolean; id: number; action?: ToastAction };
const SHOW_MS = 2400, WARN_MS = 8000, ACTION_MS = 10_000, WARN_HOLD_MS = 4500;
let listeners: ((m: Msg | null) => void)[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let warnUntil = 0;
let seq = 0;
let pending: { msg: Msg; until: number } | null = null;

const hide = () => { pending = null; listeners.forEach((f) => f(null)); };

export function toast(text: string, warn = false, action?: ToastAction) {
  const now = Date.now();
  if (!warn && !action && now < warnUntil) return;
  const ms = action ? ACTION_MS : warn ? WARN_MS : SHOW_MS;
  if (warn || action) warnUntil = now + WARN_HOLD_MS;
  const m = { text, warn, action, id: ++seq };
  pending = listeners.length ? null : { msg: m, until: now + ms };
  listeners.forEach((f) => f(m));
  clearTimeout(timer);
  timer = setTimeout(hide, ms);
}

export function Toaster() {
  const [msg, setMsg] = useState<Msg | null>(null);
  useEffect(() => {
    listeners.push(setMsg);
    if (pending && pending.until > Date.now()) setMsg(pending.msg);
    pending = null;
    return () => { listeners = listeners.filter((f) => f !== setMsg); };
  }, []);
  const button = msg?.action && <button type="button" className="btn" onClick={() => { const { run } = msg.action!; warnUntil = 0; clearTimeout(timer); hide(); run(); }}>{msg.action.label}</button>;
  const more = msg?.action ? " has-action" : "";
  return (
    <>
      <div className={`toast${msg && !msg.warn ? ` is-on${more}` : ""}`} role="status" aria-live="polite">
        {msg && !msg.warn ? <>{msg.text}{button}</> : ""}
      </div>
      {msg?.warn && <div key={msg.id} className={`toast is-on warn${more}`} role="alert">{msg.text}{button}</div>}
    </>
  );
}
