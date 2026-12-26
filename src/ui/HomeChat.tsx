import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useServiceName } from "../lib/service";
import { OFFLINE_MESSAGE, type AiResult } from "../lib/ai";
import { useOnline } from "../lib/online";
import type { Doc, Note } from "../lib/types";
import { docToText, markdownToDoc, titleFromText } from "../lib/notesMarkdown";
import { Answer } from "./Answer";
import { ChatInput, useChatOptions } from "./ChatInput";
import { askAi, docLocks, getDoc, getSettings, newNote, saveNote, useAiSettings } from "./deps";
import { useLive } from "../lib/useLive";
import { articleContext, canSpoil, savedReading, CHECKING, KEPT_AWAY, PART_MAX, WHOLE_MAX } from "../lib/aiContext";
import { aiHold, useChecking } from "../lib/aiHold";
import { Icon } from "./icons";
import { aiByline, aiProblem, LEFT_OUT, sendableNote } from "./notesAi";
import { keptAway } from "./NotesAiUi";
import { toast } from "./toast";
import "./home-chat.css";
import type { Asked } from "./ask/run";

// Loaded when the library is first asked: Home has to open fast.
const LibraryReply = lazy(() => import("./ask/Result").then((m) => ({ default: m.Result })));
/** The reference that stands for everything in the library. */
const LIBRARY = "library", LIBRARY_NAME = "All you’ve read";

type Library = { docs: Doc[]; notes: Note[] };
// `about` and `sent`: the item and the note that went with it, so that an answer isn't sent on once they are kept away.
type Turn = { question: string; source?: string; text: string; result?: AiResult; error?: string; about?: string; sent?: unknown; left?: boolean; asked?: Asked; wait?: string };
type Chat = { turns: Turn[]; draft: string; source: string };
const emptyChat = (): Chat => ({ turns: [], draft: "", source: "" });

export function HomeChat(props: Library) {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  return <div className="home-chat">
    <button className="hc-launch" ref={button} aria-haspopup="dialog" aria-expanded={open}
      aria-label={open ? "Minimize AI chat" : "Open AI chat"} title={open ? "Minimize" : "Ask Paperdesk AI"}
      onClick={() => { setVisited(true); setOpen(!open); }}>
      <Icon name={open ? "x" : "sparkles"} />
    </button>
    {visited && <ChatCard {...props} open={open} close={close} />}
  </div>;
}

function ChatCard({ docs, notes, open, close }: Library & { open: boolean; close: () => void }) {
  const ai = useAiSettings();
  const to = useServiceName();
  const online = useOnline();
  const [options, setOptions] = useChatOptions(ai);
  const [web, setWeb] = useState(false);
  const [chat, setChat] = useState(emptyChat);
  const [recent, setRecent] = useState<Chat[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const { turns, draft, source } = chat;
  const item = source.startsWith("note:") ? notes.find(n => n.id === source.slice(5)) : docs.find(d => "doc:" + d.id === source);
  const sourceTitle = item && (item.title || titleFromText(item.text) || "Untitled");
  const library = source === LIBRARY, missing = !!source && !library && !item;
  const canSend = ai.enabled && online && (ai.available || !!ai.unknown);
  // An item kept away from the AI, and its notepad; with sync on, also one that may be on another device.
  const checking = useChecking();
  const locks = useLive(() => docLocks(), [], [] as Awaited<ReturnType<typeof docLocks>>);
  const secret = new Map([...locks.filter((d) => d.noAi), ...docs.filter((d) => d.noAi || (checking && d.noAi === undefined))].map((d) => [d.id, d.noAi ? "kept away from AI" : "checking with your other devices"]));
  const about = item && ("docId" in item ? item.docId : item.id), away = !!about && secret.has(about);
  const hasChoices = docs.length > 0 || notes.length > 0;
  const panel = useRef<HTMLDivElement>(null);
  const update = (patch: Partial<Chat>) => setChat(c => ({ ...c, ...patch }));

  useEffect(() => () => { request.current?.abort(); }, []);
  // Keep the composer above the on-screen keyboard on mobile browsers that pan the viewport.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    function fit() {
      if (!viewport) return;
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      panel.current?.style.setProperty("--hc-covered", covered + "px");
      panel.current?.style.setProperty("--hc-height", viewport.height + "px");
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || historyOpen) return;
    follow.current = true;
    input.current?.focus({ preventScroll: true });
  }, [open, historyOpen]);
  useLayoutEffect(() => {
    const area = log.current;
    if (area && follow.current) area.scrollTop = area.scrollHeight;
  }, [turns, open, historyOpen]);

  function switchChat(next = emptyChat()) {
    if (busy) return;
    const others = recent.filter(c => c !== next);
    setRecent(turns.length || draft.trim() ? [chat, ...others].slice(0, 10) : others);
    setChat(next);
    setWeb(false);
    setHistoryOpen(false);
    follow.current = true;
    input.current?.focus({ preventScroll: true });
  }

  async function send() {
    const question = draft.trim();
    if (!question || request.current || missing || away) return;
    // Taken before anything is waited for, so that a second press finds the first one under way.
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    let asked = false;
    function patch(change: Partial<Turn> | ((t: Turn) => Partial<Turn>)) {
      if (request.current !== controller) return;
      setChat(c => { const last = c.turns[c.turns.length - 1]; return { ...c, turns: [...c.turns.slice(0, -1), { ...last, ...(typeof change === "function" ? change(last) : change) }] }; });
    }
    try {
      if (library) {
        asked = true;
        follow.current = true;
        update({ draft: "", turns: [...turns, { question, source: LIBRARY_NAME, text: "", wait: "Looking through your library…" }] });
        const [{ runAsk, sentLine }, { remember }] = await Promise.all([import("./ask/run"), import("./ask/history")]);
        const found = await runAsk({
          q: question, send: canSend, model: options.model, signal: controller.signal,
          onLook: (done, of) => { if (done % 10 === 0) patch({ wait: `Looking through ${of} items… ${done} done` }); },
          onFound: (a) => patch(a.sent ? { wait: `Sending ${sentLine(a.finding.passages)}, not your whole library…`, asked: a } : { asked: a }),
          onText: (text) => patch({ text }),
        });
        patch({ asked: found, text: found.answer, wait: undefined });
        await remember(found).catch(() => {});
        return;
      }
      // Asked of the library as well, which may have heard of a lock since the list was read.
      const doc = docs.find((d) => d.id === about);
      if (doc && await aiHold(doc)) return;
      const note = source.startsWith("note:") ? item as Note | undefined : undefined;
      const kept = await keptAway(), why = note && about ? kept.get(about) : undefined;
      if (why) { toast(why); return; }
      if (controller.signal.aborted) return;
      asked = true;
      follow.current = true;
      const clean = note && sendableNote(note.doc, sourceTitle ?? "", kept);
      update({ draft: "", turns: [...turns, { question, source: sourceTitle, text: "", about, sent: clean?.doc, left: clean?.left }] });
      // Also not an earlier answer about something that has been kept away since it was given.
      const stays = (t: Turn) => !(t.about && kept.has(t.about)) && !(t.sent && sendableNote(t.sent, "", kept).left);
      const history = turns.filter(t => t.result && stays(t)).slice(-6).flatMap(t => [
        { role: "user" as const, text: t.question },
        { role: "assistant" as const, text: t.text.slice(0, 8000) },
      ]);
      // Only the start of a long book is in the list: the rest is read from the library.
      const full = item && "apart" in item && item.apart ? await getDoc(item.id) : item;
      const result = await askAi({
        task: note ? "ask-note" : "ask", prompt: question, history,
        context: clean ? [{ label: "Note", title: clean.title, text: docToText(clean.doc).slice(0, 60000) }]
          // The choice of what to send is read now, not taken from the screen, which may not have it yet.
          : full && "progress" in full ? articleContext((await getSettings()).ai.share, { ...savedReading(full), title: sourceTitle ?? "" }) : [],
        ...options, web, signal: controller.signal,
      }, text => patch({ text }));
      patch({ result, text: result.text });
    } catch (e) {
      const message = controller.signal.aborted ? "Stopped." : aiProblem(e).message;
      // Of the library, what was found stays, without half an answer that would pass for a whole one.
      if (asked) patch((t) => ({ error: message, wait: undefined, ...(library ? { text: "", asked: t.asked && { ...t.asked, sent: false, answer: "" } } : {}) })); else toast(message);
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  if (!open) return null;
  return <div className="hc-card" ref={panel} role="dialog" aria-label="Paperdesk AI" onKeyDown={e => {
    if (e.key === "Escape") { e.stopPropagation(); if (historyOpen) setHistoryOpen(false); else close(); }
  }}>
    <header className="hc-head">
      <img alt="" width="36" height="36" src="/icons/margin-note.svg" />
      <div><strong>Paperdesk AI</strong><small>Reading assistant</small></div>
      <button title="New chat" aria-label="New chat" disabled={busy} onClick={() => switchChat()}><Icon name="plus" /></button>
      <button title="Recent chats" aria-label="Recent chats" disabled={busy} aria-pressed={historyOpen}
        onClick={() => setHistoryOpen(!historyOpen)}><Icon name="history" /></button>
      <button title="Close" aria-label="Close AI chat" onClick={close}><Icon name="x" /></button>
    </header>
    {historyOpen ? <div className="hc-log hc-history">
      <strong>Recent chats</strong>
      <p>Chats stay here until you leave Home. Save replies as notes to keep them.</p>
      {recent.map((c, i) => <button key={i} onClick={() => switchChat(c)}><Icon name="bubble" />
        <span>{c.turns[0]?.question || c.draft}</span></button>)}
      <button onClick={() => setHistoryOpen(false)}><Icon name="back" />Back to chat</button>
    </div> : <>
      <div className="hc-log" ref={log} role="log" aria-label="Conversation" onScroll={e => {
        const area = e.currentTarget;
        follow.current = area.scrollHeight - area.scrollTop - area.clientHeight < 55;
      }}>
        {!turns.length && <div className="hc-intro">
          <span><Icon name="sparkles" /></span>
          <h2>What are you curious about?</h2>
          <p>{library ? "Ask about anything you’ve saved, highlighted or noted." : item ? "Ask a question about your selection." : hasChoices ? "Ask anything, or choose an article or note below." : "Ask a question or try one of these ideas."}</p>
          {!source && docs.length > 0 && <button onClick={() => { update({ source: LIBRARY, draft: "What have I read about " }); input.current?.focus(); }}>What have I read about…?</button>}
          {(library ? [] : item ? ["Summarize the key ideas", "Quiz me on this", "Explain it in simple terms"] :
            ["Help me plan my reading", "How can I remember more of what I read?", "Help me outline a note"]).map(q =>
            <button key={q} onClick={() => { update({ draft: q }); input.current?.focus(); }}>{q}</button>)}
        </div>}
        {turns.map((turn, i) => <div className="hc-turn" key={i}>
          <div className="hc-question"><div>{turn.source && <small>{turn.source}</small>}{turn.question}</div><span className="personal-avatar">P</span></div>
          <div className="hc-answer">
            <img src="/icons/margin-note.svg" width="25" height="25" alt="" />
            <div><b>Paperdesk AI</b> <small>{turn.result?.modelName}</small>
              {turn.asked ? <div className="xp ask"><Suspense fallback={null}><LibraryReply asked={{ ...turn.asked, answer: turn.text }} done={!turn.wait} /></Suspense></div>
                : turn.text && <Answer text={turn.text} />}
              {turn.result ? <ReplyActions turn={turn} /> : turn.error ?
                <p role="status">{turn.error} <button onClick={() => { update({ draft: turn.question }); input.current?.focus(); }}>Edit question</button></p>
                : turn.wait ? <p role="status">{turn.wait}</p> : !turn.text && !turn.asked && <p role="status">Thinking…</p>}
            </div>
          </div>
        </div>)}
      </div>
      <form className="hc-compose" onSubmit={e => { e.preventDefault(); void send(); }}>
        {(hasChoices || source) && <div className="hc-context">
          <Icon name={source.startsWith("note:") ? "note" : "book"} />
          <select aria-label="Chat reference" value={item || library ? source : ""} onChange={e => update({ source: e.target.value })}>
            <option value="">Choose an article or note</option>
            <option value={LIBRARY}>{LIBRARY_NAME}</option>
            {docs.length > 0 && <optgroup label="Articles">{docs.map(d => <option key={d.id} value={"doc:" + d.id} disabled={secret.has(d.id)}>{d.title || "Untitled article"}{secret.has(d.id) && ` (${secret.get(d.id)})`}</option>)}</optgroup>}
            {notes.length > 0 && <optgroup label="Notes">{notes.map(n => <option key={n.id} value={"note:" + n.id} disabled={secret.has(n.docId)}>{n.title || titleFromText(n.text) || "Untitled note"}{secret.has(n.docId) && ` (${secret.get(n.docId)})`}</option>)}</optgroup>}
          </select>
          {source && <button type="button" aria-label="Remove reference" onClick={() => update({ source: "" })}><Icon name="x" /></button>}
        </div>}
        {missing && <p role="alert">This item is unavailable. Choose another or remove it.</p>}
        {away && <p role="alert">{secret.get(about!) === "kept away from AI" ? KEPT_AWAY : CHECKING} Choose another or remove it.</p>}
        <ChatInput alwaysExpanded input={input} options={options} onOptions={setOptions} draft={draft} onDraft={draft => update({ draft })}
          placeholder="Message Paperdesk AI…" busy={busy} stop={() => request.current?.abort()} web={web} toggleWeb={() => setWeb(!web)} voiceEnabled={ai.enabled} />
        <small>{library ? (canSend ? `Only a few short passages that fit are sent to ${to}, not your whole library.` : "Nothing is sent: you get the passages themselves.") : !ai.enabled ? <a href="#/settings?section=ai">Turn on AI in Settings</a> :
          !online ? OFFLINE_MESSAGE :
          !ai.available && !ai.unknown ? <a href="#/settings?section=ai">Check the AI setup in Settings</a> :
          !item ? `Only this conversation is sent to ${to}.`
          : source.startsWith("doc:") && ai.share === "passage" ? <>Your settings send only words you select while reading, so this article isn’t sent. <a href="#/settings?section=privacy">Change this</a></>
          : `Your chat and ${goes(item, ai.share)} are sent to ${to}.`}</small>
      </form>
    </>}
  </div>;
}

/** What of the chosen item goes along, in words (see articleContext). */
function goes(item: Doc | Note, share: string): string {
  if (!("progress" in item)) return "this note";
  if (canSpoil(item)) return share === "part" ? "about two pages of what you’ve read" : "what you’ve read of this";
  // A long book is in the list with its start only.
  const long = item.apart || item.text.length > (share === "part" ? PART_MAX : WHOLE_MAX);
  if (!long) return "this article";
  return share === "part" ? "about two pages of this article" : "the part of this article around where you are";
}

function ReplyActions({ turn }: { turn: Turn }) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const result = turn.result!;
  async function save() {
    setSaving(true);
    try {
      const sources = result.sources.map(s => s.url).join("\n");
      const doc = markdownToDoc([result.text.trim(), sources, aiByline(result.modelName)].filter(Boolean).join("\n\n"));
      const note = await saveNote({ ...newNote(), title: titleFromText(turn.question), doc, text: docToText(doc) });
      if (!note) throw new Error();
      setSaved(true);
      toast("Saved to Notes");
    } catch { toast("Couldn’t save the note. Please try again.", true); }
    finally { setSaving(false); }
  }
  return <>
    {turn.left && <p>{LEFT_OUT}</p>}
    {result.incomplete && <p>Answer cut short. Ask to continue.</p>}
    {result.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url} ↗</a>)}
    <div className="hc-actions">
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(result.text); toast("Copied"); }
        catch { toast("Couldn’t copy the reply.", true); }
      }}><Icon name="copy" />Copy</button>
      <button disabled={saving || saved} onClick={() => void save()}><Icon name={saved ? "check" : "note"} />{saved ? "Saved" : "Save as note"}</button>
    </div>
  </>;
}
