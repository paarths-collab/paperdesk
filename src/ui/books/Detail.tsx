// One book: what it is, its rights, and the one button that brings it in.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { AskError } from "../../lib/feeds/server";
import { toReader } from "./search";
import { loadCatalogue, sameOrigin } from "../../lib/opds/client";
import { US_ONLY, type Source } from "../../lib/opds/catalogues";
import { choose, type Entry, type Get } from "../../lib/opds/parse";
import { wasStopped } from "../deps";
import { fileSize } from "../draft-logic";
import { Icon } from "../icons";
import { hrefFor, navigate } from "../router";
import { BookCover } from "./Cover";
import { addBook, fetchBook, type Saved } from "./get";

export interface Picked { entry: Entry; source: Source }

/** Where the person can get it themselves when Paperdesk can't. */
const BY_HAND = new Set(["no-contact", "too-big", "page", "other", "not-public", "blocked"]);

export function Detail({ picked, onBack }: { picked: Picked; onBack: () => void }) {
  const { source } = picked;
  const [entry, setEntry] = useState(picked.entry);
  const [loading, setLoading] = useState(!picked.entry.gets.some((g) => g.href) && !!picked.entry.href);
  const [work, setWork] = useState("");
  const [problem, setProblem] = useState<{ text: string; byHand: boolean } | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const stop = useRef<AbortController | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { head.current?.focus(); return () => stop.current?.abort(); }, []);

  const fail = (e: unknown) => setProblem({ text: toReader(e), byHand: e instanceof AskError && BY_HAND.has(e.code) });
  // A list gives little: the book's own record has the files.
  useEffect(() => {
    if (!loading) return;
    const c = new AbortController();
    loadCatalogue(picked.entry.href, c.signal, picked.entry.at).then((found) => {
      const full = found.entries.find((e) => e.type === "book");
      if (full) setEntry({ ...picked.entry, ...full, title: full.title || picked.entry.title, authors: full.authors.length ? full.authors : picked.entry.authors, page: full.page || picked.entry.page });
    }, (e) => { if (!c.signal.aborted) fail(e); }).finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { file: best, plain, elsewhere } = choose(entry);
  // A cover is fetched without being asked for, so only from the address its catalogue is at.
  const at = entry.at ?? entry.href;
  const cover = entry.cover.startsWith("data:") || sameOrigin(entry.cover, at) || (!!source.covers && sameOrigin(entry.cover, source.covers)) ? entry.cover : "";
  const page = entry.page || (elsewhere?.type === "text/html" ? elsewhere.href : "");
  const from = { name: source.name, page: entry.page, rights: entry.rights };

  async function run(task: (signal: AbortSignal) => Promise<Saved>) {
    const c = (stop.current = new AbortController());
    setProblem(null);
    setWork("Fetching the book…");
    try { setSaved(await task(c.signal)); }
    catch (e) { if (wasStopped(e) || c.signal.aborted) setProblem({ text: "Stopped. Nothing was added.", byHand: false }); else fail(e); }
    finally { setWork(""); }
  }
  const get = (g: Get) => run((signal) => fetchBook(entry, g, from, {
    signal, onStep: setWork,
    onProgress: ({ done, total }) => setWork(`Fetching the book: ${fileSize(done)}${total ? ` of ${fileSize(total)}` : ""}`),
  }));
  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void run((signal) => addBook(f, from, signal, setWork));
  };
  const usOnly = source.id === "gutenberg" || source.id === "standard";

  return (
    <article className="bk-detail" aria-busy={loading || !!work}>
      <button type="button" className="btn ghost" onClick={onBack}><Icon name="back" />Back</button>
      <div className="bk-top">
        <BookCover src={cover} from={at} />
        <div>
          <h2 ref={head} tabIndex={-1} dir="auto" lang={entry.language || undefined}>{entry.title}</h2>
          {entry.authors.length > 0 && <p className="muted" dir="auto">{entry.authors.join(", ")}</p>}
          <p className="muted">{source.name}</p>
        </div>
      </div>
      {loading && <p className="muted" role="status">Looking the book up…</p>}
      {!loading && !saved && (
        <div className="bk-acts">
          {best && <button type="button" className="btn primary" disabled={!!work} onClick={() => void get(best)}><Icon name="plus" />Add to library{best.length > 4_500_000 ? ` (${fileSize(best.length)})` : ""}</button>}
          {plain && best && (best.length > 4_500_000 || !best.length) && <button type="button" className="btn" disabled={!!work} onClick={() => void get(plain)}>Without pictures</button>}
          {work && <button type="button" className="btn" onClick={() => stop.current?.abort()}>Stop</button>}
          {!best && page && <a className="btn primary" href={page} target="_blank" rel="noopener noreferrer"><Icon name="external" />Open on their site</a>}
        </div>
      )}
      {!loading && !best && elsewhere && <p className="note">This one is borrowed or bought on their site.</p>}
      {!loading && !best && !page && !problem && <p className="note">There is no file here that Paperdesk can read.</p>}
      {usOnly && best && !saved && <p className="note">{US_ONLY}</p>}
      <p role="status" className="note">{work}</p>
      {problem && (
        <div className="bk-problem" role="alert">
          <p>{problem.text}</p>
          {problem.byHand && (
            <div className="bk-acts">
              {page && <a className="btn" href={page} target="_blank" rel="noopener noreferrer"><Icon name="external" />Open the book’s page</a>}
              <button type="button" className="btn" onClick={() => file.current?.click()}><Icon name="upload" />Choose the downloaded file here</button>
            </div>
          )}
        </div>
      )}
      <input ref={file} type="file" accept=".epub,.pdf,application/epub+zip,application/pdf" hidden onChange={chosen} aria-label="Downloaded book" />
      {saved && (
        <div className="bk-acts" role="status">
          <span>{saved.already ? "It is in your library already." : "Added to your library."}</span>
          <button type="button" className="btn primary" onClick={() => navigate(hrefFor.read(saved.id))}>Read it</button>
        </div>
      )}
      {entry.summary && <p className="bk-about" dir="auto" lang={entry.language || undefined}>{entry.summary}</p>}
      {entry.rights && <p className="note">Rights: {entry.rights}</p>}
      {page && best && <p className="note"><a href={page} target="_blank" rel="noopener noreferrer">Its page on their site</a></p>}
    </article>
  );
}
