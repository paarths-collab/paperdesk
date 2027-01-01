import { useRef, useEffect, useId, useMemo, useState } from "react";
import { useServiceName } from "../lib/service";
import { directed, lineDirection } from "../reader/direction";
import type { Doc, DocKind } from "../lib/types";
import { classifyDoc, findDoubles, GENRES, sanitizeArticle, saveDoc, useAiSettings } from "./deps";
import { beginning, fileSize, keepFile, newDocOf, readingTime, saidDouble, sortingOf, type Draft, type NewDoc } from "./draft-logic";
import { Icon } from "./icons";
import { toast } from "./toast";
import { messageFor } from "./errors";
import { hrefFor, navigate } from "./router";
import { NO_FOLDER, pathLabel } from "../lib/folders";
import { FolderPicker, useFolders } from "./Folders";
import { Switch } from "./settings/parts";
import "../reader/text.css";

export type { Draft };

/** Take the images (and figures holding them) out of article HTML. */
export function stripImages(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("img, picture").forEach((i) => (i.closest("figure") || i).remove());
  return doc.body.innerHTML;
}

function countImages(html: string): number {
  return (html.match(/<img\b/gi) || []).length;
}

/** Something in the library that this looks like. It is only told: saving goes on as before. */
function useDouble(draft: Draft): { doc: Doc; said: string } | null {
  const [like, setLike] = useState<{ doc: Doc; said: string } | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      const doc = draft.like ?? (await findDoubles({ ...draft.result, kind: draft.kind, sourceKey: draft.sourceKey }, stop.signal))[0]?.doc;
      const said = doc && await saidDouble(doc);
      if (doc && !stop.signal.aborted) setLike({ doc, said: said! });
    })().catch(() => { /* a hint only */ });
    return () => stop.abort();
  }, [draft]);
  return like;
}

export function DraftEditor({ draft, onDiscard, folder: startFolder = NO_FOLDER, hidden }: { draft: Draft; onDiscard?: () => void; folder?: string; hidden?: boolean }) {
  const r = draft.result, original = draft.original;
  const rules = useMemo(() => sortingOf(draft), [draft]);
  // The suggestion shown: keyword rules at once, then the AI's when it is asked and answers (it never replaces a field the
  // person changed). It is asked by itself only when Settings → Privacy says so, and never about a file: that is the person's own.
  const { enabled, available, share, sort } = useAiSettings(), mayAsk = enabled && available && share !== "passage";
  const [ai, setAi] = useState<{ genre: string; tags: string[]; summary: string; level: string; by: "ai" | "rules" | "asking" | "failed" }>({ ...rules, by: "rules" });
  const [title, setTitle] = useState(draft.edited?.title ?? r.title);
  const [author, setAuthor] = useState(draft.edited?.author ?? r.author);
  useEffect(() => { draft.edited = { title, author }; }, [draft, title, author]);
  const [kind, setKind] = useState<DocKind>(draft.kind);
  const [genre, setGenre] = useState(rules.genre);
  const [tags, setTags] = useState(rules.tags.join(", "));
  const [summary, setSummary] = useState(rules.summary);
  const touched = useRef({ genre: false, tags: false, summary: false });
  const shown = useRef(true), asked = useRef<object | null>(null);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  function suggest() {
    const mine = (asked.current = r), current = () => shown.current && asked.current === mine;
    setAi((a) => ({ ...a, by: "asking" }));
    // The beginning of a book is enough, and the person may have allowed two pages only.
    classifyDoc({ title: r.title, text: r.text.slice(0, share === "part" ? 6_000 : 60_000) }).then((s) => {
      if (!current()) return;
      if (s.by !== "ai") return setAi({ ...rules, by: "failed" });
      setAi(s);
      if (!touched.current.genre && s.genre) setGenre(s.genre);
      if (!touched.current.tags && s.tags.length) setTags(s.tags.join(", "));
      if (!touched.current.summary && s.summary) setSummary(s.summary);
    }, () => { if (current()) setAi((a) => ({ ...a, by: "failed" })); });
  }
  useEffect(() => { if (mayAsk && sort && !original && asked.current !== r) suggest(); }, [r, mayAsk, sort, original]); // eslint-disable-line react-hooks/exhaustive-deps
  const to = useServiceName();
  const [keepImages, setKeepImages] = useState(true);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const like = useDouble(draft), hint = useId();
  const [saving, setSaving] = useState(false);
  const { folders, tree } = useFolders();
  const [folderId, setFolderId] = useState(startFolder);
  const [picking, setPicking] = useState(false);
  const inFolder = folderId && tree.byId.has(folderId) ? folderId : NO_FOLDER;
  // A whole book would take long to show here: its beginning is enough to see that it came in well.
  const start = useMemo(() => beginning(r.html), [r]);
  const safeHtml = useMemo(() => sanitizeArticle(start), [start]);
  const page = useMemo(() => directed(safeHtml), [safeHtml]);
  const images = useMemo(() => countImages(r.html), [r]);
  const genres = [...new Set([...GENRES, ai.genre].filter(Boolean))];

  async function save(andRead: boolean) {
    if (saving) return;
    const tagList = tags.split(",").map((t) => t.trim()).filter(Boolean);
    const finalTitle = title.trim() || r.title || "Untitled";
    const doc: NewDoc = {
      ...newDocOf(draft, { ...ai, genre, tags: tagList, summary: summary.trim() }),
      // Said again each time, so that a summary of the AI's from an earlier save isn't taken for this one.
      aiSummary: ai.by === "ai" ? ai.summary.trim() : "",
      kind,
      title: finalTitle,
      author: author.trim(),
      html: keepImages ? r.html : stripImages(r.html),
      leadImage: keepImages ? r.leadImage : "",
      // What the person changed here is theirs: re-sorting leaves it alone.
      userSet: {
        ...(genre !== ai.genre ? { genre: true } : {}),
        ...(String(tagList) !== String(ai.tags) ? { tags: true } : {}),
        ...(finalTitle !== r.title ? { title: true } : {}),
        ...(author.trim() !== r.author ? { author: true } : {}),
        ...(summary.trim() !== ai.summary ? { summary: true } : {}),
      },
      folderId: inFolder,
    };
    setSaving(true);
    try {
      const saved = await saveDoc(doc);
      if (original?.keep && keepOriginal && !(await keepFile(saved.id, original.file))) toast("Saved. There was no room to keep the original file too.", true);
      draft.forget?.();
      navigate(andRead ? hrefFor.read(saved.id) : hrefFor.library({ added: saved.id, ...(inFolder ? { folder: inFolder } : {}) }));
    } catch (err) {
      toast(`Couldn’t save. ${messageFor(err)}`, true);
    } finally {
      setSaving(false);
    }
  }

  // On a phone the panel above can fill the window: what was found comes into view by itself.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const top = panel.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.6) panel.current!.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);

  const by = [author, r.siteName].filter(Boolean).join(" · "), [time, unit] = readingTime(r.words).split(" ");
  return (
    <section className="result" aria-label="Preview" ref={panel} hidden={hidden}>
      <div className="double-note" role="status">
        {like && (
          <div className="card">
            <p>{like.said}</p>
            <a className="btn" href={hrefFor.read(like.doc.id)}>Open that one</a>
            <button className="btn" type="button" disabled={saving} onClick={() => save(false)}>Add it anyway</button>
          </div>
        )}
      </div>
      {/* It scrolls, so the arrow keys must be able to reach it. */}
      <article className="card preview" tabIndex={0} aria-label={`Text of ${title || r.title || "this item"}`}>
        <p className="kick mono">{draft.kick}</p>
        <h2 className="t" lang={r.lang} dir={lineDirection(title || r.title, page.dir)}>{title || r.title}</h2>
        {by && <p className="by">{by}</p>}
        <div className={`prose${keepImages ? "" : " noimg"}`} lang={r.lang} dir={page.dir} dangerouslySetInnerHTML={{ __html: page.html }} />
        {start.length < r.html.length && <p className="more-note">This is the beginning. The whole text will be saved.</p>}
      </article>
      <aside className="card side" aria-label="Details">
        <p className="why" aria-live="polite">{ai.by === "asking" ? `Sorted as ${ai.genre}, asking AI for a summary…`
          : ai.by === "ai" ? `AI suggests ${ai.genre}` : ai.by === "failed" ? `Sorted as ${ai.genre}. The AI couldn’t help just now.` : `Sorted as ${ai.genre}`}</p>
        {r.previewOnly && (
          <p className="warn-note">This looks like a preview only: the site keeps the rest for subscribers. You can still save it, or open the page in your browser and use Capture from my browser.</p>
        )}
        {r.notes?.map((n, i) => <p key={i} className="why">{n}</p>)}
        <label className="field">Title<input dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="field">Folder
          <button type="button" className="btn folderpick" onClick={() => setPicking(true)} aria-label={`Folder: ${inFolder ? pathLabel(tree, inFolder) : "No folder"}. Change`}>
            <Icon name={inFolder ? "folder" : "inbox"} /><span>{inFolder ? pathLabel(tree, inFolder) : "No folder"}</span>
          </button>
        </div>
        {original?.keep && (
          <div className="toggle keep-file">
            <span>Keep the original file on this device<span className="muted">{fileSize(original.file.size)}</span></span>
            <Switch name="Keep the original file on this device" on={keepOriginal} onChange={setKeepOriginal} />
          </div>
        )}
        {r.extractor.startsWith("pdf") && <p className="why">Pictures and tables stay in the PDF.{original?.keep && keepOriginal ? " You can open it from “Original pages” in the reader’s ⋯ menu." : ""}</p>}
        {!!original?.left && !keepOriginal && <p className="why">{original.left === 1 ? "One picture is" : `${original.left} pictures are`} only in the original file. Without it you see a short note in {original.left === 1 ? "its" : "their"} place.</p>}
        <details className="adv optional-fields">
          <summary>Edit details and tags</summary>
          {mayAsk && ai.by !== "ai" && (
            <div className="field">
              <button type="button" className="btn" disabled={ai.by === "asking"} aria-describedby={hint} onClick={suggest}><Icon name="sparkles" />{ai.by === "asking" ? "Asking AI…" : "Suggest these with AI"}</button>
              <span className="muted small" id={hint}>Sends {share === "part" ? "the first two pages" : r.text.length > 60_000 ? "the beginning" : "this text"} to {to} for a genre, tags and a short summary. What you typed stays.</span>
            </div>
          )}
          <label className="field">Author<input value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
          <div className="row tight">
            <label className="field">Type
              <select value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>
                <option value="article">Article</option>
                <option value="book">Book</option>
                <option value="pdf">PDF</option>
                {draft.kind === "web-summary" && <option value="web-summary">Web summary (AI)</option>}
              </select>
            </label>
            <label className="field">Genre
              <select value={genre} onChange={(e) => { touched.current.genre = true; setGenre(e.target.value); }}>
                {genres.map((g) => <option key={g}>{g}</option>)}
              </select>
            </label>
          </div>
          <label className="field">Tags<input value={tags} onChange={(e) => { touched.current.tags = true; setTags(e.target.value); }} placeholder="comma, separated" /></label>
          <label className="field">Summary<textarea dir="auto" rows={3} value={summary} onChange={(e) => { touched.current.summary = true; setSummary(e.target.value); }} /></label>
          <div className="stats">
            <div className="stat"><b>{time}</b><span>{unit.replace(/^minutes?/, "min")} to read</span></div>
            <div className="stat"><b>{images}</b><span>images</span></div>
            <div className="stat"><b>{ai.level || "—"}</b><span>level</span></div>
          </div>
          {images > 0 && (
            <div className="toggle">
              <span>Keep images</span>
              <button type="button" className="switch" aria-pressed={keepImages} aria-label="Keep images" onClick={() => setKeepImages(!keepImages)} />
            </div>
          )}
        </details>
        <div className="actions">
          <button className="btn primary" type="button" disabled={saving} onClick={() => save(true)}><Icon name="book" />Save &amp; read</button>
          <button className="btn" type="button" disabled={saving} onClick={() => save(false)}>Save to library</button>
          {onDiscard && <button className="btn ghost" type="button" onClick={onDiscard}>Discard</button>}
        </div>
      </aside>
      {picking && (
        <FolderPicker folders={folders} title="Save in folder" confirm="Choose" noneLabel="No folder" initial={inFolder}
          onPick={(id) => setFolderId(id)} onClose={() => setPicking(false)} />
      )}
    </section>
  );
}
