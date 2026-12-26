// An item's own page: what it is, how far you are, its highlights and notepad, what is related, and a form to
// correct any of it. Reading itself happens in the reader; this page is about the item.
import { TakeButton } from "./export/TakeButton";
import { SummaryBy } from "./SummaryBy";
import { passageWords } from "../lib/highlightWords";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { Doc, Highlight, Note } from "../lib/types";
import { SOURCE_NAMES } from "../lib/bring/types";
import { coverFromFile } from "../lib/cover-image";
import { openOriginal } from "../lib/original";
import { flatten, folderOfDoc, NO_FOLDER, pathLabel } from "../lib/folders";
import { labelOf } from "../lib/meanings";
import { canonColor, genreColor } from "../lib/palette";
import { Activity } from "./Activity";
import { Empty, otherLang } from "./common";
import { FINISHED, TAKEAWAY, addToNote, cardShows, cardWaits, type Finished } from "../lib/digest";
import { Cover, StatusPill } from "./Cover";
import { allHighlights, GENRES, getDoc, getFile, getKept, keep as keepKept, listDocs, listNotes, moveDocs, newNote, saveNote, updateDoc, useLive } from "./deps";
import { messageFor } from "./errors";
import { folderHref, UNFILED, useFolders } from "./Folders";
import { Icon } from "./icons";
import { ItemOffline } from "./ItemOffline";
import { FinishCard } from "./item/FinishCard";
import { Aim, Blocks, ByMeaning, leftLabel, WhereYouAre } from "./item/ItemBlocks";
import { nextToRead, numbersOf } from "./item/numbers";
import { useItem } from "./item/useItem";
import { besideName, openBeside } from "../reader/beside/open";
import { kindLabel, lengthLabel, relatedDocs, removeQuestion, statusOf } from "./library-logic";
import { TooLong } from "./TooLong";
import { useAsksToLeave } from "./leave";
import { removeItem } from "./removing";
import { BringBack, useInTrash } from "./BringBack";
import { ItemIdeas } from "./map/ItemIdeas";
import { NoteText } from "./map/NoteText";
import { hrefFor, navigate, parseHash, type Route } from "./router";
import { toast } from "./toast";

const ItemSound = lazy(() => import("../reader/audiobook/Panel").then((m) => ({ default: m.ItemSound })));

// Loaded only for items made from another reader's highlights; offline without it, the page just does without.
const IntoBook = lazy(() => import("./bring/IntoBook").catch(() => ({ default: () => null })));
const OpenOnPhone = lazy(() => import("./OpenOnPhone").catch(() => ({ default: () => null })));

const LOADING = Symbol("loading");
const NOUN: Record<Doc["kind"], string> = { article: "Article", book: "Book", pdf: "PDF", "web-summary": "Summary" };

const dated = (at: Date) => at.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
/** When something happened here; nothing for "never". */
const day = (t: number) => (t > 0 ? dated(new Date(t)) : "");
/** A page's own date: tidied when it is a full date, left alone when it is only a year or free text. */
export function publishedLabel(s: string): string {
  const v = s.trim();
  if (!v || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
  const [y, m, d] = v.slice(0, 10).split("-").map(Number);
  // Pages without a date often say 0001-01-01 or 0000-00-00: nothing, not a day that was made up (books draw the same line).
  if (y <= 1000 || !m || !d) return "";
  const at = new Date(y, m - 1, d);
  return Number.isNaN(at.getTime()) ? v : dated(at); // (not day(): most old books are from before 1970)
}
const webLink = (u: string) => (/^https?:\/\//i.test(u) ? u : "");
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

export function Details({ route }: { route: Route }) {
  const id = route.id || "";
  const doc = useLive<Doc | null | typeof LOADING>(() => getDoc(id).then((d) => d ?? null, () => null), [id], LOADING);
  const docs = useLive(() => listDocs().catch(() => []), [], []);
  const marks = useLive(() => allHighlights().catch(() => []), [], []);
  const notes = useLive(() => listNotes().catch(() => []), [], []);
  const from = route.params.get("folder") || "";
  const back = from ? folderHref(from) : hrefFor.library();
  const keep: Record<string, string> = from ? { folder: from } : {};
  const editing = route.params.get("tab") === "edit";
  const removed = useInTrash(id);

  const mine = useMemo(() => marks.filter((h) => h.docId === id && !h.deleted).sort((a, b) => a.start - b.start), [marks, id]);
  const related = useMemo(() => (doc && doc !== LOADING ? relatedDocs(doc, docs) : []), [doc, docs]);

  if (doc === LOADING) return <main className="wrap page details" aria-busy="true"><p className="muted loading">Opening…</p></main>;
  if (!doc) return (
    <main className="wrap page details"><Empty title="That item isn’t in your library">
      {removed ? <>It is in Trash, with its highlights, flashcards and actions.<span className="row d-gone"><BringBack docId={id} /><a className="btn ghost" href={hrefFor.library()}>Go to your library</a></span></>
        : <>It may have been removed. <a href={hrefFor.library()}>Go to your library</a> or look in <a href={hrefFor.recovery()}>Recovery</a>.</>}
    </Empty></main>
  );

  return (
    <main className="wrap page details" style={{ "--c": genreColor(doc.genre) } as CSSProperties}>
      <div className="d-top">
        <a className="d-back" href={back}><Icon name="arrow" /><span>{NOUN[doc.kind]} details</span></a>
        <nav className="seg tabs" aria-label="This item">
          <a href={hrefFor.item(id, keep)} aria-current={editing ? undefined : "page"}>Overview</a>
          <a href={hrefFor.item(id, { ...keep, tab: "edit" })} aria-current={editing ? "page" : undefined}>Edit</a>
        </nav>
      </div>
      {editing
        ? <Edit key={doc.id} doc={doc} done={hrefFor.item(id, keep)} back={back} />
        : <Overview key={doc.id} doc={doc} docs={docs} marks={mine} note={notes.find((n) => n.docId === id)} related={related} keep={keep} />}
    </main>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function ReadingCard({ doc: d, marks, keep }: { doc: Doc; marks: number; keep: Record<string, string> }) {
  const { tree } = useFolders();
  const folder = folderOfDoc(tree, d);
  const link = webLink(d.url);
  const file = useLive(() => getFile(d.id).catch(() => undefined), [d.id], undefined);
  const st = statusOf(d);
  const pct = st === "finished" ? 100 : Math.round((d.progress || 0) * 100);
  return (
    <section className="card d-card" aria-label="About this item" style={{ "--c": genreColor(d.genre) } as CSSProperties}>
      <div className="d-cover"><Cover d={d} /></div>
      <div className="d-about">
        <div className="d-pills">
          {d.genre && <span className="genre">{d.genre}</span>}
          {d.previewOnly && <span className="pill" title="The site keeps the rest for subscribers">Preview only</span>}
          <span className="sp" />
          <StatusPill d={d} />
        </div>
        <h1 className="feature-title" lang={otherLang(d.lang)}>{d.title}</h1>
        {(d.author || d.siteName) && <p className="d-by">{d.author ? `by ${d.author}` : `from ${d.siteName}`}</p>}
        <dl className="d-stats">
          <Fact label="Length">{lengthLabel(d)}</Fact>
          <Fact label="Words">{(d.words || 0).toLocaleString()}</Fact>
          <Fact label="Highlights">{String(marks)}</Fact>
          <Fact label="Progress">{`${pct}%`}</Fact>
        </dl>
        <dl className="d-facts">
          <Fact label="Type">{kindLabel(d.kind)}</Fact>
          <Fact label="Source">{d.siteName}</Fact>
          <Fact label="Published">{publishedLabel(d.published)}</Fact>
          <Fact label="Added">{day(d.addedAt)}</Fact>
          <Fact label="Last opened">{day(d.openedAt)}</Fact>
          <Fact label="Offline"><ItemOffline doc={d} /></Fact>
          <Fact label="Folder">{folder ? <a href={folderHref(folder)}>{pathLabel(tree, folder)}</a> : <a href={folderHref(UNFILED)}>Not in a folder</a>}</Fact>
          <Fact label="AI">{d.noAi && "Kept away"}</Fact>
          <Fact label="Source link">{link && <a href={link} target="_blank" rel="noopener noreferrer">{hostOf(link)}<Icon name="external" /></a>}</Fact>
        </dl>
        {d.tags.length > 0 && <div className="d-tags"><h2>Tags</h2><p>{d.tags.map((t) => <span key={t}>#{t}</span>)}</p></div>}
        <TooLong id={d.id} />
        <Suspense fallback={null}><ItemSound key={d.id} doc={d} /></Suspense>
        <div className="d-actions">
          <a className="btn primary" href={st === "finished" ? hrefFor.passage(d.id, { offset: 0, snippet: "" }) : hrefFor.read(d.id)}><Icon name="book" />{st === "reading" ? "Continue reading" : st === "finished" ? "Read again" : "Start reading"}</a>
          <a className="btn" href={hrefFor.item(d.id, { ...keep, tab: "edit" })}><Icon name="pencil" />Edit details</a>
          {file && <button className="btn" type="button" onClick={() => openOriginal(file, d.extractor.startsWith("pdf"))}><Icon name="external" />Open the original file</button>}
        </div>
      </div>
    </section>
  );
}

function Overview({ doc: d, docs, marks, note, related, keep }: { doc: Doc; docs: Doc[]; marks: Highlight[]; note?: Note; related: Doc[]; keep: Record<string, string> }) {
  const st = statusOf(d), item = useItem(d.id), [card, setCard] = useState<{ draft: string } | null>(null);
  // A card that was neither answered nor closed waits here too, with what was typed in it.
  const row = useLive(() => getKept<Finished>(d.id, FINISHED).catch(() => undefined), [d.id], undefined), waits = cardShows(row);
  useEffect(() => { if (waits) setCard((now) => now ?? { draft: row!.data.said! }); }, [waits]); // eslint-disable-line react-hooks/exhaustive-deps
  const noteCard = (data: Finished) => void keepKept(d.id, FINISHED, "", data).catch(() => {});
  const settled = () => noteCard({ at: Date.now() });
  const pct = st === "finished" ? 100 : Math.round((d.progress || 0) * 100);
  async function finish(done: boolean) {
    // Past the end already: not finished again means starting over, or it would count as finished still.
    try { await updateDoc(d.id, { done, ...(!done && d.progress > 0.97 ? { progress: 0 } : {}) }); toast(done ? "Marked as finished" : "Marked as not finished"); }
    catch (e) { toast(`Couldn’t save. ${messageFor(e)}`, true); return; }
    setCard(null);
    // The card for finishing, until it has been answered or closed once.
    const old = await getKept<Finished>(d.id, FINISHED).catch(() => null);
    if (old === null || (old && !cardWaits(old))) return;
    const said = old?.data.said ?? "";
    if (!done) { if (old) noteCard({ said, back: true }); return; }
    setCard({ draft: said });
    noteCard({ said });
  }
  /** Their one sentence goes to the end of the item's notepad. */
  async function takeAway(said: string) {
    const draft = note ?? { ...newNote(), docId: d.id, title: d.title };
    if (!(await saveNote(addToNote(draft, TAKEAWAY, said), note ? { expectedDoc: note.doc } : {}))) throw new Error("not saved");
    settled();
  }
  return (
    <div className="d-grid">
      <div className="d-main">
        <Aim doc={d} />
        {card && <FinishCard docId={d.id} numbers={numbersOf(marks.length, item.cards, item.tasks, item.sessions)} goal={d.goal ?? ""} next={nextToRead(docs, d)}
          draft={card.draft} onDraft={(said) => noteCard({ said })} onKeep={takeAway} onClose={() => { settled(); setCard(null); }} />}
        <ReadingCard doc={d} marks={marks.length} keep={keep} />

        {d.summary && <section className="d-summary"><h2>Summary</h2><p lang={otherLang(d.lang)}>{d.summary}</p><SummaryBy doc={d} /></section>}
        {d.extractor in SOURCE_NAMES && <Suspense fallback={null}><IntoBook docId={d.id} /></Suspense>}

        <section className="card d-marks" aria-labelledby="marks-h">
          <h2 id="marks-h">Highlights and notes</h2>
          <ByMeaning marks={marks} meanings={item.meanings} />
          {marks.length ? (
            <table>
              <thead><tr><th scope="col">Highlight</th><th scope="col">Your note</th><th scope="col">Added</th></tr></thead>
              <tbody>
                {marks.map((h) => (
                  <tr key={h.id} style={{ "--hc": `var(--sw-${canonColor(h.color)})` } as CSSProperties}>
                    <td><a href={`${hrefFor.read(d.id)}?h=${encodeURIComponent(h.id)}`} title="Open in the text"><b>{labelOf(h.color, item.meanings)} </b><span lang={otherLang(d.lang)}>{passageWords(h)}</span></a></td>
                    <td className={h.note ? undefined : "none"}><span className="sr">Your note: </span>{h.note ? <NoteText text={h.note} id={h.id} /> : "None"}</td>
                    <td>{day(h.created)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted">Nothing highlighted yet. While you read, select a few words to mark them; they are collected here.</p>}
        </section>
        <Blocks doc={d} item={item} />
        <ItemIdeas doc={d} />
      </div>

      <aside className="d-side" aria-label="Progress, notepad and related items">
        <section className="card d-box">
          <h2>Progress</h2>
          <p className="d-pct"><b>{pct}%</b><span className="muted">{st === "finished" ? "Finished" : st === "reading" ? leftLabel(d, item) : `${lengthLabel(d)} to read`}</span></p>
          <div className="bar" role="progressbar" aria-label="Read so far" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
          <button className="btn wide" type="button" onClick={() => void finish(st !== "finished")}><Icon name={st === "finished" ? "undo" : "check"} />{st === "finished" ? "Mark as not finished" : "Mark as finished"}</button>
          <WhereYouAre doc={d} item={item} />
        </section>
        {note && (
          <section className="card d-box">
            <h2>Notepad</h2>
            <p className="d-note">{note.text.trim() || "Empty so far."}</p>
            <a className="btn wide" href={hrefFor.notes(note.id)}><Icon name="note" />Open the notepad</a>
          </section>
        )}
        <Suspense fallback={null}><OpenOnPhone doc={d} /></Suspense>
        {docs.length > 1 && <a className="btn wide" href={hrefFor.explore({ compare: d.id })}>Compare with another item</a>}
        <TakeButton scope={{ docId: d.id }} className="btn wide" />
        <Activity times={[d.addedAt, ...marks.map(h => h.created), ...(note ? [note.created] : [])]} />
        {related.length > 0 && (
          <section className="d-related">
            <h2>Related</h2>
            <ul>
              {related.map((r) => (
                <li key={r.id} style={{ "--c": genreColor(r.genre) } as CSSProperties}>
                  <a href={hrefFor.item(r.id, keep)}><Cover d={r} /><b lang={otherLang(r.lang)}>{r.title}</b><span className="muted">{kindLabel(r.kind)} · {lengthLabel(r)}</span></a>
                  <button type="button" className="d-beside" aria-label={`${besideName()}: ${r.title}`} onClick={() => openBeside({ kind: "item", id: r.id }, d)}>{besideName()}</button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

/** One line of the form: what it is on the left, the control on the right. */
function Field({ label, hint, id, children }: { label: string; hint?: string; id: string; children: ReactNode }) {
  return (
    <div className="f-row">
      <div><label htmlFor={id}>{label}</label>{hint && <p id={`${id}-hint`}>{hint}</p>}</div>
      <div className="f-control">{children}</div>
    </div>
  );
}

function Edit({ doc: d, done, back }: { doc: Doc; done: string; back: string }) {
  const { ready, tree } = useFolders();
  const [title, setTitle] = useState(d.title);
  const [author, setAuthor] = useState(d.author);
  const [published, setPublished] = useState(d.published);
  const [genre, setGenre] = useState(d.genre);
  const [tags, setTags] = useState(d.tags.join(", "));
  const [summary, setSummary] = useState(d.summary);
  const [cover, setCover] = useState(d.leadImage);
  const [folderId, setFolderId] = useState<string | null>(null); // null: not changed here
  const [away, setAway] = useState(!!d.noAi);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const folder = folderOfDoc(tree, d), when = publishedLabel(d.published);
  // Leaving with changes asks first. Compared with what the form opened with, not with what has been saved since.
  const fields = [title, author, published, genre, tags, summary, cover, away], [opened] = useState(fields), gone = useRef(false);
  const typed = () => !gone.current && (fields.some((v, i) => v !== opened[i]) || (folderId !== null && folderId !== folder));
  useAsksToLeave(typed, (hash) => { const to = parseHash(hash); return to.name === "item" && to.id === d.id && to.params.get("tab") === "edit"; });

  async function pick(f: File) {
    try { setCover(await coverFromFile(f)); setError(""); } catch (e) { setError(messageFor(e)); }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const name = title.trim();
    if (!name) return setError("Give it a title.");
    const list = [...new Set(tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean))];
    // What is changed here is the person's own choice, so re-sorting the library leaves it alone.
    const patch: Partial<Doc> = { userSet: { ...d.userSet } };
    if (name !== d.title) { patch.title = name; patch.userSet!.title = true; }
    if (genre !== d.genre) { patch.genre = genre; patch.userSet!.genre = true; }
    if (String(list) !== String(d.tags)) { patch.tags = list; patch.userSet!.tags = true; }
    if (author.trim() !== d.author) { patch.author = author.trim(); patch.userSet!.author = true; }
    if (published.trim() !== d.published) { patch.published = published.trim(); patch.userSet!.published = true; }
    if (summary.trim() !== d.summary) { patch.summary = summary.trim(); patch.userSet!.summary = true; }
    if (cover !== d.leadImage) { patch.leadImage = cover; patch.userSet!.leadImage = true; }
    if (away !== !!d.noAi) patch.noAi = away;
    setBusy(true); setError("");
    try {
      if (Object.keys(patch).length > 1) await updateDoc(d.id, patch);
      if (folderId !== null && folderId !== folder) await moveDocs([d.id], folderId);
      toast("Saved");
      gone.current = true;
      navigate(done);
    } catch (err) { setError(`Couldn’t save. ${messageFor(err)}`); setBusy(false); }
  }
  async function remove() {
    if (!confirm(removeQuestion(d))) return;
    if (await removeItem(d.id)) { gone.current = true; navigate(back); }
  }

  return (
    <form className="d-edit" onSubmit={save}>
      <div className="d-head">
        <Cover d={{ ...d, title: title || d.title, author, leadImage: cover }} />
        <div><h1 lang={otherLang(d.lang)}>{d.title}</h1><p className="meta">{d.author && <span>{d.author}</span>}{when && <span>{when}</span>}{!d.author && !when && <span>{d.siteName || kindLabel(d.kind)}</span>}</p></div>
      </div>
      <h2 className="f-h">Basic info</h2>
      <Field id="e-title" label="Title"><input id="e-title" value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!title.trim()} /></Field>
      <Field id="e-author" label="Author"><input id="e-author" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Unknown" /></Field>
      <Field id="e-cover" label="Cover" hint="JPEG, PNG or WebP. It is made small and saved with the item.">
        <div className="f-cover">
          <Cover d={{ ...d, title: title || d.title, author, leadImage: cover }} />
          <div>
            <button id="e-cover" className="btn" type="button" aria-describedby="e-cover-hint" onClick={() => file.current?.click()}><Icon name="share" />{cover ? "Replace" : "Choose a picture"}</button>
            {cover && <button className="btn ghost" type="button" onClick={() => setCover("")}>Remove</button>}
          </div>
          <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" aria-label="Cover picture"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
        </div>
      </Field>
      <Field id="e-published" label="Published" hint="A date or just a year."><input id="e-published" className="short" value={published} onChange={(e) => setPublished(e.target.value)} placeholder="1928" aria-describedby="e-published-hint" /></Field>
      <h2 className="f-h">In your library</h2>
      <Field id="e-genre" label="Genre">
        <select id="e-genre" value={genre} onChange={(e) => setGenre(e.target.value)}>{[...new Set([...GENRES, d.genre].filter(Boolean))].map((g) => <option key={g}>{g}</option>)}</select>
      </Field>
      <Field id="e-folder" label="Folder">
        <select id="e-folder" disabled={!ready} value={folderId ?? folder} onChange={(e) => setFolderId(e.target.value)}>
          <option value={NO_FOLDER}>Not in a folder</option>
          {flatten(tree).map(({ folder: f }) => <option key={f.id} value={f.id}>{pathLabel(tree, f.id)}</option>)}
        </select>
      </Field>
      <Field id="e-tags" label="Tags" hint="Separate them with commas."><input id="e-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="design, memory" aria-describedby="e-tags-hint" /></Field>
      <Field id="e-summary" label="Summary" hint="Shown on this item’s Overview tab."><textarea id="e-summary" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} aria-describedby="e-summary-hint" /></Field>
      <Field id="e-away" label="Keep away from AI" hint="Nothing of it is ever sent: not the text, not your highlights, not its notepad. Reading, listening, highlights and flashcards work as always.">
        <button id="e-away" type="button" className="switch" aria-pressed={away} aria-describedby="e-away-hint" onClick={() => setAway(!away)} />
      </Field>
      {error && <p className="status err" role="alert">{error}</p>}
      <div className="f-foot">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        <a className="btn" href={done}>Cancel</a>
        <span className="sp" />
        <button className="btn ghost danger" type="button" onClick={() => void remove()}><Icon name="trash" />Remove from library</button>
      </div>
    </form>
  );
}
