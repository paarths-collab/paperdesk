// Waiting for the AI, showing what went wrong in plain words, and saying who wrote an answer: the same everywhere.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AiErrorCode } from "../lib/ai";
import { isOnline } from "../lib/online";
import { serviceName } from "../lib/service";
import "./ai-task.css";

export interface Problem { code: AiErrorCode; message: string }
type State<T> = { state: "idle" } | { state: "asking"; soFar: string } | { state: "done"; data: T; by: string } | { state: "failed"; error: Problem };
export type AiTaskState<T> = State<T> & {
  /** Starts it (and stops an earlier one). `soFar` shows a written answer while it arrives. */
  run(fn: (signal: AbortSignal, soFar: (text: string) => void) => Promise<{ data: T; by: string }>): Promise<{ data: T; by: string } | undefined>;
  stop(): void;
  /** Back to the beginning. */
  reset(): void;
  /** Puts in an answer that was there already. */
  set(data: T, by: string): void;
};

/** One thing asked of the AI at a time. Leaving the screen stops it. */
export function useAiTask<T>(): AiTaskState<T> {
  const [state, setState] = useState<State<T>>({ state: "idle" });
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const run = useCallback<AiTaskState<T>["run"]>(async (fn) => {
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    setState({ state: "asking", soFar: "" });
    try {
      const out = await fn(mine.signal, (soFar) => { if (!mine.signal.aborted) setState({ state: "asking", soFar }); });
      if (mine.signal.aborted) return undefined;
      setState({ state: "done", data: out.data, by: out.by });
      return out;
    } catch (e) {
      if (!mine.signal.aborted) setState({ state: "failed", error: problemOf(e) });
      return undefined;
    }
  }, []);
  const reset = useCallback(() => { ctl.current?.abort(); setState({ state: "idle" }); }, []);
  const set = useCallback((data: T, by: string) => { ctl.current?.abort(); setState({ state: "done", data, by }); }, []);
  return { ...state, run, stop: reset, reset, set };
}

export function problemOf(e: unknown): Problem {
  const x = e as { code?: unknown; message?: unknown } | null;
  return { code: typeof x?.code === "string" ? (x.code as AiErrorCode) : "server", message: typeof x?.message === "string" ? x.message : "" };
}

// Only the codes the current server answers with (worker/aiErrors.ts). Older helper/pairing codes are treated as "server".
const TITLE: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "AI is switched off",
  away: "Kept away from AI",
  "not-set-up": "AI isn’t set up here yet",
  limit: "You’ve reached today’s limit",
  unauthorized: "Please sign in again",
  network: "Couldn’t reach Paperdesk’s server",
  "too-long": "That’s too long to send",
  server: "Something went wrong",
};
const DETAIL: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "Nothing was sent.",
  away: "You keep this item away from AI, so nothing was sent.",
  "not-set-up": "Nothing was sent. Everything else works, and so does Copy for ChatGPT.",
  limit: "The daily limits keep the bill small. They reset tomorrow.",
  unauthorized: "Sign in to Paperdesk again to use AI.",
  network: "Check your internet connection and try again.",
  "too-long": "Pick a shorter passage, or ask a narrower question.",
  server: "Try again in a moment.",
};
const SETTINGS_HREF = "#/settings?section=ai";
/** What went wrong, what it means, and what can be done about it. */
export function explainProblem(p: Problem): { title: string; detail: string; retry: boolean; link?: { href: string; label: string } } {
  if (p.code === "network" && !isOnline()) return { title: "You’re offline", detail: "AI works again when you’re connected.", retry: true };
  const code: AiErrorCode = TITLE[p.code] ? p.code : "server";
  // "network" also stands for an answer that stopped half-way and for OpenAI not answering: the server was reached then.
  const title = code !== "network" ? TITLE[code]! : /cut off|dropped while/i.test(p.message) ? "The answer was cut off" : p.message.includes(serviceName()) ? `${serviceName()} didn’t answer` : TITLE.network!;
  // A message that begins with what the title says would say it twice.
  const straight = (s: string) => s.replace(/’/g, "'"), twice = !!p.message && straight(p.message).startsWith(straight(title));
  const said = !twice ? p.message : title === TITLE[code] ? "" : p.message.slice(title.length).replace(/^[.:,\s]+/, "");
  return {
    title, detail: said || (DETAIL[code] ?? DETAIL.server), retry: code === "network" || code === "server",
    ...(code === "off" || code === "not-set-up" ? { link: { href: SETTINGS_HREF, label: "Open Settings" } } : code === "unauthorized" ? { link: { href: "#/settings?section=devices", label: "Open Settings" } } : {}),
  };
}

/** A failed request: said plainly, with the way forward. `children` can offer what still works without AI. */
export function AiProblem({ error, onRetry, children }: { error: Problem; onRetry?(): void; children?: ReactNode }) {
  const p = explainProblem(error);
  return (
    <div className="ai-problem" role="alert">
      <b>{p.title}</b>
      <span>{p.detail}</span>
      {(p.link || (p.retry && onRetry) || children) && (
        <span className="ai-acts">
          {p.link && <a href={p.link.href}>{p.link.label}</a>}
          {p.retry && onRetry && <button type="button" onClick={onRetry}>Try again</button>}
          {children}
        </span>
      )}
    </div>
  );
}
/** While it works: what it is doing, and a way to stop. */
export function AiWait({ children, onStop }: { children: ReactNode; onStop?(): void }) {
  return <p className="ai-wait" role="status"><i aria-hidden="true" /><span>{children}</span>{onStop && <button type="button" onClick={onStop}>Stop</button>}</p>;
}
/** Under every answer: an AI wrote it, which one, and that it can be wrong. */
export function AiBy({ by, children }: { by: string; children?: ReactNode }) {
  return <p className="ai-by">Written by AI{by ? ` (${by})` : ""}. It can be wrong, so check what matters against the text.{children && <> {children}</>}</p>;
}
