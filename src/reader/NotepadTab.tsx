// The article's notepad (first tab of the side panel). One per article; it is stored only once
// something is typed or dropped in. Quote cards and saving come from the Notes editor's handle.
// That editor is a big part of its own, which comes in an idle moment once the text is open. Quotes and clips don't
// wait for it: until it is there, or when it can't come, they go into the stored note directly (lib/noteAdd.ts).
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
// (The editor saves the note with its docId and the ids of the quote cards in it.)
import type { Doc, Highlight, Note } from "../lib/types";
import { getArticleNote, getNote, newArticleNote } from "../lib/repo";
import { markdownToDoc, quotesInDoc, type PMNode } from "../lib/notesMarkdown";
import { addToNote, inTurn, rescueUnsaved } from "../lib/noteAdd";
import type { NotesEditor, NotesEditorHandle } from "../ui/NotesEditor";
import { noteTitle, type SaveStatus } from "../lib/notesAutosave";
import { useLive } from "../lib/useLive";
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

/** Runs when the browser has nothing better to do, and gives back how to call it off. */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === "function") { const id = requestIdleCallback(run, { timeout: 3000 }); return () => cancelIdleCallback(id); }
  const id = setTimeout(run, 500);
  return () => clearTimeout(id);
}

interface Props { doc: Doc; highlights: Highlight[]; /** It can be seen: the tab is chosen and the panel is open. */ shown: boolean; toast(m: string): void }

export const NotepadTab = forwardRef<NotepadApi, Props>(function NotepadTab({ doc, highlights, shown, toast }, ref) {
  const [note, setNote] = useState<Note | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [words, setWords] = useState(0);
  const [part, setPart] = useState<"" | "here" | "missing">(Editor ? "here" : "");
  /** "Try again" was pressed and the editor still didn't come. */
  const [tried, setTried] = useState(false);
  /** How many things are being stored without the editor. It opens after them, with them in it. */
  const [storing, setStoring] = useState(0);
  const [ready, setReady] = useState(false);
  const editor = useRef<NotesEditorHandle | null>(null);
  /** The cursor is in the place that waits for the editor, or is to be put there. */
  const here = useRef(false), wanted = useRef(false);
  const held = useRef("");
  held.current = note?.id ?? "";
  const key = `notepad:${doc.id}`;

  // Behind what is still being stored (by the notepad this one replaces) and what was kept aside.
  useEffect(() => {
    let live = true;
    setReady(false);
    void inTurn(key, rescueUnsaved).then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [key]);
  // The note as it is stored now: another tab or device may write in it while it lies open.
  const stored = useLive<Note | null | undefined>(async () => {
    if (!ready) return undefined;
    try { return (held.current && (await getNote(held.current))) || (await getArticleNote(doc.id)) || null; }
    catch { return null; }
  }, [doc.id, ready], undefined);
  useEffect(() => {
    if (stored === undefined) return;
    setNote((now) => {
      if (stored === null) return now && !now.updatedAt ? now : newArticleNote(doc.id);
      return now?.id === stored.id && now.updatedAt > stored.updatedAt ? now : stored;
    });
  }, [stored, doc.id]);

  useEffect(() => {
    if (part) return;
    const load = (missing: () => void) => void getEditor().then(() => setPart("here"), missing);
    if (shown) return load(() => {
      if (here.current) { here.current = false; wanted.current = true; } // the cursor goes on to "Try again"
      setPart("missing");
    });
    return whenIdle(() => load(() => { /* asked for again when the notepad is looked at */ }));
  }, [shown, part]);

  /** Puts blocks where the editor's cursor is, or without it at the end of the stored note. */
  const put = useCallback((nodes: PMNode[]): Promise<void> => {
    if (editor.current) { editor.current.insertBlocks(nodes); return editor.current.flush(); }
    setStoring((n) => n + 1);
    return addToNote(key, async () => (await getArticleNote(doc.id)) ?? newArticleNote(doc.id), nodes, (n, next, text) => ({ title: noteTitle(text, n.title), quotes: quotesInDoc(next) }))
      .then((saved) => { if (saved) setNote(saved); })
      .finally(() => setStoring((n) => n - 1));
  }, [doc.id, key]);

  const onHandle = useCallback((h: NotesEditorHandle | null) => {
    editor.current = h;
    if (!h || !here.current) return;
    here.current = false;
    h.insertBlocks([], { focus: true });
  }, []);
  /** Takes the cursor that is to go to the waiting place, or to the button that asks again. */
  const take = useCallback((el: HTMLElement | null) => {
    if (el && wanted.current) { wanted.current = false; el.focus(); }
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

  const Pad = part === "here" && !storing ? Editor : null, open = note && Pad;
  return (
    <div className="rp-notepad">
      <div className="rp-np-head">
        <span className="rp-np-status" aria-live="polite">{open ? `${STATUS[status] || (note.updatedAt ? "Saved" : "Starts when you type")}${words ? ` · ${words} ${words === 1 ? "word" : "words"}` : ""}` : ""}</span>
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
          <p>Your notepad couldn’t be opened. What’s in it is safe. Check your connection, then try again{tried ? ", or reload the page" : ""}.</p>
          <button ref={take} type="button" className="kit-btn" onClick={() => { wanted.current = true; setPart(""); void getEditor().catch(() => setTried(true)); }}>Try again</button>
          {tried ? <button type="button" className="kit-btn" onClick={() => location.reload()}>Reload</button> : null}
        </div>
      ) : null}
      <div className="ui rp-np-editor">
        {open ? (
          <Pad
            key={note.id}
            note={note}
            handle={onHandle}
            onWords={setWords}
            onStatus={setStatus}
          />
        ) : part === "missing" ? null : (
          // Holds the cursor while the editor is on its way, so that keys pressed now don't work the page's one-letter commands.
          <textarea
            ref={take}
            className="note-prose rp-np-early"
            aria-label="Notepad"
            aria-busy="true"
            placeholder="Opening your notepad…"
            readOnly
            onFocus={() => { here.current = true; }}
            onBlur={(e) => { if (document.activeElement !== e.currentTarget) here.current = false; }}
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
