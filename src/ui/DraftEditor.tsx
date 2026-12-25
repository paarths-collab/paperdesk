import { useRef, useEffect, useMemo, useState } from "react";
import type { DocKind, ExtractResult } from "../lib/types";
import { classify, classifyDoc, GENRES, sanitizeArticle, saveDoc, useAiSettings } from "./deps";
import { Icon } from "./icons";
import { toast } from "./toast";
import { messageFor } from "./errors";
import { hrefFor, navigate } from "./router";
import { minutes } from "./library-logic";
import { NO_FOLDER, pathLabel } from "../lib/folders";
import { FolderPicker, useFolders } from "./Folders";

/** An item that has been pulled out but not saved yet. */
export interface Draft {
  result: ExtractResult;
  kind: DocKind;
  /** Duplicate key ("url:…", "pdf:…" or ""). */
  sourceKey: string;
  /** The small line above the title, e.g. "Article · example.com". */
  kick: string;
}

type NewDoc = Parameters<typeof saveDoc>[0];

/** Take the images (and figures holding them) out of article HTML. */
export function stripImages(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("img, picture").forEach((i) => (i.closest("figure") || i).remove());
  return doc.body.innerHTML;
}

function countImages(html: string): number {
  return (html.match(/<img\b/gi) || []).length;
}

export function DraftEditor({ draft, onDiscard, folder: startFolder = NO_FOLDER }: { draft: Draft; onDiscard?: () => void; folder?: string }) {
  const r = draft.result;
  const rules = useMemo(() => {
    try { return classify({ title: r.title, text: r.text }); } catch { return { genre: "General", tags: [] as string[], summary: "", level: "" }; }
  }, [r]);
  // The suggestion shown: keyword rules at once, then the AI's when it is asked and answers (it never replaces a field the
  // person changed). It is asked by itself only when Settings → Privacy says so.
  const { enabled, available, share, sort } = useAiSettings(), mayAsk = enabled && available && share !== "passage";
  const [ai, setAi] = useState<{ genre: string; tags: string[]; summary: string; level: string; by: "ai" | "rules" | "asking" | "failed" }>({ ...rules, by: "rules" });
  const [title, setTitle] = useState(r.title);
  const [author, setAuthor] = useState(r.author);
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
    classifyDoc({ title: r.title, text: r.text }).then((s) => {
      if (!current()) return;
      if (s.by !== "ai") return setAi({ ...rules, by: "failed" });
      setAi(s);
      if (!touched.current.genre && s.genre) setGenre(s.genre);
      if (!touched.current.tags && s.tags.length) setTags(s.tags.join(", "));
      if (!touched.current.summary && s.summary) setSummary(s.summary);
    }, () => { if (current()) setAi((a) => ({ ...a, by: "failed" })); });
  }
  useEffect(() => { if (mayAsk && sort && asked.current !== r) suggest(); }, [r, mayAsk, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const [keepImages, setKeepImages] = useState(true);
  const [saving, setSaving] = useState(false);
  const { folders, tree } = useFolders();
  const [folderId, setFolderId] = useState(startFolder);
  const [picking, setPicking] = useState(false);
  const inFolder = folderId && tree.byId.has(folderId) ? folderId : NO_FOLDER;
  const safeHtml = useMemo(() => sanitizeArticle(r.html), [r]);
  const images = countImages(safeHtml);
  const genres = [...new Set([...GENRES, ai.genre].filter(Boolean))];

  async function save(andRead: boolean) {
    if (saving) return;
    const tagList = tags.split(",").map((t) => t.trim()).filter(Boolean);
    const finalTitle = title.trim() || r.title || "Untitled";
    const doc: NewDoc = {
      kind,
      title: finalTitle,
      author: author.trim(),
      siteName: r.siteName,
      url: r.url,
      sourceKey: draft.sourceKey,
      html: keepImages ? r.html : stripImages(r.html),
      text: r.text,
      words: r.words,
      leadImage: keepImages ? r.leadImage : "",
      published: r.published,
      summary: summary.trim(),
      genre,
      tags: tagList,
      // What the person changed here is theirs: re-sorting leaves it alone.
      userSet: {
        ...(genre !== ai.genre ? { genre: true } : {}),
        ...(String(tagList) !== String(ai.tags) ? { tags: true } : {}),
        ...(finalTitle !== r.title ? { title: true } : {}),
      },
      previewOnly: r.previewOnly,
      extractor: r.extractor,
      folderId: inFolder,
    };
    setSaving(true);
    try {
      const saved = await saveDoc(doc);
      navigate(andRead ? hrefFor.read(saved.id) : hrefFor.library({ added: saved.id, ...(inFolder ? { folder: inFolder } : {}) }));
    } catch (err) {
      toast(`Couldn’t save. ${messageFor(err)}`, true);
    } finally {
      setSaving(false);
    }
  }

  const by = [author, r.siteName].filter(Boolean).join(" · ");
  return (
    <section className="result" aria-label="Preview">
      {/* It scrolls, so the arrow keys must be able to reach it. */}
      <article className="card preview" tabIndex={0} aria-label={`Text of ${title || r.title || "this item"}`}>
        <p className="kick mono">{draft.kick}</p>
        <h2 className="t">{title || r.title}</h2>
        {by && <p className="by">{by}</p>}
        <div className={`prose${keepImages ? "" : " noimg"}`} dangerouslySetInnerHTML={{ __html: safeHtml }} />
      </article>
      <aside className="card side" aria-label="Details">
        <p className="why" aria-live="polite">{ai.by === "asking" ? `Sorted as ${ai.genre}, asking AI for a summary…`
          : ai.by === "ai" ? `AI suggests ${ai.genre}` : ai.by === "failed" ? `Sorted as ${ai.genre}. The AI couldn’t help just now.` : `Sorted as ${ai.genre}`}</p>
        {r.previewOnly && (
          <p className="warn-note">This looks like a preview only: the site keeps the rest for subscribers. You can still save it, or open the page in your browser and use Capture from my browser.</p>
        )}
        {r.notes?.map((n, i) => <p key={i} className="why">{n}</p>)}
        <label className="field">Title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="field">Folder
          <button type="button" className="btn folderpick" onClick={() => setPicking(true)} aria-label={`Folder: ${inFolder ? pathLabel(tree, inFolder) : "No folder"}. Change`}>
            <Icon name={inFolder ? "folder" : "inbox"} /><span>{inFolder ? pathLabel(tree, inFolder) : "No folder"}</span>
          </button>
        </div>
        <details className="optional-fields">
          <summary>Edit details and tags</summary>
          {mayAsk && ai.by !== "ai" && (
            <div className="field">
              <button type="button" className="btn" disabled={ai.by === "asking"} aria-describedby="ai-sort-hint" onClick={suggest}><Icon name="sparkles" />{ai.by === "asking" ? "Asking AI…" : "Suggest these with AI"}</button>
              <span className="muted small" id="ai-sort-hint">Sends {share === "part" ? "the first two pages" : "this text"} to OpenAI for a genre, tags and a short summary. What you typed stays.</span>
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
          <label className="field">Summary<textarea rows={3} value={summary} onChange={(e) => { touched.current.summary = true; setSummary(e.target.value); }} /></label>
          <div className="stats">
            <div className="stat"><b>{minutes(r.words).toLocaleString()}</b><span>min read</span></div>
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
