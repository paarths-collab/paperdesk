// The article's notepad (first tab of the side panel). One per article; it is stored only once
// something is typed or dropped in. Quote cards and saving come from the Notes editor's handle.
// That editor is a big part of its own, which comes when the notepad is looked at. Nothing waits for it: until it is
// there, or when it can't come, words and quotes go into the stored note directly.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
// (The editor saves the note with its docId and the ids of the quote cards in it.)
import type { Doc, Highlight, Note } from "../lib/types";
import { getArticleNote, newArticleNote, saveNote } from "../lib/repo";
import { addBlocks, docToText, markdownToDoc, quotesInDoc, titleFromText, type PMNode } from "../lib/notesMarkdown";
import type { NotesEditor, NotesEditorHandle } from "../ui/NotesEditor";
import type { SaveStatus } from "../lib/notesAutosave";
import { quoteCards } from "../ui/quoteCard";
import { SaveFailed } from "../ui/SaveFailed";
import { Icon } from "./shared";
import { SayNoteButton } from "./voiceNote/SayNoteButton";
import "../ui/notes.css";

export interface NotepadApi {
  /** Drop a quote card for the highlight (To notepad). */
  quote(h: Highlight): Promise<void>;
  /** All of the article's highlights, in reading order, with their short notes. */
  quoteAll(hs: Highlight[]): Promise<void>;
  /** Insert Markdown (Clip to note). */
  clip(md: string): Promise<void>;
  /** The note id ("" until loaded). */
  id(): string;
}

const STATUS: Record<SaveStatus, string> = { idle: "", pending: "Editing…", saving: "Saving…", saved: "Saved", error: "Couldn’t save yet, trying again", failed: "Not saved" };

let Editor: typeof NotesEditor | null = null, coming: Promise<void> | null = null;
const getEditor = () => (coming ??= import("../ui/NotesEditor").then((m) => { Editor = m.NotesEditor; }).catch((e) => { coming = null; throw e; }));

const paragraphs = (words: string): PMNode[] => words.split("\n").map((line) => ({ type: "paragraph", ...(line && { content: [{ type: "text", text: line }] }) }));

interface Props { doc: Doc; highlights: Highlight[]; /** It can be seen: the tab is chosen and the panel is open. */ shown: boolean; toast(m: string): void }

export const NotepadTab = forwardRef<NotepadApi, Props>(function NotepadTab({ doc, highlights, shown, toast }, ref) {
  const [note, setNote] = useState<Note | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [words, setWords] = useState(0);
  const [part, setPart] = useState<"" | "here" | "missing">(Editor ? "here" : "");
  /** How many things are being stored without the editor. It opens after them, with them in it. */
  const [storing, setStoring] = useState(0);
  const last = useRef<Promise<void>>(Promise.resolve());
  const editor = useRef<NotesEditorHandle | null>(null);
  const stored = useRef(false);
  /** What is typed before the editor is there. It waits for the end of a word that is still being put together (as keyboards for many languages do). */
  const [typed, setTyped] = useState(""), [composing, setComposing] = useState(false);
  const early = useRef({ words: "", typing: false });
  early.current.words = typed;

  useEffect(() => {
    let live = true;
    stored.current = false;
    getArticleNote(doc.id).then(
      (n) => { if (!live) return; stored.current = !!n; setNote(n ?? newArticleNote(doc.id)); },
      () => { if (live) setNote(newArticleNote(doc.id)); },
    );
    return () => { live = false; };
  }, [doc.id]);

  useEffect(() => { if (shown && !part) void getEditor().then(() => setPart("here"), () => setPart("missing")); }, [shown, part]);

  /** Puts blocks where the editor's cursor is, or without it at the end of the stored note. */
  const put = useCallback((nodes: PMNode[]): Promise<void> => {
    if (editor.current) { editor.current.insertBlocks(nodes); stored.current = true; return editor.current.flush(); }
    setStoring((n) => n + 1);
    const done = last.current.then(async () => {
      const n = (await getArticleNote(doc.id)) ?? newArticleNote(doc.id), next = addBlocks(n.doc, nodes), text = docToText(next);
      const saved = await saveNote({ id: n.id, title: titleFromText(text), doc: next, text, docId: doc.id, quotes: quotesInDoc(next) }, { expectedDoc: n.doc });
      stored.current = true;
      if (saved) setNote(saved);
    });
    last.current = done.catch(() => { /* whoever asked is told */ });
    return done.finally(() => setStoring((n) => n - 1));
  }, [doc.id]);

  const onHandle = useCallback((h: NotesEditorHandle | null) => {
    editor.current = h;
    if (!h) return;
    const { words, typing } = early.current;
    early.current = { words: "", typing: false };
    setTyped("");
    if (words.trim() || typing) h.insertBlocks(words.trim() ? paragraphs(words) : [], { focus: typing });
  }, []);
  // The notepad is closed or left before the editor came: the words are stored without it.
  const keepEarly = useRef(() => {});
  keepEarly.current = () => {
    const { words } = early.current;
    if (!words.trim()) return;
    early.current.words = "";
    setTyped("");
    put(paragraphs(words)).catch(() => { setTyped((now) => words + now); toast("Couldn’t save what you typed into the notepad"); });
  };
  useEffect(() => { if (!shown) keepEarly.current(); }, [shown]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === "hidden") keepEarly.current(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); keepEarly.current(); };
  }, []);

  const source = { title: doc.title || "Untitled", docId: doc.id };
  const api: NotepadApi = {
    // Saving now updates the "In notes" marker at once.
    quote: (h) => put(quoteCards([h], source)),
    quoteAll: async (hs) => { const list = hs.filter((h) => !h.deleted); if (list.length) await put(quoteCards(list, source)); },
    clip: (md) => put(markdownToDoc(md).content ?? []),
    id: () => note?.id ?? "",
  };
  useImperativeHandle(ref, () => api);

  const Pad = part === "here" && !storing && !composing ? Editor : null, open = note && Pad;
  return (
    <div className="rp-notepad">
      <div className="rp-np-head">
        <span className="rp-np-status" aria-live="polite">{open ? `${STATUS[status] || (stored.current ? "Saved" : "Starts when you type")}${words ? ` · ${words} ${words === 1 ? "word" : "words"}` : ""}` : part === "missing" ? "" : "Opening your notepad…"}</span>
        <SayNoteButton />
        <button
          type="button"
          className="kit-btn"
          disabled={!highlights.length}
          title={highlights.length ? "Adds every highlight in reading order, with its note" : "No highlights yet"}
          onClick={() => { void api.quoteAll(highlights).then(() => toast(`${highlights.length} ${highlights.length === 1 ? "highlight" : "highlights"} added to your notepad`), () => toast("Couldn’t add them to your notepad")); }}
        >
          <Icon name="notepad" />Insert my highlights
        </button>
      </div>
      {status === "failed" ? <div className="ui"><SaveFailed editor={editor} className="note-failed rp-np-failed" /></div> : null}
      {part === "missing" ? (
        <div className="rp-empty" role="alert">
          <p>Your notepad couldn’t be opened. What you wrote is safe, and what you write here is added to it. Check your connection, then try again.</p>
          <button type="button" className="kit-btn" onClick={() => setPart("")}>Try again</button>
        </div>
      ) : null}
      <div className="ui rp-np-editor">
        {open ? (
          <Pad
            key={note.id}
            note={note}
            handle={onHandle}
            onWords={setWords}
            onStatus={(s) => { setStatus(s); if (s === "saved") stored.current = true; }}
          />
        ) : (
          <textarea
            className="note-prose rp-np-early"
            aria-label="Notepad"
            placeholder={note && !stored.current ? "Start writing… Your first line becomes the title." : "Go on writing…"}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onFocus={() => { early.current.typing = true; }}
            onBlur={() => { early.current.typing = false; setComposing(false); }}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
          />
        )}
      </div>
    </div>
  );
});

/** Plain text of an AI answer for the notepad, with its question, passage and sources. */
export function clipMarkdown(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string {
  const parts = [`**Ask AI:** ${input.question}`];
  if (input.quote) parts.push(`> ${input.quote.replace(/\s+/g, " ").trim()}`);
  parts.push(input.answer.trim());
  if (input.sources.length) parts.push("Sources: " + input.sources.map((s) => `[${s.title || s.url}](${s.url})`).join(", "));
  parts.push(`*${input.modelName || "AI"}, ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}*`);
  return parts.join("\n\n");
}
