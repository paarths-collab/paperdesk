import { useService, voiceName } from "../lib/service";
import { otherLang } from "./common";
import { SummaryBy } from "./SummaryBy";
import { useVoiceInput, VoiceCard } from "./VoiceInput";
import { WorkspaceStatus } from "./WorkspaceStatus";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ownPace } from "../lib/habit";
import { genreColor } from "../lib/palette";
import { inMinutes } from "../lib/reading";
import type { Doc, Note } from "../lib/types";
import type { NewDoc } from "../lib/repo";
import { titleFromText } from "../lib/notesMarkdown";
import { findBySource, listDocs, listHearts, listNotes, newNote, saveDoc, saveNote, setHeart, useLive } from "./deps";
import { editions, imageFor } from "./editions";
import { Icon } from "./icons";
import { hrefFor, navigate } from "./router";
import { messageFor } from "./errors";
import { prefs } from "./prefs";
import { toast } from "./toast";
import { ago } from "./backup";
import { lengthLabel, statusOf } from "./library-logic";
import { HomeChat } from "./HomeChat";
import { Cover } from "./Cover";
import { HomeWelcome, SetupLine } from "./Dashboard";
import { DailyLine } from "./highlights/DailyHome";
import { LettersLine } from "./LettersLine";
import { forTonight } from "./home/logic";
import { Today, TodayPlan } from "./home/Today";
import { Curriculum } from "./home/Curriculum";
import { usePhone, useWideHome } from "./home/usePhone";
import { useToday } from "./home/useToday";
import { HomeSuggestion } from "./insights/HomeSuggestion";
import { InstallHint } from "./pwa";
import { trapTab } from "./focusTrap";
import "./home/desktop.css";

type Post = { key: string; time: number; article: Doc | NewDoc } | { key: string; time: number; note: Note };
const modes = ["For you", "Reading", "Finish tonight", "Notes", "Liked", "Recommended"] as const;
/** What was typed into the box and not saved yet. Written at every change, as a phone may end the tab without warning. */
const draftKey = "reader:home-draft";

function Composer({ initial, close }: { initial: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const [kept] = useState(() => prefs.get(draftKey) ?? "");
  // Opened from a post, its title goes under what is still waiting here.
  const [start] = useState(() => (!kept ? initial : initial && !kept.includes(initial.trim()) ? `${kept}\n\n${initial}` : kept));
  const [text, setText] = useState(start);
  // Only words of the person's own are kept: a box opened and left alone stores nothing new.
  useLayoutEffect(() => {
    const own = !text.trim() ? "" : text === start ? kept : text;
    if (own) prefs.set(draftKey, own); else prefs.remove(draftKey);
  }, [text]);
  const by = voiceName(useService()), dictateWith = by ? `Dictate with ${by}` : "Dictate";
  const voice = useVoiceInput("", async transcript => {
    setText(current => current + (current && !/\s$/.test(current) ? " " : "") + transcript);
  });
  const recording = voice.phase !== "idle";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Taken before the box has the keyboard: taking the dialog away gives it back to nothing by itself.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => { setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); }); }, [opener]);
  useEffect(() => {
    dialog.current?.showModal();
    if (kept) field.current?.setSelectionRange(start.length, start.length); // go on where it was left
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || recording || !text.trim()) return;
    setBusy(true);
    const content = text.split("\n").map(line => line
      ? { type: "paragraph", content: [{ type: "text", text: line }] }
      : { type: "paragraph" });
    try {
      const saved = await saveNote({ ...newNote(), title: titleFromText(text), text, doc: { type: "doc", content } });
      if (!saved) throw new Error("The note could not be saved.");
      prefs.remove(draftKey);
      close();
      toast("Saved to Notes");
    } catch (e) { setError(messageFor(e)); setBusy(false); }
  }
  return <dialog className="compose-dialog" aria-label="New note" ref={dialog} onKeyDown={e => trapTab(e.currentTarget, e)} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={submit}>
      <div className="compose-top"><span className="personal-avatar">P</span><strong>Personal</strong><span>Private note</span></div>
      {recording && <VoiceCard voice={voice} />}
      {recording && voice.off && <p className="muted small">AI is off, so nothing is sent. A recording is only kept on this device.</p>}
      {voice.extras}
      <textarea ref={field} autoFocus hidden={recording} aria-label="Note" placeholder="What’s on your mind?" value={text} readOnly={busy}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") e.currentTarget.form?.requestSubmit(); }} />
      {error && <p role="alert">{error}</p>}
      <div className="compose-bottom"><span className="muted"><Icon name="note" />Only you</span>
        {!recording && <button className="btn" type="button" disabled={busy} aria-label={voice.off ? "Record only. AI is off, so it isn’t turned into text" : "Dictate note"}
          title={voice.off ? "Record only. AI is off, so it isn’t turned into text" : `${dictateWith} · Audio stays in Recovery`} onClick={voice.record}><Icon name="mic" /></button>}
        <button className="btn" type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn primary" disabled={busy || recording || !text.trim()}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </dialog>;
}

function Search() {
  return <form className="search feed-search" role="search" onSubmit={e => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") || "").trim();
    navigate(hrefFor.explore(q ? { q } : undefined));
  }}>
    <Icon name="search" /><input type="search" name="q" placeholder="Search Paperdesk" aria-label="Search Paperdesk" />
  </form>;
}

function postKey(a: NewDoc) {
  return a.sourceKey.startsWith("edition:") ? a.sourceKey : "doc:" + a.id;
}

function DeskWelcome({ asked }: { asked: boolean }) {
  return <section className="desk-welcome">
    <h2>What do you want to learn?</h2>
    <p>Open a book or article and set a goal in the reading guide. Your flashcards and next actions will appear here as you save them.</p>
    {!asked && <a className="btn primary" href={hrefFor.setup()}>Get started<Icon name="arrow" /></a>}
    <a className={asked ? "btn primary" : "btn"} href={hrefFor.add()}><Icon name="plus" />Add something to read</a>
  </section>;
}

export function Home() {
  const docs = useLive<Doc[] | null | Error>(() => listDocs().catch(() => new Error("Couldn’t open your library.")), [], null);
  const notes = useLive<Note[] | null | Error>(() => listNotes().catch(() => new Error("Couldn’t open your notes.")), [], null);
  const today = useToday();
  const phone = usePhone(), wide = useWideHome();
  const pace = useMemo(() => today ? ownPace(today.sessions, today.now) : 0, [today?.sessions, today?.now]);
  const tonight = useMemo(() => (Array.isArray(docs) ? forTonight(docs, pace) : []), [docs, pace]);
  const [draft, setDraft] = useState<string>();
  const [preview, setPreview] = useState<NewDoc>();
  const modal = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLLabelElement>(null);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<typeof modes[number]>("For you");
  const hearts = useLive<string[]>(() => listHearts().catch(() => []), [], []);
  // A press shows at once, before it is saved.
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const isLiked = (key: string) => pressed[key] ?? hearts.includes(key);
  const [limit, setLimit] = useState(15);

  async function toggleLike(key: string) {
    const on = !isLiked(key);
    setPressed(p => ({ ...p, [key]: on }));
    try { await setHeart(key, on); }
    catch (e) { setPressed(p => ({ ...p, [key]: !on })); toast(messageFor(e), true); }
  }
  function open(d: NewDoc) {
    if (d.id) { navigate(hrefFor.read(d.id)); return; }
    setPreview(d);
    modal.current?.showModal();
    modal.current?.scrollTo?.(0, 0);
  }
  async function save(d: NewDoc, read = false) {
    if (saving) return;
    setSaving(true);
    try {
      const item = await findBySource(d.sourceKey) ?? await saveDoc(d);
      modal.current?.close();
      if (read) navigate(hrefFor.read(item.id));
      else toast("Saved to your library");
    } catch (e) { toast(messageFor(e), true); }
    finally { setSaving(false); }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); toast("Copied"); }
    catch { toast("Couldn’t copy. Check clipboard permissions.", true); }
  }

  if (docs instanceof Error || notes instanceof Error) return <main className="page wrap"><p role="alert">Couldn’t load your library. <a href={hrefFor.recovery()}>Open Recovery</a></p></main>;
  if (!docs || !notes || !today) return <main aria-busy="true" className="page wrap"><h1 className="sr">Home</h1></main>;
  const posts: Post[] = [
    ...docs.map(article => ({ key: postKey(article), article, time: Math.max(article.addedAt, article.openedAt) })),
    ...notes.filter(n => !n.docId).map(note => ({ key: "note:" + note.id, note, time: note.updatedAt })),
  ].sort((a,b) => b.time - a.time);
  const samples = editions.filter(d => !docs.some(x => x.sourceKey === d.sourceKey));
  if (!docs.length || mode === "Liked" || mode === "Recommended") posts.push(...samples.map(article => ({ article, key: postKey(article), time: 0 })));
  const filtered = mode === "Finish tonight" ? tonight.map(({ d }) => ({ key: postKey(d), article: d, time: d.openedAt || d.addedAt })) : posts.filter(p => {
    switch (mode) {
      case "For you": return true;
      case "Reading": return "article" in p;
      case "Notes": return "note" in p;
      case "Liked": return isLiked(p.key);
      case "Recommended": return "article" in p && samples.includes(p.article);
    }
  });
  const shelf = docs.slice(0, 5);
  // Each thing once: what is under way has the start of the page, and this evening's list is only worth it for what the shelf above doesn't show.
  const moreTonight = tonight.some(({ d }) => !shelf.includes(d));
  const suggestions = samples.slice(0, 5);
  const asked = today.settings.setupAt > 0;
  const jacket = (article: NewDoc | null) => wide && article ? { "--desk-cover": genreColor(article.genre) } as CSSProperties : undefined;
  function show(next: typeof mode) {
    setMode(next);
    setLimit(15);
  }
  function seeAll(next: typeof mode) {
    show(next);
    feed.current?.scrollIntoView?.();
  }
  return (
    <main className={wide ? "feed-page home-desk" : "feed-page"}>
      {wide ? <header className="desk-head">
        <h1>Today</h1>
        <span>{new Date(today.now).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>
        <Search />
        <button type="button" className="btn desk-write" onClick={() => setDraft("")}><Icon name="note" />New note</button>
      </header> : <h1 className="sr">Home</h1>}
      <div className="feed-primary">
        {docs.length ? !asked && <SetupLine /> : wide ? <DeskWelcome asked={asked} /> : <HomeWelcome asked={asked} />}
        <Today docs={docs} data={today} wide={wide} above={docs.length && !asked ? 64 : 0} />
        <Curriculum docs={docs} cards={today.cards} now={today.now} pace={pace} wide={wide} />
        {docs.length > 0 && <DailyLine />}
        <LettersLine />
        <HomeSuggestion docs={docs} settings={today.settings} sessions={today.sessions} />
        {asked && <InstallHint saved={docs.length > 0 || notes.length > 0} />}
        {!wide && <button className="compose-trigger" onClick={() => setDraft("")}><span className="personal-avatar">P</span>What’s on your mind?</button>}
        <div className="desk-activity">
          {wide && <h2>{docs.length || notes.length ? "Recent activity" : "Short reads"}</h2>}
          <label className="feed-mode" ref={feed}>
            <select aria-label="Filter feed" value={mode} onChange={e => show(e.target.value as typeof mode)}>
              {modes.map(m => <option key={m}>{m}</option>)}
            </select>
          </label>
        </div>
        <section aria-label="Home feed">
          {filtered.slice(0, limit).map(p => {
            const article = "article" in p ? p.article : null;
            const note = "note" in p ? p.note : null;
            const edition = article?.sourceKey.startsWith("edition:");
            const label = article ? (edition ? article.genre : article.author || article.siteName || "Library") : "Personal";
            const image = article && imageFor(article);
            const liked = isLiked(p.key);
            const text = article?.text || note?.text || "";
            const left = mode === "Finish tonight" && tonight.find(x => x.d === article);
            // One thing to do with a post besides the heart. On a phone it stands beside the heart, away from the AI button.
            const action = note ? <a className="feed-link" href={hrefFor.notes(note.id)}>Edit</a>
              : article!.id ? <a className="feed-link" href={hrefFor.item(article!.id)}>Details</a>
              : <button className="feed-link" disabled={saving} onClick={() => void save(article!)}>Save</button>;
            return <article className="feed-post" key={p.key} style={jacket(article)}>
              {wide && article ? <Cover d={article} /> : article?.leadImage ? <img className="feed-avatar" src={article.leadImage} alt="" referrerPolicy="no-referrer" />
                : <span className="personal-avatar">{label[0]}</span>}
              <div className="feed-body">
                <header><strong>{label}</strong><span>{p.time ? ago(p.time) : "Sample"}</span>
                  {!phone && action}
                </header>
                {article && <div className="feed-card">
                  {!wide && image && <img alt="" className="feed-image" src={image} loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />}
                  <button className="feed-open" onClick={() => open(article)}>
                    <span className="feed-source">{(article.siteName || article.genre) && (article.siteName || article.genre) + " · "}{left ? `${inMinutes(left.min)} left` : `${lengthLabel(article)} read`}</span>
                    <strong lang={otherLang(article.lang)}>{article.title}</strong>
                    <span className="feed-intro" lang={otherLang(article.lang)}>{article.summary || text.slice(0, 350).split("\n")[0]}</span>
                    <SummaryBy doc={article} />
                  </button>
                </div>}
                {note && <a className="feed-text" href={hrefFor.notes(note.id)}>{text || note.title || "Untitled note"}</a>}
                <footer>
                  <button title="Like" aria-label="Like" aria-pressed={liked} onClick={() => void toggleLike(p.key)}><Icon name="heart" /></button>
                  {phone && action}
                  <button title="Write a note" aria-label="Write a note" onClick={() => setDraft((article?.title || note?.title || "") + "\n")}><Icon name="bubble" /></button>
                  <button title="Copy text" aria-label="Copy text" onClick={() => void copy(text)}><Icon name="copy" /></button>
                  {article?.url && <button title="Copy source link" aria-label="Copy source link" onClick={() => void copy(article.url)}><Icon name="share" /></button>}
                </footer>
              </div>
            </article>;
          })}
          {!filtered.length && <p className="muted">{mode === "Liked" ? "Tap a heart to keep a favourite here." : mode === "Finish tonight" ? "Nothing with 15 minutes or less to go." : "Nothing here yet."}</p>}
          {limit < filtered.length && <button className="btn wide" onClick={() => setLimit(limit + 15)}>Load more</button>}
        </section>
      </div>
      <aside className="feed-aside">
        {wide ? <TodayPlan docs={docs} data={today} pace={pace} /> : <Search />}
        {wide && !docs.length && <section className="desk-sources">
          <h2>Build your library</h2>
          <a href={hrefFor.add("file")}><Icon name="upload" />Upload a file<Icon name="chevron" /></a>
          <a href={hrefFor.add("paste")}><Icon name="clipboard" />Paste text<Icon name="chevron" /></a>
          <a href={hrefFor.books()}><Icon name="book" />Find a free book<Icon name="chevron" /></a>
          <a href={hrefFor.bring()}><Icon name="bookmark" />Import from Kindle or Kobo<Icon name="chevron" /></a>
        </section>}
        {docs.length > 0 && <section>
          <h2>Library{wide && <a className="desk-all" href={hrefFor.library()}>View all<Icon name="chevron" /></a>}</h2>
          <div className="feed-shelf">
            {shelf.map(d => <button key={postKey(d)} style={jacket(d)} className={statusOf(d) === "unread" ? "unread" : ""} onClick={() => open(d)} title={d.title}><Cover d={d} /><span lang={otherLang(d.lang)}>{d.title}</span></button>)}
          </div>
          {moreTonight && <>
            <h3>Finish tonight{tonight.length > 5 && <button type="button" onClick={() => seeAll("Finish tonight")}>See all</button>}</h3>
            <div className="feed-shelf">
              {tonight.slice(0, 5).map(({ d, min }) => <button key={d.id} style={jacket(d)} onClick={() => open(d)} title={d.title}><Cover d={d} /><span lang={otherLang(d.lang)}>{d.title}</span><small>{min} min</small></button>)}
            </div>
          </>}
        </section>}
        {suggestions.length > 0 && (!wide || docs.length > 0) && <section>
          <h2>Recommended for you<button type="button" onClick={() => seeAll("Recommended")}>See all</button></h2>
          <div className="feed-recs">
            {suggestions.map(d => <div key={postKey(d)}>
              <button onClick={() => open(d)}><Cover d={d} /><span lang={otherLang(d.lang)}>{d.title}<small>{d.author || d.siteName || d.genre}</small></span></button>
              <button className="feed-action" disabled={saving} onClick={() => void save(d)}>Save</button>
            </div>)}
          </div>
        </section>}
        <WorkspaceStatus compact />
      </aside>
      <HomeChat docs={docs} notes={notes} />
      {draft !== undefined && <Composer initial={draft} close={() => setDraft(undefined)} />}
      <dialog className="feed-preview" aria-labelledby="preview-title" ref={modal} onClose={() => setPreview(undefined)} onKeyDown={e => trapTab(e.currentTarget, e)}>
        {preview && <>
          <header><span>Paperdesk Editions</span><button className="btn ghost icon" aria-label="Close preview" onClick={() => modal.current?.close()}><Icon name="x" /></button></header>
          <h2 id="preview-title">{preview.title}</h2>
          {preview.text.split("\n\n").map((p,i) => <p key={i}>{p}</p>)}
          <button disabled={saving} className="btn primary" onClick={() => void save(preview, true)}>Save and read</button>
        </>}
      </dialog>
    </main>
  );
}
