// Ask AI about the article (side panel). Quick or Deeper, the selected passage as a quote, streaming,
// the engine and model shown on every answer, sources as links, "Search the web", Clip to note,
// follow-ups and Stop. Answers show which passages they rest on (ask/material.ts), and the chats are kept with the
// item (ask/talk.ts). Errors are said in plain English with the way forward; an answer is only ever
// what the AI really sent (nothing canned, nothing made up).
import { useTyped } from "./typed";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Doc } from "../lib/types";
import { articleContext, CHECKING, canSpoil, PART_MAX, sharedNote, WHOLE_MAX } from "../lib/aiContext";
import { updateDoc } from "../lib/repo";
import { askAi, AiError, copyForChatGpt, OFFLINE_MESSAGE, useAiSettings, useAiUsage, type AiContext, type AiErrorCode, type AiModel, type AiTask } from "../lib/ai";
import { chooseOnlyRead, withinShare, type Part, type Passage, type Turn } from "../lib/chats";
import { withoutMarks } from "../lib/cited";
import { keyTerms } from "../lib/gist";
import { asksForAll } from "../lib/retrieve";
import { listKept } from "../lib/study";
import { useOnline } from "../lib/online";
import { wordsOfHtml } from "../lib/words";
import { explainProblem } from "../ui/AiTask";
import { ChatInput, useChatOptions, type ChatOptions } from "../ui/ChatInput";
import { useAiHelp } from "./aiHelp";
import { useAiHold } from "../lib/aiHold";
import { short, type KitApi } from "./kit";
import { Icon } from "./shared";
import { Toggle } from "./sheet";
import { lookingAt, readSoFar, sectionHere } from "./passage";
import { useReader, type Reader } from "./reader";
import { unitsOf } from "./units";
import { Earlier } from "./ask/Earlier";
import { linesOf, materialFor } from "./ask/material";
import { Reply } from "./ask/Reply";
import { change, keepTalk, setOnlyRead, talkOf } from "./ask/talk";
import "./ask/ask.css";

export type { Passage };
/** A question sent from elsewhere (goal card, highlight popover): asked as soon as it arrives. */
export interface AskRequest { n: number; prompt: string; task: AiTask; passage?: Passage | null }

const SETTINGS_HREF = "#/settings?section=ai";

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
  /** Before jumping to a passage an answer rests on. */
  onJump?(): void;
  /** The tab is in sight (left out: it is). */
  shown?: boolean;
  /** Builds the notepad Markdown for an answer. */
  clipText(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string;
}

/** What a chip asks. */
interface Starter { label: string; prompt: string; task: AiTask; scope?: "section" }

export function AskTab({ doc, articleText, place, passage, onClearPassage, request, clip, toast, clipText, onAsked, onJump = () => {}, shown = true }: Props) {
  const r = useReader();
  const ai = useAiSettings();
  const help = useAiHelp();
  const hold = useAiHold(doc), away = hold === "away";
  const usage = useAiUsage();
  const online = useOnline();
  const talk = talkOf(doc.id);
  useSyncExternalStore((f) => { talk.watch.add(f); return () => { talk.watch.delete(f); }; }, () => `${talk.chat}:${talk.n}`);
  const turns = talk.turns;
  const [draft, setDraft] = useTyped(`${doc.id}:ask`, "");
  const [options, setOptions] = useChatOptions(ai);
  const [web, setWeb] = useState(false);
  const [refused, setRefused] = useState(false);
  const [mine, setMine] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const busy = turns.some((t) => t.state === "asking");
  const lastTurn = turns[turns.length - 1];
  /** Where the passage is that the conversation is about. A question about the whole item, or a button's, ends that. */
  const aboutAt = () => {
    for (let i = talk.turns.length - 1; i >= 0; i--) {
      const t = talk.turns[i];
      if (t.passage) return t.passage.start;
      if (t.byButton || asksForAll(t.question, doc.lang)) return undefined;
    }
    return undefined;
  };
  /**
   * That place, for a question typed about no passage of its own. None for one about the whole item. When only the
   * part being read is sent, none either once that is somewhere else.
   */
  const stillAbout = (question: string) => {
    const at = asksForAll(question, doc.lang) ? undefined : aboutAt();
    return at !== undefined && help.share === "part" && Math.abs(lookingAt(r) - at) > PART_MAX ? undefined : at;
  };
  const saved = r.settings.questions ?? [];
  // A later page can spoil an earlier one in a book or a story; the person says whether to keep to what they've read.
  const story = doc.kind === "book" || doc.genre === "Fiction", onlyRead = story && (talk.onlyRead ?? canSpoil(doc));

  // A new question goes to the top of the tab, once: its answer grows below it, in sight, and nothing moves while it is written.
  const asked = useRef("");
  useLayoutEffect(() => {
    const newest = lastTurn?.id ?? "";
    // Also the last answer of a kept chat that has just appeared.
    const turn = newest !== asked.current && (lastTurn?.state === "asking" || !asked.current) ? listRef.current?.lastElementChild : null;
    const body = turn?.closest(".rp-body");
    if (turn && body) body.scrollTop += turn.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
    asked.current = newest;
  }, [lastTurn?.id, lastTurn?.state]);
  // A newly picked passage is brought into view with what can be done with it: in a low window that lies below the answers.
  // (After the effect above, so that it wins when the tab has just been opened for it.)
  const entryRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (passage) entryRef.current?.scrollIntoView?.({ block: "nearest" }); }, [passage]);
  // An opened passage must come to rest above the part of the composer that stays put (ask.css).
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const form = formRef.current, entry = entryRef.current;
    if (!entry || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(() => rootRef.current?.style.setProperty("--composer", `${form?.offsetHeight || entry.offsetHeight}px`));
    sizes.observe(entry);
    return () => sizes.disconnect();
  }, [hold, ai.enabled]);

  const patch = (id: string, p: Partial<Turn>) => change(talk, (ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));
  /** Is there anything of the item to send along with a question? */
  const hasText = /\S/.test(doc.text) || /\S/.test(articleText()), whole = help.share !== "passage" && hasText, material = whole || !!passage?.text.trim();

  async function ask(question: string, opts: { task?: AiTask; scope?: "section"; passage?: Passage | null; options?: ChatOptions; web?: boolean; engine?: "openai"; byButton?: boolean } = {}) {
    const q = question.trim();
    if (!q || hold) return;
    if (talk.turns.some((t) => t.state === "asking")) { toast("Wait for the current answer"); return; }
    const task = opts.task ?? "ask";
    const quote = opts.passage === undefined ? passage : opts.passage;
    const choice = opts.options ?? options;
    // A question typed about no passage of its own stays in the part of the item the last one was about.
    const nearAt = quote?.start ?? (opts.byButton ? undefined : stillAbout(q));
    const w = opts.web ?? web;
    const goes = help.share !== "passage" && hasText;
    // With nothing of the item to go on (and no web, no earlier answer) an answer could only be made up, and would still count.
    const nothing = ai.enabled && !w && (task === "ask" || task === "goal") && !talk.turns.some((t) => t.state === "done" && withinShare(t, help.share)) && !quote?.text.trim() && !goes;
    setRefused(nothing);
    onAsked?.();
    if (nothing) return;
    const id = crypto.randomUUID();
    change(talk, (ts) => [...ts, { id, at: Date.now(), question: q, task, scope: opts.scope, byButton: opts.byButton, passage: quote, options: choice, web: w, engine: opts.engine, shared: goes ? help.share : "passage", state: "asking", text: "" }]);
    setDraft("");
    if (quote && opts.passage === undefined) onClearPassage();
    const ctl = new AbortController();
    talk.running = ctl;
    // A button's words are English, whatever the item is in; a question typed by hand says for itself.
    const prompt = opts.byButton ? `${q}\n\nAnswer in the language of the material.` : q;
    try {
      await talk.ready;
      const only = story && (talk.onlyRead ?? canSpoil(doc)), api = r.api && !r.api.isDestroyed() ? r.api : null;
      const upTo = only && api ? readTo(api, quote) : undefined;
      // Follow-ups carry the last few finished answers. While keeping to what was read, only those that did so too; and
      // none made from more of the item than may be sent now.
      const before = talk.turns.filter((t) => t.id !== id && t.state === "done" && withinShare(t, help.share) && (upTo === undefined || (t.upTo !== undefined && t.upTo <= upTo))).slice(-HISTORY_TURNS);
      const history = before.flatMap((t) => [
        { role: "user" as const, text: t.passage ? `${t.question}\n\n(About this passage: “${short(t.passage.text, 400)}”)` : t.question },
        // Its marks point to the passages of that question, not to those of this one.
        { role: "assistant" as const, text: withoutMarks(t.text).slice(0, HISTORY_ANSWER) },
      ]);
      const goal = task === "goal" && doc.goal ? { goal: doc.goal } : {};
      let context: AiContext[], parts: Part[] = [], partial = false;
      if (!api) context = help.context({ at: place(), passage: quote, ...goal });
      else {
        // The words picked and the goal come first, as everywhere; the passages of the item after them.
        context = articleContext(help.share, { title: doc.title, text: "", noAi: !!hold, passage: quote && help.words(quote), ...goal });
        if (goes) {
          const used = prompt.length + history.reduce((n, h) => n + h.text.length, 0) + context.reduce((n, c) => n + c.text.length, 0);
          const sent = await materialFor({
            api, lines: linesOf(api), share: help.share, title: doc.title, question: q, before: before.at(-1)?.question, lang: doc.lang, scope: opts.scope,
            at: lookingAt(r), passageAt: nearAt, upTo, sections: api.sections(), digests: await listKept(doc.id, "digest").catch(() => []), budget: ROOM - used,
          });
          context.push(...sent.context);
          ({ parts, partial } = sent);
        }
      }
      if (ctl.signal.aborted) throw new DOMException("Aborted", "AbortError");
      patch(id, { parts, partial, upTo });
      const result = await askAi({ task, prompt, context, history, ...choice, web: w, signal: ctl.signal, ...(opts.engine ? { engine: opts.engine } : {}) }, (soFar) => {
        if (!ctl.signal.aborted) patch(id, { text: soFar });
      });
      if (!ctl.signal.aborted) patch(id, { state: "done", text: result.text, by: { model: result.modelName, engine: result.engine }, sources: result.sources, incomplete: result.incomplete });
    } catch (e) {
      if (ctl.signal.aborted || (e instanceof Error && e.name === "AbortError")) patch(id, { state: "stopped" });
      else if (e instanceof AiError) patch(id, { state: "error", text: "", error: { code: e.code, message: e.message } });
      else patch(id, { state: "error", text: "", error: { code: "server", message: e instanceof Error ? e.message : "" } });
    } finally {
      if (talk.running === ctl) talk.running = null;
      keepTalk(talk).catch(() => toast("This chat couldn’t be kept on this device."));
    }
  }
  /** Where what may be sent of a story ends: what was read, and the paragraph the words asked about end in. */
  function readTo(api: KitApi, quote?: Passage | null): number {
    const end = quote?.start === undefined ? 0 : quote.start + quote.text.length;
    const block = end ? unitsOf(api).blockAt(end - 1) : null;
    return Math.max(readSoFar(r), end, block && block.start < end ? block.end : 0);
  }

  // A question sent from the goal card, a highlight or a saved question in the selection toolbar.
  const lastReq = useRef(0);
  useEffect(() => {
    if (!request || request.n === lastReq.current) return;
    lastReq.current = request.n;
    // One of their own questions is in their own words, so the answer follows its language.
    void ask(request.prompt, { task: request.task, passage: request.passage ?? null, byButton: !saved.some((q) => q.ask === request.prompt) });
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (t: Turn, p: { model?: AiModel; engine?: "openai" } = {}) =>
    void ask(t.question, { task: t.task, scope: t.scope, byButton: t.byButton, passage: t.passage ?? null, options: p.model ? { model: p.model, effort: t.options.effort } : t.options, web: t.web, engine: p.engine ?? t.engine });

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

  // Good questions to start with, made on this device from the text itself. A newly picked passage can be asked about at
  // any time; the rest is for the first question.
  const starting = !turns.length && whole;
  // (Worked out again when the place has moved on, not at every letter typed.)
  const starters = useMemo(() => (starting ? startersFor(r, doc, onlyRead) : []), [starting, onlyRead, r.api, r.progress.pct, doc.goal]); // eslint-disable-line react-hooks/exhaustive-deps
  // A starter is about the item or a section of it: words that have been picked stay in the box for the next question.
  const chip = (s: Starter, about?: null) => <button key={s.label} type="button" className="rp-chip" disabled={busy} onClick={() => void ask(s.prompt, { task: s.task, scope: s.scope, byButton: true, passage: about })}>{s.label}</button>;
  const own = saved.map((q) => <button key={q.id} type="button" className="rp-chip" disabled={busy} title={q.ask} onClick={() => void ask(q.ask)}>{q.name}</button>);

  /** What goes along, in one line. */
  const long = help.share === "all" && (r.api?.text().length ?? 0) > WHOLE_MAX;
  const goesNote = !hasText ? NO_TEXT
    : help.share !== "all" ? sharedNote(help.share, !!passage, onlyRead)
    : long ? `This is long, so only the passages that fit your question are sent${onlyRead ? ", none from past where you’ve read" : ""}.`
    : onlyRead ? sharedNote("all", !!passage, true) : "The whole text is sent.";

  const copyButton = <button type="button" className="kit-btn" onClick={copyChatGpt} title="Copies the article (and your question) to paste into ChatGPT on your own plan"><Icon name="copy" />Copy for ChatGPT</button>;

  return (
    <div className="rp-ask" ref={rootRef}>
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

      <Earlier talk={talk} />

      {turns.length === 0 && !hold && ai.enabled && (
        <>
          <p className="rp-label">Ask about this article</p>
          <p className="rp-empty">{goesNote}{web ? " Web search is on." : ""} {help.share !== "all" && hasText && <a href="#/settings?section=privacy">Change this</a>}
            {" "}Something private? <button type="button" className="rp-link" onClick={() => keepAway(true)}>Keep this item away from AI</button></p>
          {(starters.length > 0 || own.length > 0) && <div className="rp-chips rp-starters">{own}{starters.map((s) => chip(s, null))}</div>}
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
            <Reply turn={t} busy={busy} onJump={onJump} onDeeper={(model) => retry(t, { model })} clip={clip} clipText={clipText} shown={shown} />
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
            {t === lastTurn && turns.some((x) => x.state === "done") && !busy && <p className="rp-meta rp-stays">Kept with this item. Clip what you want in your notes.</p>}
          </li>
        ))}
      </ol>

      {!hold && !ai.enabled && <div className="rp-foot">{copyButton}</div>}
      {!hold && ai.enabled && <form ref={formRef} className="rp-composer" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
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
          {passage && <div className="rp-chips">{chip({ label: "Explain this passage", prompt: "Explain this passage in plain words.", task: "ask" })}{own}</div>}
          {!passage && turns.length > 0 && own.length > 0 && (
            <>
              <div className="rp-chips"><button type="button" className="rp-chip" aria-expanded={mine} onClick={() => setMine((v) => !v)}>Your questions</button>{mine && own}</div>
            </>
          )}
          {story && whole && <Toggle name="Only what I’ve read so far" on={onlyRead} onChange={(on) => { setOnlyRead(talk, on); chooseOnlyRead(doc.id, on).catch(() => toast("Couldn’t save that. Try again.")); }} />}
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
/** How much of the conversation goes with a follow-up. */
const HISTORY_TURNS = 4, HISTORY_ANSWER = 1800;
/** What a question may take on the server (worker/models.ts), less some room to spare. */
const ROOM = 58_000;

function startersFor(r: Reader, doc: Doc, onlyRead: boolean): Starter[] {
  const api = r.api;
  const section = api && api.sections().length > 1 ? sectionHere(r) : null;
  const of = section ? `the section “${section.title}”` : "this article", scope = section ? "section" as const : undefined;
  const from = section?.start ?? 0, to = section?.end ?? api?.text().length ?? 0;
  const term = api ? keyTerms(api.text().slice(from, Math.min(to, onlyRead ? readSoFar(r) : to)).slice(0, 60_000), 1, doc.lang)[0] : undefined;
  const list: Starter[] = [];
  if (term) list.push({ label: `What does “${short(term, 40)}” mean here?`, prompt: `What does “${term}” mean here?`, task: "ask", scope });
  if (section) list.push({ label: "Summarise this section", prompt: `Summarise ${of} in a few short paragraphs.`, task: "ask", scope });
  list.push(
    { label: "What should I remember?", prompt: `What should I remember from ${of}?`, task: "ask", scope },
    { label: "Do you agree with this?", prompt: `Do you agree with what ${of} says? Give a reason for and a reason against.`, task: "ask", scope },
    { label: "Summarise", prompt: "Summarise this article in a few short paragraphs.", task: "ask" },
    { label: "Key points", prompt: "List the key points of this article.", task: "goal" },
  );
  if (doc.goal) list.push({ label: "Am I on track?", prompt: `Am I on track for my goal: ${doc.goal}`, task: "goal" });
  return list;
}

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
