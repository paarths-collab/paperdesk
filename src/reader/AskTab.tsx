// Ask AI about the article (side panel). Quick or Deeper, the selected passage as a quote, streaming,
// the engine and model shown on every answer, sources as links, "Search the web", Clip to note,
// follow-ups and Stop. Errors are said in plain English with the way forward; an answer is only ever
// what the AI really sent (nothing canned, nothing made up).
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Doc } from "../lib/types";
import { askAi, AiError, copyForChatGpt, engineName, useAiSettings, useAiUsage, type AiErrorCode, type AiModel, type AiResult, type AiTask } from "../lib/ai";
import { Answer } from "../ui/Answer";
import { ChatInput, useChatOptions, type ChatOptions } from "../ui/ChatInput";
import { askContext, type AskPassage } from "./askContext";
import { short } from "./kit";
import { Icon } from "./shared";

export type Passage = AskPassage;
/** A question sent from elsewhere (goal card, highlight popover): asked as soon as it arrives. */
export interface AskRequest { n: number; prompt: string; task: AiTask; passage?: Passage | null }

interface Turn {
  id: number;
  question: string;
  task: AiTask;
  passage?: Passage | null;
  /** The passage the conversation is about: this turn's own, or the one a follow-up carries on from. */
  near?: Passage | null;
  options: ChatOptions;
  web: boolean;
  engine?: "openai";
  state: "asking" | "done" | "stopped" | "error";
  text: string;
  result?: AiResult;
  error?: { code: AiErrorCode; message: string };
}

const SETTINGS_HREF = "#/settings";
const EXPLAIN = "Explain this passage";

interface Props {
  doc: Doc;
  articleText(): string;
  passage: Passage | null;
  onClearPassage(): void;
  request: AskRequest | null;
  clip(md: string): Promise<void>;
  toast(m: string): void;
  /** Builds the notepad Markdown for an answer. */
  clipText(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string;
}

export function AskTab({ doc, articleText, passage, onClearPassage, request, clip, toast, clipText }: Props) {
  const ai = useAiSettings();
  const usage = useAiUsage();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [options, setOptions] = useChatOptions(ai);
  const [web, setWeb] = useState(false);
  const running = useRef<AbortController | null>(null);
  const ids = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const busy = turns.some((t) => t.state === "asking");
  const lastTurn = turns[turns.length - 1];

  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [turns.length]);

  const patch = (id: number, p: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  async function ask(question: string, opts: { task?: AiTask; passage?: Passage | null; near?: Passage | null; options?: ChatOptions; web?: boolean; engine?: "openai" } = {}) {
    const q = question.trim();
    if (!q) return;
    if (busy) { toast("Wait for the current answer"); return; }
    const task = opts.task ?? "ask";
    const quote = opts.passage === undefined ? passage : opts.passage;
    // A typed follow-up stays in the part of the article the last question was about.
    const near = quote ?? (opts.passage === undefined ? lastTurn?.near : opts.near) ?? null;
    const choice = opts.options ?? options;
    const w = opts.web ?? web;
    const id = ++ids.current;
    // Follow-ups carry the conversation so far (finished answers only).
    const history = turnsRef.current.filter((t) => t.state === "done" && t.result).flatMap((t) => [
      { role: "user" as const, text: t.passage ? `${t.question}\n\n(About this passage: “${short(t.passage.text, 400)}”)` : t.question },
      { role: "assistant" as const, text: t.result!.text },
    ]);
    setTurns((ts) => [...ts, { id, question: q, task, passage: quote, near, options: choice, web: w, engine: opts.engine, state: "asking", text: "" }]);
    setDraft("");
    if (quote && opts.passage === undefined) onClearPassage();
    const ctl = new AbortController();
    running.current = ctl;
    const context = askContext({ title: doc.title || "Untitled", article: articleText(), passage: quote, goal: task === "goal" ? doc.goal : undefined, near });
    try {
      const result = await askAi({ task, prompt: q, context, history, ...choice, web: w, signal: ctl.signal, ...(opts.engine ? { engine: opts.engine } : {}) }, (soFar) => {
        if (!ctl.signal.aborted) patch(id, { text: soFar });
      });
      if (!ctl.signal.aborted) patch(id, { state: "done", text: result.text, result });
    } catch (e) {
      if (ctl.signal.aborted || (e instanceof Error && e.name === "AbortError")) patch(id, { state: "stopped" });
      else if (e instanceof AiError) patch(id, { state: "error", text: "", error: { code: e.code, message: e.message } });
      else patch(id, { state: "error", text: "", error: { code: "server", message: e instanceof Error ? e.message : "" } });
    } finally {
      if (running.current === ctl) running.current = null;
    }
  }

  // A question sent from the goal card or a highlight.
  const lastReq = useRef(0);
  useEffect(() => {
    if (!request || request.n === lastReq.current) return;
    lastReq.current = request.n;
    void ask(request.prompt, { task: request.task, passage: request.passage ?? null });
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (t: Turn, p: { model?: AiModel; engine?: "openai" } = {}) =>
    void ask(t.question, { task: t.task, passage: t.passage ?? null, near: t.near, options: p.model ? { model: p.model, effort: t.options.effort } : t.options, web: t.web, engine: p.engine ?? t.engine });

  const copyChatGpt = () => {
    copyForChatGpt({ title: doc.title || "Untitled", url: doc.url || undefined, text: articleText(), question: draft.trim() || undefined }).then(
      () => toast("Copied for ChatGPT. Paste it into ChatGPT or Codex."),
      (e) => toast(e instanceof Error && e.message ? e.message : "Copy blocked by the browser"),
    );
  };

  // Only "Explain this passage" uses the picked passage; the others are about the whole article and leave it in the box.
  const suggestions: [string, string, AiTask][] = [];
  if (passage) suggestions.push([EXPLAIN, "Explain this passage in plain words.", "ask"]);
  suggestions.push(["Summarise", "Summarise this article in a few short paragraphs.", "ask"], ["Key points", "List the key points of this article.", "goal"]);
  if (doc.goal) suggestions.push(["Am I on track?", `Am I on track for my goal: ${doc.goal}`, "goal"]);

  return (
    <div className="rp-ask">
      {!ai.enabled && (
        <div className="rp-state" role="status">
          <b>AI is switched off</b>
          Paperdesk won’t send anything to an AI while it’s off. <a href={SETTINGS_HREF}>Turn it on in Settings</a>, or use Copy for ChatGPT below.
        </div>
      )}
      {ai.enabled && !ai.available && ai.engine === "openai" && !turns.length && (
        <p className="rp-hint">If AI isn’t set up on Paperdesk’s server yet, asking will say so. Copy for ChatGPT always works.</p>
      )}

      {turns.length === 0 && (
        <>
          <p className="rp-label">Ask about this article</p>
          <p className="rp-empty">Answers use this article{passage ? " and the passage you picked" : ""}{web ? " and web search" : ""}. Sources are linked when available.</p>
        </>
      )}

      {/* Only this short line is announced: the streaming answer itself is not a live region. */}
      <p className="sr-only" role="status" aria-live="polite">{lastTurn ? STATE_NOTE[lastTurn.state] : ""}</p>
      <ol className="rp-turns">
        {turns.map((t) => (
          <li key={t.id} className={`rp-turn is-${t.state}`}>
            <p className="rp-q"><span className="sr-only">You asked: </span>{t.question}</p>
            {t.passage && <p className="rp-quote">“{short(t.passage.text, 240)}”</p>}
            {t.state === "asking" && !t.text && <p className="rp-wait" role="status">{t.web ? "Searching the web and thinking…" : "Thinking…"}</p>}
            {t.text && t.state !== "error" && <Answer text={t.text} />}
            {t.state === "stopped" && <p className="rp-meta">Stopped{t.text ? ": this answer is unfinished" : ""}.</p>}
            {t.state === "error" && t.error && <ErrorBox error={t.error} usage={usage} onRetry={() => retry(t)} />}
            {t.state === "done" && t.result && (
              <>
                {t.result.incomplete && <p className="rp-meta">The answer hit its length limit and was cut short.</p>}
                {t.result.sources.length > 0 && (
                  <div className="rp-sources">
                    <p className="rp-label">Sources</p>
                    <ul>{t.result.sources.filter((s) => /^https?:\/\//i.test(s.url)).map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}<Icon name="external" /></a></li>)}</ul>
                  </div>
                )}
                <p className="rp-meta rp-engine">{t.result.modelName} · {engineName(t.result.engine)}{t.web ? " · web search" : ""}</p>
                <div className="rp-actions">
                  <button className="kit-btn" onClick={() => {
                    const md = clipText({ question: t.question, quote: t.passage?.text, answer: t.result!.text, sources: t.result!.sources, modelName: t.result!.modelName });
                    clip(md).then(() => toast("Clipped to your notepad"), () => toast("Couldn’t clip to the notepad"));
                  }}><Icon name="clip" />Clip to note</button>
                  <button className="kit-btn" onClick={() => {
                    const p = navigator.clipboard?.writeText(t.result!.text);
                    if (p) p.then(() => toast("Answer copied"), () => toast("Copy blocked by the browser")); else toast("Copy blocked by the browser");
                  }}><Icon name="copy" />Copy</button>
                  {t.options.model === "quick" && !t.web && <button className="kit-btn" disabled={busy} onClick={() => retry(t, { model: "deeper" })}><Icon name="sparkles" />Ask Deeper</button>}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
      <div ref={endRef} />

      <form className="rp-composer" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        {passage && (
          <div className="rp-passage">
            <span>About: “{short(passage.text, 140)}”</span>
            <button type="button" className="kit-btn" aria-label="Don’t use this passage" onClick={onClearPassage}><Icon name="x" /></button>
          </div>
        )}
        {turns.length === 0 && ai.enabled && (
          <div className="rp-chips">
            {suggestions.map(([label, prompt, task]) => (
              <button key={label} type="button" className="rp-chip" disabled={busy} onClick={() => void ask(prompt, label === EXPLAIN ? { task } : { task, passage: null })}>{label}</button>
            ))}
          </div>
        )}
        <ChatInput id="rp-ask-input" input={inputRef} options={options} onOptions={setOptions}
          placeholder={turns.length ? "Ask a follow-up…" : "Ask about this article…"}
          draft={draft} onDraft={setDraft} busy={busy} stop={() => running.current?.abort()}
          web={web} toggleWeb={() => setWeb(w => !w)} voiceEnabled={ai.enabled} />
        <div className="rp-foot">
          {usage && <span className="rp-meta" title="Today's use">Today: Quick {usage.quick.used}/{usage.quick.limit} · Deeper {usage.deeper.used}/{usage.deeper.limit} · Web {usage.web.used}/{usage.web.limit}</span>}
          <span className="kit-spacer" />
          <button type="button" className="kit-btn" onClick={copyChatGpt} title="Copies the article (and your question) to paste into ChatGPT on your own plan"><Icon name="copy" />Copy for ChatGPT</button>
        </div>
      </form>
    </div>
  );
}

// Only the codes the current server answers with (worker/aiErrors.ts). Older helper/pairing codes in the AiErrorCode type
// are treated as "server".
const STATE_NOTE: Record<Turn["state"], string> = { asking: "Answering…", done: "Answer ready.", stopped: "Stopped.", error: "That didn’t work." };
const ERRORS: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "AI is switched off",
  "not-set-up": "AI isn’t set up yet",
  limit: "You’ve reached today’s limit",
  unauthorized: "API access needed",
  network: "Couldn’t reach Paperdesk’s server",
  "too-long": "That’s too long to send",
  server: "Something went wrong",
};
const DETAIL: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "Nothing was sent.",
  "not-set-up": "Paperdesk’s server has no OpenAI key yet, so nothing was sent. Copy for ChatGPT still works.",
  limit: "The daily limits keep the bill small. They reset tomorrow.",
  unauthorized: "Sign in to Paperdesk again to use AI.",
  network: "Check your internet connection and try again.",
  "too-long": "Pick a shorter passage, or ask a narrower question.",
  server: "Try again in a moment.",
};

function ErrorBox({ error, usage, onRetry }: { error: { code: AiErrorCode; message: string }; usage: ReturnType<typeof useAiUsage>; onRetry(): void }) {
  const code: AiErrorCode = ERRORS[error.code] ? error.code : "server";
  let action: ReactNode = null;
  if (code === "off" || code === "not-set-up") action = <a className="kit-btn" href={SETTINGS_HREF}>Open Settings</a>;
  else if (code === "unauthorized") action = <a className="kit-btn" href="#/settings?section=devices">API access settings</a>;
  else if (code === "network" || code === "server") action = <button className="kit-btn" onClick={onRetry}>Try again</button>;
  const detail = error.message && error.message !== ERRORS[code] ? error.message : DETAIL[code] ?? DETAIL.server;
  return (
    <div className="rp-state is-error" role="alert">
      <b>{ERRORS[code] ?? ERRORS.server}</b>
      {detail}
      {code === "limit" && usage && (
        <span className="rp-meta" style={{ display: "block" }}>Today: Quick {usage.quick.used} of {usage.quick.limit} · Deeper {usage.deeper.used} of {usage.deeper.limit} · Web {usage.web.used} of {usage.web.limit}</span>
      )}
      {action && <div className="rp-actions">{action}</div>}
    </div>
  );
}
