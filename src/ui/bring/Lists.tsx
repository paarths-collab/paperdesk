// "#/bring?page=lists": saved links, reading lists and papers. What a file holds is shown before anything is saved,
// links come without their text, and the whole import can be taken back.
import { useEffect, useRef, useState, type DragEvent } from "react";
import { readLists } from "../../lib/bring/lists/detect";
import { BOOK_KIND, lastListImport, planList, saveList, undoListImport, type Added, type Choice, type Plan } from "../../lib/bring/lists/store";
import { LIST_NAMES, type ReadBook } from "../../lib/bring/lists/types";
import { wasStopped } from "../../lib/import/steps";
import { listDocs } from "../../lib/repo";
import { listKept } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import type { Doc } from "../../lib/types";
import { ShowMore } from "../common";
import { Icon } from "../icons";
import { LaterBar } from "../later/LaterBar";
import { hrefFor } from "../router";
import { droppedFiles } from "./Drop";

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en-GB")} ${count === 1 ? one : many}`;
interface Shown { plan: Plan; choice: Choice; include: boolean }

function Preview({ shown, onChange }: { shown: Shown; onChange: (s: Shown) => void }) {
  const { plan, choice } = shown, name = LIST_NAMES[plan.read.source];
  const folders = [...plan.folders].sort(([a], [b]) => a.localeCompare(b));
  const links = plan.fresh.filter((f) => choice.wanted.has(f.item.folder.join(" / "))).length;
  const unread = plan.read.source === "goodreads";
  return (
    <div className="lists-found">
      <label className="lists-check"><input type="checkbox" checked={shown.include} onChange={(e) => onChange({ ...shown, include: e.target.checked })} /><b>{name}</b></label>
      <p>
        {unread ? n(plan.books.length, "new book") : n(links, "new link")}
        {plan.tags > 0 && `, ${n(plan.tags, "tag")}`}{plan.marks > 0 && `, ${n(plan.marks, "highlight")}`}.
        {plan.here > 0 && ` ${plan.here.toLocaleString("en-GB")} here already.`}
        {plan.twice > 0 && ` ${plan.twice.toLocaleString("en-GB")} twice in the file, taken once.`}
        {plan.trashed > 0 && ` ${plan.trashed.toLocaleString("en-GB")} stay in Trash, where you put them.`}
      </p>
      {[...plan.read.skipped].map(([why, count]) => <p className="muted small" key={why}>Left out: {n(count, "entry", "entries")}, {why}.</p>)}
      {plan.read.notes.map((note) => <p className="muted small" key={note}>{note}</p>)}
      {shown.include && plan.fresh.length > 0 && <>
        <fieldset>
          <legend>Where they go</legend>
          <label className="lists-check"><input type="radio" name={`mode-${plan.read.source}`} checked={choice.mode === "one"} onChange={() => onChange({ ...shown, choice: { ...choice, mode: "one" } })} />A folder called {name}</label>
          <label className="lists-check"><input type="radio" name={`mode-${plan.read.source}`} checked={choice.mode === "keep"} onChange={() => onChange({ ...shown, choice: { ...choice, mode: "keep" } })} />The folders and tags they had</label>
        </fieldset>
        {folders.length > 1 && (
          <details className="adv">
            <summary>Choose folders ({folders.length})</summary>
            <div className="lists-folders">
              {folders.map(([folder, count]) => (
                <label className="lists-check" key={folder}>
                  <input type="checkbox" checked={choice.wanted.has(folder)} onChange={(e) => {
                    const wanted = new Set(choice.wanted);
                    if (e.target.checked) wanted.add(folder); else wanted.delete(folder);
                    onChange({ ...shown, choice: { ...choice, wanted } });
                  }} />
                  <span>{folder || "Not in a folder"} <span className="muted">({count.toLocaleString("en-GB")})</span></span>
                </label>
              ))}
            </div>
          </details>
        )}
      </>}
    </div>
  );
}

const day = (d: string) => (d ? new Date(`${d}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");

function BooksRead() {
  const all = useLive<ReadBook[]>(async () => (await listKept("", BOOK_KIND)).map((k) => k.data as ReadBook).sort((a, b) => b.dateRead.localeCompare(a.dateRead) || a.title.localeCompare(b.title)), [], []);
  const [limit, setLimit] = useState(60);
  if (!all.length) return null;
  const groups = [["Books I’ve read", all.filter((b) => b.shelf === "read")], ["Other Goodreads shelves", all.filter((b) => b.shelf !== "read")]] as const;
  return (
    <>
      {groups.map(([title, books]) => books.length > 0 && (
        <details className="adv" key={title}>
          <summary>{title} ({books.length.toLocaleString("en-GB")}), from Goodreads</summary>
          <ul className="lists-books">
            {books.slice(0, limit).map((b, i) => (
              <li key={i}>
                <b>{b.title}</b>{b.author && ` · ${b.author}`}
                <span className="muted small">{[b.rating ? `${b.rating} of 5 stars` : "", day(b.dateRead), b.shelf === "read" ? "" : b.shelf].filter(Boolean).join(" · ")}</span>
                {b.review && <details className="adv"><summary>Your review</summary><p className="lists-review">{b.review}</p></details>}
              </li>
            ))}
          </ul>
          {books.length > limit && <ShowMore left={books.length - limit} onMore={(everything) => setLimit(everything ? books.length : limit + 100)} />}
        </details>
      ))}
    </>
  );
}

export function Lists() {
  const [shown, setShown] = useState<Shown[]>([]);
  const [troubles, setTroubles] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<Added | null>(null);
  const [said, setSaid] = useState("");
  const [last, setLast] = useState<Awaited<ReturnType<typeof lastListImport>>>(null);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null), pdfs = useRef<HTMLInputElement>(null);
  const stop = useRef<AbortController | null>(null);
  const docs = useLive<Doc[]>(() => listDocs(), [], []);
  const papers = useLive<number>(async () => (await import("../../lib/bring/lists/pdfs")).waitingPapers().then((p) => p.length), [], 0);
  useEffect(() => { void lastListImport().then(setLast, () => {}); }, [done, said]);
  useEffect(() => () => stop.current?.abort(), []);

  const run = async (job: (signal: AbortSignal) => Promise<void>) => {
    if (stop.current) return;
    const control = (stop.current = new AbortController());
    try { await job(control.signal); } catch (e) {
      if (!wasStopped(e)) setTroubles([(e as Error).message || "That didn’t work. Please try again."]);
    }
    stop.current = null;
    setBusy("");
  };

  const take = (files: File[]) => files.length && void run(async (signal) => {
    setDone(null);
    setSaid("");
    setBusy("Reading");
    const read = await readLists(files, { signal, onProgress: (p) => setBusy(p.text) });
    const next: Shown[] = [];
    for (const list of read.lists) {
      const plan = await planList(list);
      next.push({ plan, include: plan.fresh.length + plan.books.length > 0, choice: { mode: "one", wanted: new Set(plan.folders.keys()) } });
    }
    setShown(next);
    setTroubles(read.troubles.length || next.length ? read.troubles : ["Nothing was found there."]);
  });

  const save = () => void run(async (signal) => {
    const total: Added = { links: 0, pages: 0, books: 0, highlights: 0, waiting: 0 };
    // One import at a time can be taken back: the last.
    for (const s of shown.filter((x) => x.include)) {
      const added = await saveList(s.plan, s.choice, (at, of) => setBusy(`Saving ${at.toLocaleString("en-GB")} of ${of.toLocaleString("en-GB")}`), signal);
      for (const key of Object.keys(total) as (keyof Added)[]) total[key] += added[key];
    }
    setShown([]);
    setDone(total);
  });

  const undo = () => void run(async () => {
    setBusy("Undoing");
    const { removed, stayed } = await undoListImport();
    setDone(null);
    setAsking(false);
    setSaid(`The import was undone. ${n(removed, "item")} moved to Trash.${stayed ? ` ${n(stayed, "item")} stayed, because you have opened or written on ${stayed === 1 ? "it" : "them"} since.` : ""}`);
  });

  const addPdfs = (files: File[]) => files.length && void run(async () => {
    setBusy("Reading");
    const { joined, unmatched } = await (await import("../../lib/bring/lists/pdfs")).addPdfs(files, setBusy);
    setSaid([joined.length ? `${n(joined.length, "PDF")} joined to ${joined.length === 1 ? `“${joined[0]}”` : "their papers"}.` : "", unmatched.length ? `No paper was found for ${unmatched.join(", ")}. Open the paper and use “Add the PDF” there.` : ""].filter(Boolean).join(" "));
  });

  const choose = (label: string, ref: typeof input, accept: string | undefined, onFiles: (f: File[]) => void) => (
    <input ref={ref} type="file" multiple hidden accept={accept} aria-label={label} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; onFiles(files); }} />
  );
  const worth = shown.some((s) => s.include && s.plan.fresh.filter((f) => s.choice.wanted.has(f.item.folder.join(" / "))).length + s.plan.books.length > 0);

  return (
    <main className="wrap page bring" onDragOver={(e: DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e: DragEvent) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); void droppedFiles(e.dataTransfer).then(take); }}>
      <h1>Saved links and papers</h1>
      <p className="bring-crumb"><a href={hrefFor.bring()}><Icon name="back" />From another reader</a></p>
      {busy && <p role="status">{busy}… <button type="button" className="btn sm ghost" onClick={() => stop.current?.abort()}>Stop</button></p>}
      {said && <p role="status">{said}</p>}
      {done ? (
        <section>
          <h2>Done</h2>
          <p>
            {[done.links && n(done.links, "link"), done.pages && n(done.pages, "saved page"), done.books && n(done.books, "book"), done.highlights && n(done.highlights, "highlight")].filter(Boolean).join(", ") || "Nothing new"} added.
            {done.waiting > 0 && ` ${n(done.waiting, "highlight")} ${done.waiting === 1 ? "waits" : "wait"} for ${done.waiting === 1 ? "its" : "their"} text.`}
            {done.links > 0 && " A link gets its text when you open it."}
          </p>
          <p className="lists-acts">
            <a className="btn primary" href={hrefFor.library()}>Open the library</a>
            <button type="button" className="btn" disabled={!!busy} onClick={undo}>Undo this import</button>
          </p>
        </section>
      ) : shown.length ? (
        <section>
          <h2>Here is what was found</h2>
          {shown.map((s, i) => <Preview key={s.plan.read.source} shown={s} onChange={(next) => setShown(shown.map((x, j) => (j === i ? next : x)))} />)}
          <p className="lists-acts">
            <button type="button" className="btn primary" disabled={!worth || !!busy} onClick={save}>Bring them in</button>
            <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setShown([])}>Cancel</button>
          </p>
        </section>
      ) : (
        <section>
          <p className="bring-lede">Choose the file you exported from your browser, Pocket, Instapaper, Raindrop, Omnivore, Readwise Reader, Goodreads or Zotero. Zip files can stay zipped. It is read on this device.</p>
          <button type="button" className="btn primary" disabled={!!busy} onClick={() => input.current?.click()}><Icon name="upload" />Choose files</button>
          <p className="muted small">or drop them here</p>
          <details className="adv">
            <summary>Where to find the file</summary>
            <ul>
              <li>Chrome, Edge or Firefox: open the bookmarks manager and choose Export.</li>
              <li>Safari: File, then Export. Only the bookmarks in that file are opened.</li>
              <li>Instapaper: Settings, then Export. Raindrop: Export. Readwise Reader: export your library.</li>
              <li>Goodreads: My Books, then Import and export. Zotero: right-click a collection, then Export.</li>
            </ul>
          </details>
          {papers > 0 && <p><button type="button" className="btn" disabled={!!busy} onClick={() => pdfs.current?.click()}>Add the PDFs for your papers</button></p>}
          <LaterBar docs={docs} />
          <BooksRead />
          {last && (
            <p>{asking
              ? <>{`It moves ${n(last.items, "item")}${last.books ? ` and ${n(last.books, "book")}` : ""} from your ${last.name} import to Trash. What you have opened or written on stays. `}<button type="button" className="btn sm" disabled={!!busy} onClick={undo}>Undo it</button> <button type="button" className="btn sm ghost" onClick={() => setAsking(false)}>Keep it</button></>
              : <button type="button" className="btn sm ghost" onClick={() => setAsking(true)}>Undo your last list import</button>}</p>
          )}
        </section>
      )}
      {!!troubles.length && <div role="alert">{troubles.map((t) => <p key={t}>{t}</p>)}</div>}
      {choose("Choose files of saved links", input, undefined, take)}
      {choose("Choose PDFs of papers", pdfs, "application/pdf,.pdf", addPdfs)}
    </main>
  );
}
