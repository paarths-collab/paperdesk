// Ask AI about the article (side panel). Quick or Deeper, the selected passage as a quote, streaming,
// the engine and model shown on every answer, sources as links, "Search the web", Clip to note,
// follow-ups and Stop. Errors are said in plain English with the way forward; an answer is only ever
// what the AI really sent (nothing canned, nothing made up).
import { useTyped } from "./typed";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Doc } from "../lib/types";
import { CHECKING, canSpoil, sharedNote } from "../lib/aiContext";
import { updateDoc } from "../lib/repo";
import { askAi, AiError, copyForChatGpt, engineName, OFFLINE_MESSAGE, useAiSettings, useAiUsage, type AiErrorCode, type AiModel, type AiResult, type AiTask } from "../lib/ai";
import { useOnline } from "../lib/online";
import { wordsOfHtml } from "../lib/words";
import { Answer } from "../ui/Answer";
import { explainProblem } from "../ui/AiTask";
import { ChatInput, useChatOptions, type ChatOptions } from "../ui/ChatInput";
import { useAiHelp } from "./aiHelp";
import { useAiHold } from "../lib/aiHold";
import { short } from "./kit";
import { Icon } from "./shared";

export interface Passage { text: string; section?: string; /** Where it starts in the text. */ start?: number }
/** A question sent from elsewhere (goal card, highlight popover): asked as soon as it arrives. */
export interface AskRequest { n: number; prompt: string; task: AiTask; passage?: Passage | null }

interface Turn {
  id: number;
  question: string;
  task: AiTask;
  passage?: Passage | null;
  /** Asked with a button, in the app's own words. */
  byButton?: boolean;
  options: ChatOptions;
  web: boolean;
  engine?: "openai";
  state: "asking" | "done" | "stopped" | "error";
  text: string;
  result?: AiResult;
  error?: { code: AiErrorCode; message: string };
}

const SETTINGS_HREF = "#/settings?section=ai";

// A conversation lasts as long as its item is open: a view built again (a turned phone, a narrowed window) finds it,
// an answer on its way goes on arriving, and nothing of it is saved.
interface Talk { turns: Turn[]; running: AbortController | null; watch: Set<() => void> }
const talks = new Map<string, Talk>();
function talkOf(docId: string): Talk {
  let talk = talks.get(docId);
  if (!talk) talks.set(docId, (talk = { turns: [], running: null, watch: new Set() }));
  return talk;
}
function change(talk: Talk, next: (turns: Turn[]) => Turn[]) {
  talk.turns = next(talk.turns);
  talk.watch.forEach((f) => f());
}
/** The item was left. */
export function forgetAsk(docId: string) {
  talks.get(docId)?.running?.abort();
  talks.delete(docId);
}

interface Props {
  doc: Doc;
  articleText(): string;
  /** The place being read (a text offset): for a long book, the part around it is sent. */
  place(): number;
  passage: Passage | null;
  onClearPassage(): void;
  request: AskRequest | null;
  clip(md: string): Promise<void>;
  toast(m: string): void;
  /** A question was asked: a panel that shows little of its answer makes room. */
  onAsked?(): void;
  /** Builds the notepad Markdown for an answer. */
  clipText(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string;
}

export function AskTab({ doc, articleText, place, passage, onClearPassage, request, clip, toast, clipText, onAsked }: Props) {
  const ai = useAiSettings();
  const help = useAiHelp();
  const hold = useAiHold(doc), away = hold === "away";
  const usage = useAiUsage();
  const online = useOnline();
  const talk = talkOf(doc.id);
  const turns = useSyncExternalStore((f) => { talk.watch.add(f); return () => { talk.watch.delete(f); }; }, () => talk.turns);
  const [draft, setDraft] = useTyped(`${doc.id}:ask`, "");
  const [options, setOptions] = useChatOptions(ai);
  const [web, setWeb] = useState(false);
  const [refused, setRefused] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = turns.some((t) => t.state === "asking");
  const lastTurn = turns[turns.length - 1];

  // A new question goes to the top of the tab, once: its answer grows below it, in sight, and nothing moves while it is written.
  const shown = useRef(0);
  useLayoutEffect(() => {
    const turn = turns.length > shown.current ? listRef.current?.lastElementChild : null;
    const body = turn?.closest(".rp-body");
    if (turn && body) body.scrollTop += turn.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
    shown.current = turns.length;
  }, [turns.length]);
  // A newly picked passage is brought into view with what can be done with it: in a low window that lies below the answers.
  // (After the effect above, so that it wins when the tab has just been opened for it.)
  const entryRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (passage) entryRef.current?.scrollIntoView?.({ block: "nearest" }); }, [passage]);

  const patch = (id: number, p: Partial<Turn>) => change(talk, (ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));
  /** Is there anything of the item to send along with a question? */
  const hasText = /\S/.test(doc.text) || /\S/.test(articleText()), whole = help.share !== "passage" && hasText, material = whole || !!passage?.text.trim();

  async function ask(question: string, opts: { task?: AiTask; passage?: Passage | null; options?: ChatOptions; web?: boolean; engine?: "openai"; byButton?: boolean } = {}) {
    const q = question.trim();
    if (!q || hold) return;
    if (talk.turns.some((t) => t.state === "asking")) { toast("Wait for the current answer"); return; }
    const task = opts.task ?? "ask";
    const quote = opts.passage === undefined ? passage : opts.passage;
    const choice = opts.options ?? options;
    const w = opts.web ?? web;
    const id = (talk.turns[talk.turns.length - 1]?.id ?? 0) + 1;
    // Follow-ups carry the conversation so far (finished answers only).
    const history = talk.turns.filter((t) => t.state === "done" && t.result).flatMap((t) => [
      { role: "user" as const, text: t.passage ? `${t.question}\n\n(About this passage: “${short(t.passage.text, 400)}”)` : t.question },
      { role: "assistant" as const, text: t.result!.text },
    ]);
    const context = help.context({ at: place(), passage: quote, ...(task === "goal" && doc.goal ? { goal: doc.goal } : {}) });
    // With nothing of the item to go on (and no web, no earlier answer) an answer could only be made up, and would still count.
    const nothing = ai.enabled && !w && (task === "ask" || task === "goal") && !history.length && !context.some((c) => c.label !== "My reading goal");
    setRefused(nothing);
    onAsked?.();
    if (nothing) return;
    change(talk, (ts) => [...ts, { id, question: q, task, byButton: opts.byButton, passage: quote, options: choice, web: w, engine: opts.engine, state: "asking", text: "" }]);
    setDraft("");
    if (quote && opts.passage === undefined) onClearPassage();
    const ctl = new AbortController();
    talk.running = ctl;
    // A button's words are English, whatever the item is in; a question typed by hand says for itself.
    const prompt = opts.byButton ? `${q}\n\nAnswer in the language of the material.` : q;
    try {
      const result = await askAi({ task, prompt, context, history, ...choice, web: w, signal: ctl.signal, ...(opts.engine ? { engine: opts.engine } : {}) }, (soFar) => {
        if (!ctl.signal.aborted) patch(id, { text: soFar });
      });
      if (!ctl.signal.aborted) patch(id, { state: "done", text: result.text, result });
    } catch (e) {
      if (ctl.signal.aborted || (e instanceof Error && e.name === "AbortError")) patch(id, { state: "stopped" });
      else if (e instanceof AiError) patch(id, { state: "error", text: "", error: { code: e.code, message: e.message } });
      else patch(id, { state: "error", text: "", error: { code: "server", message: e instanceof Error ? e.message : "" } });
    } finally {
      if (talk.running === ctl) talk.running = null;
    }
  }

  // A question sent from the goal card or a highlight.
  const lastReq = useRef(0);
  useEffect(() => {
    if (!request || request.n === lastReq.current) return;
    lastReq.current = request.n;
    void ask(request.prompt, { task: request.task, passage: request.passage ?? null, byButton: true });
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (t: Turn, p: { model?: AiModel; engine?: "openai" } = {}) =>
    void ask(t.question, { task: t.task, byButton: t.byButton, passage: t.passage ?? null, options: p.model ? { model: p.model, effort: t.options.effort } : t.options, web: t.web, engine: p.engine ?? t.engine });

  const copyChatGpt = () => {
    copyForChatGpt({ title: doc.title || "Untitled", url: doc.url || undefined, text: (doc.html && wordsOfHtml(doc.html)) || articleText(), question: draft.trim() || undefined }).then(
      () => toast("Copied for ChatGPT. Paste it into ChatGPT or Codex."),
      (e) => toast(e instanceof Error && e.message ? e.message : "Copy blocked by the browser"),
    );
  };

  const keepAway = (on: boolean) => {
    if (on) talk.running?.abort();
    updateDoc(doc.id, { noAi: on || undefined }).then(() => toast(on ? "Kept away from AI. Nothing of it will be sent." : "AI can help with this item again"), () => toast("Couldn’t save that. Try again."));
  };

  const suggestions: [string, string, AiTask][] = [];
  if (passage) suggestions.push(["Explain this passage", "Explain this passage in plain words.", "ask"]);
  // A newly picked passage can be asked about at any time; the article, for the first question and when it goes along.
  if (!turns.length && whole) {
    suggestions.push(["Summarise", "Summarise this article in a few short paragraphs.", "ask"], ["Key points", "List the key points of this article.", "goal"]);
    if (doc.goal) suggestions.push(["Am I on track?", `Am I on track for my goal: ${doc.goal}`, "goal"]);
  }

  const copyButton = <button type="button" className="kit-btn" onClick={copyChatGpt} title="Copies the article (and your question) to paste into ChatGPT on your own plan"><Icon name="copy" />Copy for ChatGPT</button>;

  return (
    <div className="rp-ask">
      {hold === "checking" && <div className="rp-state" role="status">{CHECKING}</div>}
      {away && (
        <div className="rp-state" role="status">
          <b>This item is kept away from AI</b>
          Nothing of it is sent, not even your highlights or its notepad.
          <div className="rp-actions"><button type="button" className="kit-btn" onClick={() => keepAway(false)}>Let AI help with it again</button></div>
        </div>
      )}
      {!ai.enabled && !away && (
        <div className="rp-state" role="status">
          <b>AI is switched off</b>
          Paperdesk won’t send anything to an AI while it’s off. <a href={SETTINGS_HREF}>Turn it on in Settings</a>, or use Copy for ChatGPT below.
        </div>
      )}
      {ai.enabled && !hold && !online && !turns.length && <p className="rp-hint">{OFFLINE_MESSAGE}</p>}
      {ai.enabled && !hold && online && !ai.available && !ai.unknown && !turns.length && (
        <p className="rp-hint">AI isn’t set up here yet. Copy for ChatGPT always works.</p>
      )}

      {turns.length === 0 && !hold && ai.enabled && (
        <>
          <p className="rp-label">Ask about this article</p>
          <p className="rp-empty">{hasText ? sharedNote(help.share, !!passage, canSpoil(doc)) : NO_TEXT}{web ? " Web search is on." : ""} {help.share !== "all" && hasText && <a href="#/settings?section=privacy">Change this</a>}
            {" "}Something private? <button type="button" className="rp-link" onClick={() => keepAway(true)}>Keep this item away from AI</button></p>
        </>
      )}

      {/* Only this short line is announced: the streaming answer itself is not a live region. */}
      <p className="sr-only" role="status" aria-live="polite">{lastTurn ? STATE_NOTE[lastTurn.state] : ""}</p>
      <ol className="rp-turns" ref={listRef}>
        {turns.map((t) => (
          <li key={t.id} className={`rp-turn is-${t.state}`}>
            <p className="rp-q"><span className="sr-only">You asked: </span>{t.question}</p>
            {t.passage && <p className="rp-quote">“{short(help.words(t.passage).text, 240)}”</p>}
            {t.state === "asking" && !t.text && <p className="rp-wait" role="status">{t.web ? "Searching the web and thinking…" : "Thinking…"}</p>}
            {t.text && t.state !== "error" && <Answer text={t.text} />}
            {t.state === "stopped" && (
              <>
                <p className="rp-meta">Stopped{t.text ? ": this answer is unfinished" : ""}.</p>
                <div className="rp-actions">
                  <button type="button" className="kit-btn" disabled={busy} onClick={() => retry(t)}>Ask again</button>
                  {!t.byButton && !t.passage && <button type="button" className="kit-btn" onClick={() => { setDraft(t.question); inputRef.current?.focus(); }}>Edit question</button>}
                </div>
              </>
            )}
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
            {t === lastTurn && turns.some((x) => x.state === "done") && !busy && <p className="rp-meta rp-stays">This stays here until you leave this item. Clip what you want to keep.</p>}
          </li>
        ))}
      </ol>

      {!hold && !ai.enabled && <div className="rp-foot">{copyButton}</div>}
      {!hold && ai.enabled && <form className="rp-composer" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <div className="rp-entry" ref={entryRef}>
          {passage && (
            <div className="rp-passage">
              <span>About: “{short(help.words(passage).text, 140)}”</span>
              <button type="button" className="kit-btn" aria-label="Don’t use this passage" onClick={onClearPassage}><Icon name="x" /></button>
            </div>
          )}
          {refused && !material && !web && (
            <div className="rp-state" role="alert">
              {hasText ? <><b>Select some words first</b>Your settings send only words you select. <a href="#/settings?section=privacy">Change this</a></> : <b>{NO_TEXT}</b>}
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="rp-chips">
              {suggestions.map(([label, prompt, task]) => (
                <button key={label} type="button" className="rp-chip" disabled={busy} onClick={() => void ask(prompt, { task, byButton: true })}>{label}</button>
              ))}
            </div>
          )}
          <ChatInput id="rp-ask-input" input={inputRef} options={options} onOptions={setOptions}
            placeholder={turns.length ? "Ask a follow-up…" : "Ask about this article…"}
            draft={draft} onDraft={setDraft} busy={busy} stop={() => talk.running?.abort()}
            web={web} toggleWeb={() => setWeb(w => !w)} />
        </div>
        <div className="rp-foot">
          {usage && ai.available && <span className="rp-meta" title="Today's use">Today: Quick {usage.quick.used}/{usage.quick.limit} · Deeper {usage.deeper.used}/{usage.deeper.limit} · Web {usage.web.used}/{usage.web.limit}</span>}
          <span className="kit-spacer" />
          {copyButton}
        </div>
      </form>}
    </div>
  );
}

const NO_TEXT = "There’s no text here to ask about.";

const STATE_NOTE: Record<Turn["state"], string> = { asking: "Answering…", done: "Answer ready.", stopped: "Stopped.", error: "That didn’t work." };

function ErrorBox({ error, usage, onRetry }: { error: { code: AiErrorCode; message: string }; usage: ReturnType<typeof useAiUsage>; onRetry(): void }) {
  const p = explainProblem(error);
  return (
    <div className="rp-state is-error" role="alert">
      <b>{p.title}</b>
      {p.detail}
      {error.code === "limit" && usage && (
        <span className="rp-meta" style={{ display: "block" }}>Today: Quick {usage.quick.used} of {usage.quick.limit} · Deeper {usage.deeper.used} of {usage.deeper.limit} · Web {usage.web.used} of {usage.web.limit}</span>
      )}
      {(p.link || p.retry) && <div className="rp-actions">{p.link ? <a className="kit-btn" href={p.link.href}>{p.link.label}</a> : <button className="kit-btn" onClick={onRetry}>Try again</button>}</div>}
    </div>
  );
}
