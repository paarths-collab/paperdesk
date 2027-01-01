// The Notes tab: a list of notes ("Notes" and "From articles") and the note that is open, plus the
// Highlights and My Words views. On a phone the note takes the whole screen; from 900px the list sits beside it, and
// from 1100px "Ask this note" can sit beside the note. The layout is in notes.css; the editor is in NotesEditor.tsx.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Doc, Note } from "../lib/types";
import type { SaveStatus } from "../lib/notesAutosave";
import { docToMarkdown, docToText, markdownToDoc, fileNameFor, previewFromText, titleFromText } from "../lib/notesMarkdown";
import { getDoc, getNote, listNotes, newNote, pinNote, removeNote, restoreNote, saveNote, setNoteTags, useLive } from "./notesDeps";
import { hrefFor, navigate, type Route } from "./router";
import { rescueUnsaved } from "../lib/noteAdd";
import { LinkedHere } from "./map/LinkedHere";
import { NotesEditor, whenSaved, type NotesEditorHandle } from "./NotesEditor";
import { aboutNote, AskPanel, useAiOn } from "./NotesAiUi";
import { HighlightsView } from "./NotesHighlights";
import { WordsView } from "./WordsView";
import { downloadBlob } from "./download";
import { toast } from "./toast";
import { Icon } from "./icons";
import { SaveFailed } from "./SaveFailed";
import { backToOpener, focusMenu, menuKeyDown } from "./focusTrap";
import "./notes.css";

const STATUS: Record<SaveStatus, string> = { idle: "", pending: "Saving…", saving: "Saving…", saved: "Saved", error: "Not saved yet. Trying again…", failed: "Not saved" };

/** "14:05" today, "Yesterday", "12 Nov" this year, "12 Nov 2024" before that. */
export function whenEdited(ts: number, now = Date.now()): string {
  if (!ts) return "";
  const d = new Date(ts);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(n) - day(d)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, d.getFullYear() === n.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

/** Every word must appear in the title, text, tags or (for an article's notepad) the article's title. A tag filter is exact. */
export function filterNotes(notes: Note[], query: string, opts: { tag?: string; articleTitle?: (docId: string) => string } = {}): Note[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const tag = (opts.tag || "").toLowerCase();
  if (!words.length && !tag) return notes;
  return notes.filter((n) => {
    if (tag && !(n.tags || []).some((t) => t.toLowerCase() === tag)) return false;
    const hay = `${n.title}\n${n.text}\n${(n.tags || []).join(" ")}\n${n.docId && opts.articleTitle ? opts.articleTitle(n.docId) : ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Every tag in use, most used first, then by name. */
export function allTags(notes: Note[]): { tag: string; n: number }[] {
  const count = new Map<string, number>();
  for (const n of notes) for (const t of n.tags || []) count.set(t, (count.get(t) || 0) + 1);
  return [...count].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
}

/** "a, b ,c" → ["a","b","c"] (trimmed, no repeats, at most 40 characters each). */
export function parseTags(input: string): string[] {
  return [...new Set(input.split(",").map((t) => t.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean))];
}

export default function Notes({ route }: { route: Route }) {
  const importFile = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  async function importMarkdown(file: File) {
    setImporting(true);
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("That Markdown document is too large (over 8 MB).");
      const doc = markdownToDoc(await file.text()); const text = docToText(doc);
      const id = crypto.randomUUID();
      const saved = await saveNote({ id, title: titleFromText(text) || file.name.replace(/\.(md|markdown|txt)$/i, ""), doc, text }, { empty: false });
      if (saved) { navigate(hrefFor.notes(saved.id)); toast("Document imported"); }
    } catch (e) { toast(e instanceof Error ? e.message : "That document couldn't be imported.", true); }
    finally { setImporting(false); }
  }
  const id = route.id || "";
  const asked = id ? "" : route.params.get("view");
  const view: View = asked === "highlights" || asked === "words" ? asked : "notes";
  const autoDraft = !!id && route.params.get("draft") === "1";
  const stored = useLive(() => listNotes(), [], undefined as Note[] | undefined);
  const loading = stored === undefined;
  const notes = useMemo(() => sortNotes(stored || []), [stored]);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  // Article titles for the notepads under "From articles".
  const docIds = useMemo(() => [...new Set(notes.map((n) => n.docId).filter(Boolean))].sort(), [notes]);
  const articles = useLive(
    async () => new Map((await Promise.all(docIds.map(async (d) => [d, await getDoc(d).catch(() => undefined)] as const))).map(([d, doc]) => [d, doc as Doc | undefined])),
    [docIds.join("|")],
    new Map<string, Doc | undefined>(),
  );
  const articleTitle = (docId: string) => articles.get(docId)?.title || "";
  const tags = useMemo(() => allTags(notes), [notes]);
  useEffect(() => { if (tag && !tags.some((t) => t.tag === tag)) setTag(""); }, [tag, tags]);
  const shown = useMemo(() => filterNotes(notes, query, { tag, articleTitle }), [notes, query, tag, articles]); // eslint-disable-line react-hooks/exhaustive-deps
  const standalone = shown.filter((n) => !n.docId);
  const fromArticles = shown.filter((n) => n.docId);

  // A note made with "New note" isn't stored until something is typed in it.
  const [draft, setDraft] = useState<Note | null>(null);
  // The open note as it was when it was opened; the editor owns it from then on. `key` stays with that editor,
  // also when it goes on in a recovered note.
  const [open, setOpen] = useState<{ id: string; note: Note | null; fresh: boolean; key: number } | null>(null);
  const opened = useRef(0);
  const [deleted, setDeleted] = useState<{ id: string; title: string } | null>(null);
  // Words kept aside when a page closed too soon, or the storage was full, become notes again.
  useEffect(() => { void rescueUnsaved(); }, []);

  useEffect(() => {
    if (!id) { setOpen(null); return; }
    let live = true;
    const show = (note: Note | null, fresh: boolean) => { if (live) setOpen((now) => ({ id, note, fresh, key: now?.id === id ? now.key : ++opened.current })); };
    // What is stored always wins; the unsaved draft is only for a note that isn't stored yet.
    const mine = draft?.id === id ? draft : null;
    // Wait for the save of a note that was just closed, so this reads what that save stored.
    whenSaved(id).then(rescueUnsaved).then(() => getNote(id)).then(
      (n) => { if (n) show(n.deleted ? null : n, false); else show(mine, !!mine); },
      () => show(mine, !!mine),
    );
    return () => { live = false; };
  }, [id, draft]);

  useEffect(() => {
    if (!deleted) return;
    const t = setTimeout(() => setDeleted(null), 8000);
    return () => clearTimeout(t);
  }, [deleted]);

  function create() {
    const n = newNote();
    setDraft(n);
    setQuery("");
    setTag("");
    // The editor takes the cursor a moment later; until then Enter must not press this button again.
    (document.activeElement as HTMLElement | null)?.blur?.();
    navigate(hrefFor.notes(n.id));
  }

  const createRequested = !id && route.params.get("new") === "1";
  const createdFromLink = useRef(false);
  useEffect(() => {
    if (!createRequested) { createdFromLink.current = false; return; }
    if (createdFromLink.current) return;
    createdFromLink.current = true;
    const n = newNote();
    setDraft(n);
    navigate(hrefFor.notes(n.id), { replace: true });
  }, [createRequested]);

  async function undoDelete() {
    if (!deleted) return;
    const { id: back } = deleted;
    setDeleted(null);
    try {
      await restoreNote(back);
      navigate(hrefFor.notes(back));
    } catch {
      toast("That note couldn’t be brought back.", true);
    }
  }

  const current = open && open.id === id ? open : null;
  const listed = id ? notes.find((n) => n.id === id) : undefined;
  /** The editor's words went into a recovered note: the same editor, and cursor, go on in it. */
  const goOn = (to: Note) => {
    setOpen((now) => now && { ...now, id: to.id, note: to, fresh: false });
    navigate(hrefFor.notes(to.id), { replace: true });
  };

  const row = (n: Note) => (
    <li key={n.id}>
      <a className="note-row" href={hrefFor.notes(n.id)} aria-current={n.id === id ? "true" : undefined}>
        <span className="note-row-title">
          {n.pinned ? <Icon name="pin" className="note-pin" /> : null}
          <span>{n.title || "Untitled"}</span>
        </span>
        <span className="note-row-text">{previewFromText(n.text) || "No more text"}</span>
        <span className="note-row-when">
          {n.pinned ? "Pinned · " : ""}{whenEdited(n.updatedAt)}
          {(n.tags || []).length ? <span className="note-row-tags">{n.tags.map((t) => <span key={t} className="note-tag">{t}</span>)}</span> : null}
        </span>
      </a>
      {n.docId ? (
        <a className="note-row-article" href={hrefFor.read(n.docId)} title="Open the article">
          <Icon name="book" /><span>{articleTitle(n.docId) || (articles.has(n.docId) ? "Article removed" : "Article")}</span>
        </a>
      ) : null}
    </li>
  );

  if (view !== "notes") {
    return (
      <main className="notes is-highlights">
        <section className="notes-list hl-page" aria-label={view === "words" ? "Your words" : "Your highlights"}>
          <div className="notes-top">
            <h1>Notes</h1>
          </div>
          <ViewTabs view={view} />
          {view === "words" ? <WordsView /> : <HighlightsView params={route.params} />}
        </section>
      </main>
    );
  }

  return (
    <main className={`notes${id ? " is-open" : ""}`}>
      <section className="notes-list" aria-label="Your notes">
        <div className="notes-top">
          <h1>Notes</h1>
          <button className="btn primary" type="button" onClick={create}><Icon name="plus" />New note</button>
          <button className="btn notes-import" type="button" disabled={importing} aria-label={importing ? "Importing…" : "Import a Markdown file"} title="Import a Markdown file" onClick={() => importFile.current?.click()}><Icon name="upload" /></button>
          <input ref={importFile} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" aria-label="Markdown document" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void importMarkdown(file); }} />
        </div>
        <ViewTabs view="notes" />
        {notes.length > 0 ? (
          <label className="search">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes, tags and articles" aria-label="Search your notes" />
          </label>
        ) : null}
        {tags.length ? (
          <div className="note-tag-filter" role="group" aria-label="Filter by tag">
            {tags.map((t) => (
              <button key={t.tag} type="button" className="chip" aria-pressed={tag === t.tag} onClick={() => setTag(tag === t.tag ? "" : t.tag)}>
                <Icon name="tag" />{t.tag}<span className="n">{t.n}</span>
              </button>
            ))}
          </div>
        ) : null}
        {loading ? null : notes.length === 0 ? (
          <div className="empty">
            <b>No notes yet</b>
            Write down a thought, a plan or a table of things to compare. Notes are saved as you type.
            <p><button className="btn primary" type="button" onClick={create}><Icon name="plus" />Write your first note</button></p>
          </div>
        ) : shown.length === 0 ? (
          <div className="empty">
            <b>{query.trim() ? <>Nothing matches “{query.trim()}”</> : "No notes with that tag"}</b>
            <p><button className="btn" type="button" onClick={() => { setQuery(""); setTag(""); }}>Clear the search</button></p>
          </div>
        ) : !fromArticles.length ? (
          <ul className="note-rows">{standalone.map(row)}</ul>
        ) : (
          <>
            {standalone.length ? (
              <>
                <h2 className="note-section">Notes</h2>
                <ul className="note-rows">{standalone.map(row)}</ul>
              </>
            ) : null}
            <h2 className="note-section">From articles</h2>
            <ul className="note-rows">{fromArticles.map(row)}</ul>
          </>
        )}
      </section>

      <section className="note-pane" aria-label="Note">
        {!id ? (
          <div className="empty big note-none">
            <b>{notes.length ? "Pick a note" : "Your notes live here"}</b>
            {notes.length ? "Choose one from the list, or start a new one." : "Headings, lists, check lists and tables, saved as you type."}
            <p><button className="btn" type="button" onClick={create}><Icon name="plus" />New note</button></p>
          </div>
        ) : !current ? (
          <div className="note-scroll" aria-busy="true" />
        ) : !current.note ? (
          <div className="empty big">
            <b>That note isn’t here any more</b>
            It may have been deleted. Check Trash in Recovery.
            <p><a className="btn primary" href={hrefFor.notes()}>Back to your notes</a></p>
          </div>
        ) : (
          <OpenNote
            key={current.key}
            note={listed && listed.updatedAt > current.note.updatedAt ? listed : current.note}
            fresh={current.fresh}
            onMoved={goOn}
            pinned={listed ? listed.pinned : current.note.pinned}
            tags={listed ? listed.tags : current.note.tags || []}
            allTags={tags.map((t) => t.tag)}
            article={current.note.docId ? { id: current.note.docId, title: articleTitle(current.note.docId), known: articles.has(current.note.docId) } : null}
            autoDraft={autoDraft}
            onDeleted={setDeleted}
          />
        )}
      </section>

      {deleted ? (
        <div className="note-undo" role="status">
          <span>Deleted “{deleted.title || "Untitled"}”</span>
          <button className="btn sm" type="button" onClick={undoDelete}>Undo</button>
          <button className="btn ghost sm" type="button" aria-label="Dismiss" onClick={() => setDeleted(null)}><Icon name="x" /></button>
        </div>
      ) : null}
    </main>
  );
}

type View = "notes" | "highlights" | "words";

function ViewTabs({ view }: { view: View }) {
  return (
    <nav className="note-views" aria-label="Notes, highlights or words">
      <a href={hrefFor.notes()} aria-current={view === "notes" ? "page" : undefined}>Notes</a>
      <a href={`${hrefFor.notes()}?view=highlights`} aria-current={view === "highlights" ? "page" : undefined}>Highlights</a>
      <a href={`${hrefFor.notes()}?view=words`} aria-current={view === "words" ? "page" : undefined}>My Words</a>
    </nav>
  );
}

/** The open note's tags: chips with a remove button, and a field to add more (comma-separated). */
function TagsRow(props: { tags: string[]; allTags: string[]; onChange: (tags: string[]) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (adding) input.current?.focus(); }, [adding]);
  const suggestions = props.allTags.filter((t) => !props.tags.includes(t));

  async function add() {
    const more = parseTags(value);
    setValue("");
    setAdding(false);
    if (!more.length) return;
    await props.onChange([...props.tags, ...more.filter((t) => !props.tags.includes(t))]);
  }

  return (
    <div className="note-tags" aria-label="Tags">
      {props.tags.map((t) => (
        <span key={t} className="note-tag">
          {t}
          <button type="button" aria-label={`Remove the tag ${t}`} onClick={() => void props.onChange(props.tags.filter((x) => x !== t))}><Icon name="x" /></button>
        </span>
      ))}
      {adding ? (
        <form className="note-tag-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input ref={input} type="text" list="note-tag-list" value={value} placeholder="Tag, another tag" aria-label="New tags, separated by commas"
            enterKeyHint="done" autoCapitalize="off" onChange={(e) => setValue(e.target.value)}
            onBlur={() => { if (value.trim()) void add(); else setAdding(false); }}
            onKeyDown={(e) => { if (e.key === "Escape") { setValue(""); setAdding(false); } }} />
          <datalist id="note-tag-list">{suggestions.map((t) => <option key={t} value={t} />)}</datalist>
        </form>
      ) : (
        <button type="button" className="note-tag-new" onClick={() => setAdding(true)}><Icon name="tag" />{props.tags.length ? "Add" : "Add tags"}</button>
      )}
    </div>
  );
}

/** Keeps the phone's full-screen note inside the part of the screen the keyboard leaves free. */
function useVisibleArea(el: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    const pane = el.current?.closest<HTMLElement>(".note-pane");
    if (!vv || !pane) return;
    const fit = () => {
      pane.style.setProperty("--vv-h", `${Math.round(vv.height)}px`);
      pane.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      pane.style.removeProperty("--vv-h");
      pane.style.removeProperty("--vv-top");
    };
  }, [el]);
}

function OpenNote(props: {
  note: Note;
  fresh: boolean;
  pinned: boolean;
  tags: string[];
  allTags: string[];
  article: { id: string; title: string; known: boolean } | null;
  autoDraft?: boolean;
  onMoved: (to: Note) => void;
  onDeleted: (d: { id: string; title: string } | null) => void;
}) {
  const { note } = props;
  const editor = useRef<NotesEditorHandle>(null);
  const head = useRef<HTMLElement>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [words, setWords] = useState(0);
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const aiOn = useAiOn();
  useVisibleArea(head);
  useEffect(() => { if (!aiOn) setAsking(false); }, [aiOn]);
  // The first-draft request is used once; drop it from the address so a reload doesn't ask again.
  const [autoAi] = useState(props.autoDraft ? ("draft" as const) : undefined);
  useEffect(() => { if (props.autoDraft) navigate(hrefFor.notes(note.id), { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function changeTags(tags: string[]): Promise<boolean> {
    try {
      await editor.current?.flush();
      const done = await setNoteTags(note.id, tags);
      if (!done) { toast("Write something first, then add tags."); return false; }
      return true;
    } catch {
      toast("The tags couldn’t be saved. Try again.", true);
      return false;
    }
  }

  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".note-more")) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { backToOpener(document.activeElement?.closest(".note-more")); setMenu(false); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const now = () => editor.current?.current() || { doc: note.doc, text: note.text, title: note.title, empty: !note.text.trim() };

  async function pin() {
    try {
      await editor.current?.flush();
      const done = await pinNote(note.id, !props.pinned);
      if (!done) toast("Write something first, then pin it.");
    } catch {
      toast("That didn’t work. Try again.", true);
    }
  }

  async function copy() {
    setMenu(false);
    const md = docToMarkdown(now().doc);
    if (!md) { toast("This note is empty."); return; }
    try {
      await navigator.clipboard.writeText(md);
      toast("Copied as Markdown");
    } catch {
      toast("Copying isn’t allowed here. Use Download instead.", true);
    }
  }

  function download() {
    setMenu(false);
    const { doc, title } = now();
    const md = docToMarkdown(doc);
    if (!md) { toast("This note is empty."); return; }
    downloadBlob(new Blob([md], { type: "text/markdown;charset=utf-8" }), `${fileNameFor(title)}.md`);
  }

  async function remove() {
    setMenu(false);
    const { title, empty } = now();
    try {
      await editor.current?.flush();
      await removeNote(note.id);
      // A note that was never typed in was never stored: there is nothing to undo.
      navigate(hrefFor.notes(), { replace: true });
      props.onDeleted(empty && props.fresh ? null : { id: note.id, title });
    } catch {
      toast("That note couldn’t be deleted. Try again.", true);
    }
  }

  return (
    <>
      <header className="note-head" ref={head}>
        <a className="btn ghost note-back" href={hrefFor.notes()} aria-label="Back to your notes"><Icon name="back" /><span>Notes</span></a>
        <span className="note-status" role="status" aria-live="polite">
          {STATUS[status]}
          {words > 0 ? <span className="note-words">{STATUS[status] ? " · " : ""}{words.toLocaleString()} {words === 1 ? "word" : "words"}</span> : null}
        </span>
        {aiOn ? (
          <button className="btn ghost note-act" type="button" aria-pressed={asking} aria-label="Ask this note" title="Ask this note" onClick={() => setAsking((v) => !v)}>
            <Icon name="sparkles" />
          </button>
        ) : null}
        <button className="btn ghost note-act" type="button" aria-pressed={props.pinned} aria-label={props.pinned ? "Unpin this note" : "Pin this note"} title={props.pinned ? "Unpin" : "Pin to the top"} onClick={pin}>
          <Icon name="pin" />
        </button>
        <span className="more note-more">
          <button className="btn ghost note-act" type="button" aria-haspopup="menu" aria-expanded={menu} aria-label="More for this note" onClick={() => setMenu((v) => !v)}>
            <Icon name="more" />
          </button>
          {menu ? (
            <div className="menu" role="menu" ref={focusMenu} onKeyDown={menuKeyDown}>
              <button type="button" role="menuitem" onClick={copy}><Icon name="copy" />Copy as Markdown</button>
              <button type="button" role="menuitem" onClick={download}><Icon name="download" />Download .md</button>
              <button type="button" role="menuitem" className="danger" onClick={remove}><Icon name="trash" />Delete note</button>
              <a role="menuitem" href={`#/recovery?note=${encodeURIComponent(note.id)}`} onClick={() => setMenu(false)}>Version history</a>
            </div>
          ) : null}
        </span>
      </header>
      {status === "failed" ? <SaveFailed editor={editor} /> : null}
      {props.article ? (
        <div className="note-article">
          <Icon name="book" />
          <span>Notepad for</span>
          <a href={hrefFor.read(props.article.id)}>{props.article.title || (props.article.known ? "an article that was removed" : "an article")} ↗</a>
        </div>
      ) : null}
      <TagsRow tags={props.tags} allTags={props.allTags} onChange={changeTags} />
      <div className={`note-body${asking ? " is-asking" : ""}`}>
        <NotesEditor note={note} fresh={props.fresh} handle={editor} onStatus={setStatus} onWords={setWords} onAsk={aiOn ? () => setAsking(true) : undefined} autoAi={autoAi} onMoved={props.onMoved} />
        {asking ? (
          <AskPanel key={note.id} noteId={note.id}
            article={!!note.docId} about={() => { const c = now(); return aboutNote(note.docId, c.title, c.doc); }}
            onInsert={(md) => { editor.current?.insertMarkdown(md); toast("Added to the note. Undo in the bar reverses it."); }}
            onClose={() => setAsking(false)}
          />
        ) : null}
      </div>
      <LinkedHere kind="note" id={note.id} />
    </>
  );
}
