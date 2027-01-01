// "#/bring": books, highlights and notes from other readers. A guide asks one thing at a time, one area takes any
// of their files, and nothing is saved before it has been shown. Everything is read on this device.
import { useEffect, useRef, useState, type DragEvent } from "react";
import { readFiles, readPasted, type Sorted } from "../../lib/bring/detect";
import { joinBooks, keyOf, mergeMarks } from "../../lib/bring/match";
import { planBooks, saveBooks, saveWords, type Saved } from "../../lib/bring/save";
import { lastImportSaid, undoImport, type Undone } from "../../lib/bring/undo";
import { emptyRead, type BookIn, type Read, type Source } from "../../lib/bring/types";
import { wasStopped } from "../../lib/import/steps";
import { getDoc } from "../../lib/repo";
import type { Doc } from "../../lib/types";
import { addFiles, handOver } from "../file-queue";
import { Icon } from "../icons";
import { hrefFor, navigate, useRoute } from "../router";
import { toast } from "../toast";
import { Done } from "./Done";
import { Drop, droppedFiles } from "./Drop";
import { FROMS, GUIDES, type From, type What } from "./guide";
import { Preview, worth, type Choice } from "./Preview";
import "./bring.css";
import { Lists } from "./Lists";

interface Found { read: Read; files: File[]; choices: Choice[]; words: boolean }
type Last = NonNullable<Awaited<ReturnType<typeof lastImportSaid>>>;

const path = (from?: From, what?: What, way = 0) => {
  const p = new URLSearchParams();
  if (from) p.set("from", from);
  if (what) p.set("what", what);
  if (way) p.set("way", String(way));
  const q = p.toString();
  return hrefFor.bring() + (q ? `?${q}` : "");
};

const times = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;

/** What "Undo your last import" would take away, said before it is pressed. */
function wouldTake({ titles, highlights, words, when }: Last): string {
  const from = titles.length === 1 ? `“${titles[0]}”` : times(titles.length, "book");
  const what = [highlights ? `the ${times(highlights, "highlight")} from ${from}` : titles.length ? `the changes to ${from}` : "", words ? times(words, "word card") : ""].filter(Boolean).join(" and ");
  const day = when ? `, added on ${new Date(when).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : "";
  return `It takes away ${what}${day}. What you have changed or added since stays.`;
}

/** After undoing: what stayed, and why. */
function stayed({ highlights, words, notes, items }: Undone): string[] {
  const kept = [highlights && times(highlights, "highlight"), words && times(words, "word card")].filter(Boolean).join(" and ");
  return [
    "The import was undone.",
    kept && `${kept} stayed, because you have used or changed ${highlights + words === 1 ? "it" : "them"} since.`,
    notes && `${times(notes, "note")} you have changed since stayed as you left ${notes === 1 ? "it" : "them"}.`,
    items.length && `${items.length === 1 ? `“${items[0]}” stays` : `${times(items.length, "book")} stay`} in your library, with what you have added.`,
  ].filter((s): s is string => !!s);
}

/** The books with their plans; titles and ticks the person set before are kept. */
async function plan(books: BookIn[], extra: string[][], before: Choice[] = []): Promise<Choice[]> {
  const was = new Map(before.map((c) => [c.plan.book, c]));
  return (await planBooks(books, extra)).map((p) => {
    const old = was.get(p.book);
    if (old && old.plan.title !== old.plan.book.title) p.title = old.plan.title;
    return { plan: p, include: old ? old.include : worth(p) && (!p.known?.removed || !!p.known.record.undone) };
  });
}

export default function Screen() {
  return useRoute().params.get("page") === "lists" ? <Lists /> : <Bring />;
}

function Bring() {
  const { params } = useRoute();
  const from = FROMS.find((f) => f === params.get("from"));
  const guide = from && GUIDES[from];
  const what = guide?.only ?? (["highlights", "book"] as const).find((w) => w === params.get("what"));
  const ways = (what && guide?.ways[what]) || [];
  const way = Math.min(Math.max(0, Number(params.get("way")) || 0), Math.max(0, ways.length - 1));

  const [busy, setBusy] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [done, setDone] = useState<{ saved: Saved & { words: number; files: number }; docs: Doc[] } | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const [last, setLast] = useState<Last | null>(null);
  const stop = useRef<AbortController | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const step = done ? "done" : found ? "preview" : `${from}|${what}|${way}`;
  const first = useRef(step);

  // A new step starts at its question, for the keyboard and a screen reader too.
  useEffect(() => {
    if (first.current === step) return;
    first.current = "";
    head.current?.focus();
  }, [step]);
  useEffect(() => { void lastImportSaid().then(setLast, () => {}); }, [done]);
  useEffect(() => () => stop.current?.abort(), []);
  // Why nothing came in is said below the drop area: it is brought into view, above the bar at the foot of a phone.
  const trouble = useRef<HTMLDivElement>(null);
  useEffect(() => { if (said.length) trouble.current?.scrollIntoView({ block: "center" }); }, [said]);

  const hint: Source | undefined = guide?.source;

  /** Shows what was read, joined with what is on the screen already. Book files alone go straight in. */
  const show = async ({ read, bookFiles }: Sorted) => {
    setDone(null);
    const troubles = [...read.notes, ...read.skipped.map((s) => s.why)];
    const all = found?.read ?? emptyRead();
    const files = [...(found?.files ?? []), ...bookFiles];
    if (!found && !read.books.length && !read.words.length && bookFiles.length) {
      handOver(bookFiles);
      navigate(hrefFor.add("file"));
      return;
    }
    if (!read.books.length && !read.words.length && !found) {
      setSaid(troubles.length ? troubles : ["No highlights were found there."]);
      return;
    }
    setSaid([]);
    const before = found?.choices ?? [];
    const books = joinBooks([...before.map((c) => c.plan.book), ...read.books]);
    const merged: Read = { books, words: [...all.words, ...read.words], skipped: [...all.skipped, ...read.skipped], notes: [...new Set([...all.notes, ...read.notes])] };
    // Books joined by hand stay joined.
    const extra = books.map((b) => before.find((c) => c.plan.book === b)?.plan.keys ?? []);
    setFound({ read: merged, files, choices: await plan(books, extra, before), words: found?.words ?? true });
  };

  const run = async (label: string, job: (signal: AbortSignal) => Promise<void>) => {
    if (stop.current) return;
    const control = (stop.current = new AbortController());
    setBusy(label);
    try { await job(control.signal); } catch (e) {
      if (!wasStopped(e)) setSaid([(e as Error).message || "That didn’t work. Please try again."]);
    }
    stop.current = null;
    setBusy("");
  };
  const take = (files: File[]) => files.length && void run("Reading", async (signal) => show(await readFiles(files, { hint, signal, onProgress: (p) => setBusy(p.text) })));
  const paste = (html: string, text: string) => void run("Reading", async () => {
    const read = readPasted(html, text, hint);
    await show({ read: typeof read === "string" ? { ...emptyRead(), notes: [`What you pasted ${read}`] } : read, bookFiles: [] });
  });

  const save = () => found && void run("Saving", async () => {
    const chosen = found.choices.filter((c) => c.include && worth(c.plan)).map((c) => c.plan);
    const saved = await saveBooks(chosen, (i) => setBusy(chosen.length > 1 ? `Saving book ${i + 1} of ${chosen.length}` : "Saving"));
    const words = found.words ? await saveWords(found.read.words) : 0;
    if (found.files.length) addFiles(found.files, "");
    const docs = (await Promise.all(saved.docIds.map(getDoc))).filter((d): d is Doc => !!d);
    setFound(null);
    setDone({ saved: { ...saved, words, files: found.files.length }, docs });
  });

  const undo = () => void run("Undoing", async () => {
    const [first, ...more] = stayed(await undoImport());
    setDone(null);
    setLast(null);
    // What stayed, and why, stays on the page to be read.
    if (more.length) setSaid([[first, ...more].join(" ")]);
    else toast(first);
  });

  const change = (choices: Choice[]) => setFound((f) => f && { ...f, choices });
  const join = (at: number, into: number) => found && void run("Joining", async () => {
    const a = found.choices[at].plan, b = found.choices[into].plan;
    const book: BookIn = { ...b.book, author: b.book.author || a.book.author, url: b.book.url || a.book.url, marks: mergeMarks(b.book.marks, a.book.marks).marks };
    const rest = found.choices.filter((_, i) => i !== at);
    const books = rest.map((c) => (c.plan === b ? book : c.plan.book));
    const extras = rest.map((c) => (c.plan === b ? [...b.keys, keyOf(b.book), ...a.keys, keyOf(a.book)] : c.plan.keys));
    const before = rest.map((c) => (c.plan === b ? { plan: { ...b, book }, include: true } : c));
    setFound({ ...found, choices: await plan(books, extras, before) });
  });
  /** The one the library has already. */
  const same = (at: number) => found && void run("Joining", async () => {
    const books = found.choices.map((c) => c.plan.book);
    const extras = found.choices.map((c, i) => (i === at ? [...c.plan.keys, c.plan.maybe!.key] : c.plan.keys));
    setFound({ ...found, choices: await plan(books, extras, found.choices.map((c, i) => (i === at ? { ...c, include: true } : c))) });
  });

  const dropOn = {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      void droppedFiles(e.dataTransfer).then(take);
    },
  };

  const title = (text: string) => <h2 ref={head} tabIndex={-1}>{text}</h2>;
  const drop = <Drop key={from ?? "any"} kobo={from === "kobo" && what === "highlights" && way === 0} pasteOpen={from === "apple" && what === "highlights" && way === 0} busy={!!busy} onFiles={take} onPaste={paste} />;

  return (
    <main className="wrap page bring" {...dropOn}>
      <h1>From another reader</h1>
      {done ? (
        <section>
          {title("Done")}
          <Done saved={done.saved} docs={done.docs} busy={!!busy} onUndo={undo} onMore={() => { setDone(null); navigate(path()); }} />
        </section>
      ) : found ? (
        <section>
          {title("Here is what was found")}
          <Preview choices={found.choices} read={found.read} words={found.words} files={found.files.length} busy={!!busy}
            onInclude={(at, include) => change(found.choices.map((c, i) => (i === at ? { ...c, include } : c)))}
            onRename={(at, t) => change(found.choices.map((c, i) => (i === at ? { ...c, plan: { ...c.plan, title: t } } : c)))}
            onJoin={join} onSame={same} onWords={(words) => setFound({ ...found, words })} onSave={save} onCancel={() => setFound(null)} />
        </section>
      ) : (
        <section>
          {!guide ? (
            <>
              <p className="bring-lede">Your highlights and notes can come over, and books that are really yours as files. Books bought in a shop usually open only in the shop’s own apps, and Paperdesk doesn’t get around that.</p>
              {title("Where do you read?")}
              <ul className="bring-choices">
                {FROMS.map((f) => <li key={f}><a href={path(f)}><span><b>{GUIDES[f].name}</b>{GUIDES[f].about && <small>{GUIDES[f].about}</small>}</span><Icon name="chevron" /></a></li>)}
              </ul>
              <ul className="bring-choices">
                <li><a href={`${hrefFor.bring()}?page=lists`}><span><b>Saved links and papers</b><small>Bookmarks, Pocket, Instapaper, Raindrop, Omnivore, Goodreads, Zotero and more</small></span><Icon name="chevron" /></a></li>
              </ul>
              <h3>Have the file already?</h3>
            </>
          ) : !what ? (
            <>
              <p className="bring-crumb"><a href={path()}><Icon name="back" />{guide.name}</a></p>
              {title("What would you like to bring?")}
              <ul className="bring-choices">
                <li><a href={path(from, "highlights")}><b>My highlights and notes</b><Icon name="chevron" /></a></li>
                <li><a href={path(from, "book")}><b>A book file</b><Icon name="chevron" /></a></li>
              </ul>
            </>
          ) : (
            <>
              <p className="bring-crumb"><a href={guide.only ? path() : path(from)}><Icon name="back" />{guide.name}</a></p>
              {title(ways[way].title)}
              <ol className="bring-steps">{ways[way].steps.map((s) => <li key={s}>{s}</li>)}</ol>
              {ways[way].note && <p className="muted small">{ways[way].note}</p>}
              {ways.length > 1 && (
                <p className="bring-else"><a className="btn sm ghost" href={path(from, what, (way + 1) % ways.length)}>{way + 1 < ways.length ? "I can’t find this" : "Back to the first way"}</a></p>
              )}
            </>
          )}
          {(!guide || what) && drop}
          <p className="muted small">What you choose is read on this device. Nothing is sent anywhere.</p>
          {last && !guide && (
            <div className="bring-undo">
              <button type="button" className="btn sm ghost" disabled={!!busy} aria-describedby="bring-undo-says" onClick={undo}>Undo your last import</button>
              <p id="bring-undo-says" className="muted small">{wouldTake(last)}</p>
            </div>
          )}
        </section>
      )}
      <div role="status" className="bring-busy">{busy && <><span>{busy}…</span>{(busy !== "Saving" && !found) && <button type="button" className="btn sm ghost" onClick={() => stop.current?.abort()}>Stop</button>}</>}</div>
      {said.length > 0 && <div ref={trouble} className="bring-said" role="alert">{said.map((s) => <p key={s}>{s}</p>)}</div>}
    </main>
  );
}
