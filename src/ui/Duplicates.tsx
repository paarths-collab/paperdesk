// Doubles in the library, side by side. The person keeps one; the others go to Trash, and come back with Undo.
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Progress } from "../lib/import";
import type { Group, Traces, Why } from "../lib/duplicates";
import type { Doc } from "../lib/types";
import { pathLabel } from "../lib/folders";
import { genreColor } from "../lib/palette";
import { Cover, StatusPill } from "./Cover";
import { findGroups, keep, listKept, pairKey, removeDoc, removeKept, restoreFromTrash, saidTraces, tracesOf, wasStopped } from "./deps";
import { readingTime } from "./draft-logic";
import { messageFor } from "./errors";
import { useFolders } from "./Folders";
import { Icon } from "./icons";
import { kindLabel } from "./library-logic";
import { hrefFor } from "./router";
import { toast } from "./toast";
import "./duplicates.css";

/** Pairs the person said are two different things. */
const NOT = "not-doubles";
const REASON: Record<Why, string> = { same: "The same file or link", title: "The same title and author", text: "Nearly the same text" };

interface One { doc: Doc; traces: Traces }
interface Shown { key: string; why: Why; items: One[]; best: string; because: string }

const total = (t: Traces) => t.highlights + (t.words ?? 0) + t.notes + t.cards + t.tasks;
/** The one with more in it, and why. Nothing when they are alike. */
function richer(items: One[]): { best: string; because: string } {
  const ways: [(o: One) => number, string][] = [
    [(o) => total(o.traces), "It has more of your highlights and notes."],
    [(o) => (o.doc.done ? 1 : Math.round(o.doc.progress * 100) / 100), "You read further in this one."],
    [(o) => (o.doc.previewOnly ? 0 : 1), "This one has the whole text."],
    [(o) => Math.round(Math.log(o.doc.words + 1) * 20), "It has more text."],
  ];
  for (const [value, because] of ways) {
    const [a, b] = [...items].sort((x, y) => value(y) - value(x));
    if (value(a) > value(b)) return { best: a.doc.id, because };
  }
  return { best: "", because: "" };
}
async function shownOf(g: Group): Promise<Shown> {
  const items = await Promise.all(g.docs.map(async (doc) => ({ doc, traces: await tracesOf(doc.id) }))), { best, because } = richer(items);
  return { key: g.docs.map((d) => d.id).sort().join(" "), why: g.why, items: items.sort((a, b) => Number(b.doc.id === best) - Number(a.doc.id === best) || a.doc.addedAt - b.doc.addedAt), best, because };
}

const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const names = (items: One[]) => (items.length === 1 ? "The other one is" : `The other ${items.length} are`);

/** What goes to Trash along with the others. */
const losing = (lost: One[], others: number) => (lost.length > 1 ? "The others have highlights or notes too. Those go to Trash with them."
  : `${others > 1 ? "One of the others" : "The other one"} has ${saidTraces(lost[0].traces)}. That goes to Trash with it.`);

type Done = { text: string; undo: () => Promise<unknown> };

/** One group: which to keep, whether these are doubles at all, and a way back from either. */
function DoubleGroup({ g, place, onSettled }: { g: Shown; place: (d: Doc) => string; onSettled: (settled: boolean) => void }) {
  const [asking, setAsking] = useState<string | null>(null), [done, setDone] = useState<Done | null>(null);
  const box = useRef<HTMLElement>(null), next = useRef(""), busy = useRef(false), key = useId(), settle = useRef(onSettled);
  settle.current = onSettled;
  useEffect(() => settle.current(!!done), [done]);
  // The pressed button is gone afterwards: the keyboard goes on at what took its place.
  useEffect(() => { if (next.current) box.current?.querySelector<HTMLElement>(next.current)?.focus(); next.current = ""; }, [asking, done]);
  const step = (to: string, change: () => void) => { next.current = to; change(); };
  async function run(work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try { await work(); } catch (e) { toast(messageFor(e), true); } finally { busy.current = false; }
  }
  const settled = (text: string, undo: Done["undo"]) => step(".btn", () => { setAsking(null); setDone({ text, undo }); });
  const others = (id: string) => g.items.filter((o) => o.doc.id !== id);
  const keepOne = (id: string) => run(async () => {
    const gone = others(id);
    for (const o of gone) await removeDoc(o.doc.id);
    settled(`You kept “${g.items.find((o) => o.doc.id === id)!.doc.title}”. ${names(gone)} in Trash.`, async () => { for (const o of gone) await restoreFromTrash("docs", o.doc.id); });
  });
  const pressKeep = (id: string) => (others(id).some((o) => total(o.traces)) ? step(".double-ask .btn", () => setAsking(id)) : void keepOne(id));
  const apart = () => run(async () => {
    const ids = g.items.map((o) => o.doc.id), kept: string[] = [];
    for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) kept.push((await keep("", NOT, pairKey(a, b), 1)).id);
    settled(`${ids.length === 2 ? "Both" : "All"} stay. You won’t be asked about these again.`, async () => { for (const id of kept) await removeKept(id); });
  });

  if (done) return (
    <section className="card panel double-done" ref={box} aria-label="Done">
      <p id={key}><Icon name="check" />{done.text}</p>
      <button type="button" className="btn" aria-describedby={key} onClick={() => run(async () => { await done.undo(); step(`#${key}0`, () => setDone(null)); })}><Icon name="undo" />Undo</button>
    </section>
  );
  return (
    <section className="card panel double-group" ref={box} aria-label={`${REASON[g.why]}: ${g.items[0].doc.title}`}>
      <p className="double-why">{REASON[g.why]}</p>
      <div className="double-items">
        {g.items.map(({ doc: d, traces }, i) => {
          const has = saidTraces(traces), lost = others(d.id).filter((o) => total(o.traces));
          return (
            <article key={d.id} className="double-item" aria-label={d.title} style={{ "--c": genreColor(d.genre) } as CSSProperties}>
              <div className="double-head">
                <Cover d={d} />
                <div>
                  <h2>{d.title}</h2>
                  <p className="muted">{[d.author, d.siteName].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              <ul>
                <li>{kindLabel(d.kind)}, {readingTime(d.words)}</li>
                <li><StatusPill d={d} /></li>
                <li>{has || "No highlights or notes"}</li>
                <li>Added {date(d.addedAt)}{place(d) && ` in ${place(d)}`}</li>
              </ul>
              {g.best === d.id && <p className="double-best"><b>Suggested.</b> {g.because}</p>}
              {asking === d.id ? (
                <div className="double-ask" role="group" aria-label="Keep this one?">
                  <p id={key}>{losing(lost, g.items.length - 1)}</p>
                  <button type="button" className="btn primary" aria-describedby={key} onClick={() => void keepOne(d.id)}>Keep this one anyway</button>
                  <button type="button" className="btn" onClick={() => step(`#${key}${i}`, () => setAsking(null))}>Cancel</button>
                </div>
              ) : (
                <div className="double-does">
                  <button type="button" id={`${key}${i}`} className={`btn${g.best === d.id ? " primary" : ""}`} aria-label={`Keep this one: ${d.title}, added ${date(d.addedAt)}`} onClick={() => pressKeep(d.id)}>Keep this one</button>
                  <a className="btn ghost" href={hrefFor.read(d.id)} aria-label={`Open ${d.title}, added ${date(d.addedAt)}`}>Open</a>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <button type="button" className="btn ghost double-not" onClick={() => void apart()}>These are different things. Keep {g.items.length === 2 ? "both" : "all"}.</button>
    </section>
  );
}

export default function Duplicates() {
  const [groups, setGroups] = useState<Shown[] | null>(null), [now, setNow] = useState<Progress | null>(null), [error, setError] = useState("");
  const [settled, setSettled] = useState<string[]>([]), open = (groups?.length ?? 0) - settled.length;
  const { tree } = useFolders();
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      const not = new Set((await listKept("", NOT)).map((k) => k.key));
      const found = await findGroups(not, { onProgress: setNow, signal: stop.signal });
      const shown = await Promise.all(found.map(shownOf));
      if (!stop.signal.aborted) setGroups(shown);
    })().catch((e) => { if (!wasStopped(e)) setError(messageFor(e)); });
    return () => stop.abort();
  }, []);
  return (
    <main className="wrap page doubles">
      <h1>Doubles</h1>
      <p className="lead" role="status">
        {error ? error : !groups ? <>Looking through your library…{now && <span aria-hidden="true"> {now.text}</span>}</>
          : !groups.length ? "Nothing is in your library twice."
          : !open ? "That was all of them."
          : `${open === 1 ? "One thing seems" : `${open} things seem`} to be in your library more than once. Keep the one you want. The others go to Trash, where you can get them back.`}
      </p>
      {groups?.map((g) => <DoubleGroup key={g.key} g={g} place={(d) => (d.folderId && tree.byId.has(d.folderId) ? pathLabel(tree, d.folderId) : "")}
        onSettled={(is) => setSettled((l) => (l.includes(g.key) === is ? l : is ? [...l, g.key] : l.filter((k) => k !== g.key)))} />)}
      <p><a className="btn" href={hrefFor.library()}><Icon name="back" />Back to the library</a></p>
    </main>
  );
}
