import { useRef, useState } from "react";
import type { NewDoc } from "../lib/repo";
import type { Doc, Note } from "../lib/types";
import { saveSettings, otherLang } from "./common";
import { editions } from "./editions";
import { findBySource, saveDoc } from "./deps";
import { messageFor } from "./errors";
import { Icon } from "./icons";
import { lengthLabel, statusOf } from "./library-logic";
import { hrefFor, navigate } from "./router";
import { toast } from "./toast";
import { trapTab } from "./focusTrap";

export function LibraryActions() {
  return (
    <div className="library-actions">
      <a className="btn primary" href={hrefFor.add()}><Icon name="plus" />Add to library</a>
      <a className="btn" href={hrefFor.notes() + "?new=1"}><Icon name="pencil" />Write a note</a>
    </div>
  );
}

function StarterShelf() {
  const [article, setArticle] = useState<NewDoc>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  async function read(d: NewDoc) {
    setSaving(true);
    try {
      const saved = await findBySource(d.sourceKey) ?? await saveDoc(d);
      dialog.current?.close();
      navigate(hrefFor.read(saved.id));
    } catch (e) {
      if (dialog.current?.open) setError(messageFor(e));
      else toast(messageFor(e), true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="starter-shelf" aria-labelledby="try-reading">
      <h2 id="try-reading">Try a short read</h2>
      <div className="story-row">
        {editions.map(d => (
          <button type="button" key={d.sourceKey} aria-haspopup="dialog" disabled={saving}
            onClick={() => { setArticle(d); setError(""); dialog.current?.showModal(); }}>
            <img alt="" src={d.leadImage} />
            <span lang={otherLang(d.lang)}>{d.title}</span>
          </button>
        ))}
      </div>
      <dialog ref={dialog} className="story-preview" aria-labelledby="story-title" onKeyDown={(e) => trapTab(e.currentTarget, e)}>
        <button type="button" className="btn ghost icon" aria-label="Close preview" onClick={() => dialog.current?.close()}><Icon name="x" /></button>
        {article && <>
          <div className="muted">{article.genre} · {lengthLabel(article)}</div>
          <h2 id="story-title" lang={otherLang(article.lang)}>{article.title}</h2>
          <p>{article.text.split("\n")[0]}</p>
          {error && <p className="danger" role="alert">{error}</p>}
          <button type="button" className="btn primary" disabled={saving} onClick={() => void read(article)}>{saving ? "Saving…" : "Save and read"}</button>
        </>}
      </dialog>
    </section>
  );
}

function WelcomeCard() {
  return (
    <section className="welcome">
      <div>
        <h2>Save something to read later</h2>
        <p>Your saved articles, books and PDFs will appear here.</p>
        <LibraryActions />
        <div className="more-ways">
          <a href={hrefFor.add("paste")}>Paste text</a>
          <a href={hrefFor.add("file")}>Upload a file</a>
          <a href={hrefFor.bring()}>From Kindle, Kobo and others</a>
          <a href={hrefFor.books()}>Find a free book</a>
          <a href={hrefFor.following()}>Follow a blog or newsletter</a>
        </div>
      </div>
    </section>
  );
}
export const Welcome = () => <><WelcomeCard /><StarterShelf /></>;

/** An empty Home: the setup questions first for someone new, then how to add something. Its feed already shows the short reads. */
export function HomeWelcome({ asked }: { asked: boolean }) {
  if (asked) return <WelcomeCard />;
  return (
    <section className="welcome">
      <div>
        <h2>Let’s make reading easier</h2>
        <p>Four quick questions, and Paperdesk fits how you read.</p>
        <div className="library-actions">
          <a className="btn primary" href={hrefFor.setup()}>Get started</a>
          <a className="btn" href={hrefFor.add()}><Icon name="plus" />Add something to read</a>
        </div>
      </div>
    </section>
  );
}

/** For someone who already has a library: one line about the setup questions, which goes for good when it is closed. */
export function SetupLine() {
  async function close(button: HTMLElement) {
    // The line goes once this is saved, so the keyboard moves on to what comes after it.
    button.closest("main")?.querySelector<HTMLElement>(".today a, .compose-trigger")?.focus();
    toast("You’ll find it in Settings, under Reading");
    await saveSettings({ setupAt: Date.now() });
  }
  return (
    <div className="setup-line">
      <a href={hrefFor.setup()}><Icon name="ways" /><span>Four quick questions, and Paperdesk fits how you read</span><Icon name="chevron" /></a>
      <button type="button" className="btn ghost icon" aria-label="Don’t show this again" onClick={(e) => void close(e.currentTarget)}><Icon name="x" /></button>
    </div>
  );
}

export function PickUp({ docs, notes }: { docs: Doc[]; notes: Note[] }) {
  const reading = docs.reduce<Doc | undefined>((last, d) =>
    statusOf(d) === "reading" && (!last || d.openedAt > last.openedAt) ? d : last, undefined);
  const note = notes.reduce<Note | undefined>((last, n) =>
    !n.docId && !n.deleted && (!last || n.updatedAt > last.updatedAt) ? n : last, undefined);
  if (!reading && !note) return null;
  return (
    <section className="pick-up" aria-label="Pick up where you left off">
      {reading && <a href={hrefFor.read(reading.id)}>
        <Icon name="book" /><span><small>Continue reading · {Math.round(reading.progress * 100)}%</small><span lang={otherLang(reading.lang)}>{reading.title}</span></span><Icon name="chevron" />
      </a>}
      {note && <a className="last-note" href={hrefFor.notes(note.id)}>
        <Icon name="note" /><span><small>Last note</small>{note.title || "Untitled note"}</span><Icon name="chevron" />
      </a>}
    </section>
  );
}
