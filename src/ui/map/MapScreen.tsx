// "#/map": the ideas in what was read and how they hang together. First the biggest, as words; then one idea at a
// time, with what belongs to it, as a picture or as a list of the same.
import { useEffect, useMemo, useState } from "react";
import { askAbout, conceptKey, mention, neighbours, resolve, themes, type Idea } from "../../lib/concepts";
import { askable, editIdea, findIdeas, readMap, updateIndex, type MapData, type Progress } from "../../lib/conceptStore";
import { useAiSettings } from "../../lib/ai";
import { passageWords } from "../../lib/highlightWords";
import { allCards } from "../../lib/study";
import type { Card, Highlight } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { AiBy, AiProblem, problemOf, type Problem } from "../AiTask";
import { Empty, ShowMore } from "../common";
import { hrefFor, navigate, type Route } from "../router";
import { toast } from "../toast";
import { LinkedHere } from "./LinkedHere";
import { passagesOf, type Passage } from "./passages";
import { KIND_NAME, Picture, type Thing } from "./Picture";
import "./map.css";

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
const countsOf = (c: Idea) => [many(c.items.length, "item"), c.highlights.length ? many(c.highlights.length, "highlight") : "", c.notes.length ? many(c.notes.length, "note") : ""].filter(Boolean).join(", ");
const MANY_ITEMS = 12;
/** The ideas gone through to get here, for the way back. */
let trail: { key: string; name: string }[] = [];

export default function MapScreen({ route }: { route: Route }) {
  const data = useLive<MapData | null>(() => readMap(), [], null);
  const [progress, setProgress] = useState<Progress | null>(null), loaded = !!data;
  // What is kept is drawn first; the words of new and changed items are picked out after that.
  useEffect(() => { if (loaded) void updateIndex(setProgress).catch(() => toast("Couldn’t look through all of your library. Reload to try again.", true)); }, [loaded]);
  const asked = route.params.get("c");
  useEffect(() => { if (!asked) trail = []; }, [asked]);

  if (!data) return <main className="wrap page map" aria-busy="true"><h1>Your ideas</h1><p className="muted">Looking at your library…</p></main>;
  const looking = progress && progress.done < progress.of
    ? <p className="muted" role="status">Looking through your library… {progress.done.toLocaleString()} of {progress.of.toLocaleString()}</p> : null;
  if (!asked) return <Overview data={data} looking={looking} />;
  const key = data.graph.ideas.has(asked) ? asked : resolve(asked, data.edits);
  const idea = data.graph.ideas.get(key);
  if (!idea) return (
    <main className="wrap page map"><h1>Your ideas</h1>{looking ?? <Empty title="That idea isn’t on your map">It may have been hidden, or the things it was in are gone. <a href={hrefFor.map()}>See all your ideas</a></Empty>}</main>
  );
  return <IdeaPage key={idea.key} idea={idea} data={data} />;
}

function Overview({ data, looking }: { data: MapData; looking: React.ReactNode }) {
  const list = useMemo(() => themes(data.graph), [data]), [room, setRoom] = useState(12);
  let body;
  if (!data.items.size && !data.notes.length) body = <Empty title="Nothing to map yet">Ideas show up here once you’ve saved a few things to read. <a href={hrefFor.add()}>Add something to read</a></Empty>;
  else if (!list.length) body = looking ? null : <Empty title="No ideas to show yet">An idea appears when two things share it. Give items or highlights a tag{data.items.size > 0 ? ", or find the ideas with AI below" : ""}.</Empty>;
  else body = <>
    <p className="lead">{many(list.length, "idea")} {list.length === 1 ? "runs" : "run"} through what you’ve saved. Choose one to see what belongs to it.</p>
    <ul className="map-themes">
      {list.slice(0, room).map((c) => <li key={c.key}><a href={hrefFor.map({ c: c.key })}><b dir="auto">{c.name}</b><span>{countsOf(c)}</span></a></li>)}
    </ul>
    {list.length > room && <ShowMore left={list.length - room} onMore={(all) => setRoom(all ? list.length : room + 24)} />}
  </>;
  return (
    <main className="wrap page map">
      <h1>Your ideas</h1>
      {looking}
      {body}
      {data.items.size > 0 && <FindWithAi data={data} />}
      {data.graph.hidden.length > 0 && (
        <details>
          <summary>Hidden ideas ({data.graph.hidden.length})</summary>
          <ul className="map-list">{data.graph.hidden.map((h) => <li key={h.key}><div className="row"><span dir="auto">{h.name}</span><button type="button" className="btn" onClick={() => void editIdea(h.key, { hidden: false })}>Show {h.name} again</button></div></li>)}</ul>
        </details>
      )}
    </main>
  );
}

/** The ideas of several items, asked for one after another when the person presses the button. */
function FindWithAi({ data }: { data: MapData }) {
  const ai = useAiSettings(), left = askable(data.items.values(), data.asked), batch = left.slice(0, MANY_ITEMS);
  // Kept here, so that the section stays as the person has it when a run ends, with what went wrong in it.
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<{ done: number; of: number; stop: AbortController } | null>(null), [problem, setProblem] = useState<Problem | null>(null);
  async function go() {
    const stop = new AbortController(), of = batch.length;
    setProblem(null);
    setOpen(true);
    let skipped = 0, done = 0;
    try {
      for (const item of left) {
        if (done === of) break;
        setRun({ done, of, stop });
        const got = await findIdeas(item.id, stop.signal);
        if (stop.signal.aborted) break;
        // One that turns out to have nothing to send gives its turn to the next.
        if (got === "skipped") skipped++; else done++;
      }
      if (!stop.signal.aborted) toast(skipped ? `Done. ${many(skipped, "item")} had nothing that could be sent.` : "Done");
    } catch (e) {
      if (!stop.signal.aborted) setProblem(problemOf(e));
    }
    setRun(null);
  }
  const off = !ai.enabled ? "AI is switched off in Settings." : ai.unknown ? "" : !ai.available ? "AI isn’t set up here, so ideas come from your tags and from words your items share." : "";
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Find more ideas with AI</summary>
      {off ? <p className="muted">{off}</p> : !batch.length && !run ? <p className="muted">The AI has been asked about everything it may see.</p> : <>
        <p className="muted">It reads each item and names its ideas. Items you keep away from AI are left out.</p>
        {run ? <p role="status">Asking about item {Math.min(run.of, run.done + 1)} of {run.of}… <button type="button" className="btn" onClick={() => { run.stop.abort(); setRun(null); }}>Stop</button></p>
          : <button type="button" className="btn" onClick={() => void go()}>Find the ideas in {many(batch.length, "item")}: uses about {many(batch.length, "answer")}</button>}
      </>}
      {problem && <AiProblem error={problem} onRetry={() => void go()} />}
    </details>
  );
}

const narrow = () => !!window.matchMedia?.("(max-width: 720px)").matches || !window.matchMedia;
const VIEW = "reader:mapview";
function useView(): ["list" | "picture", (v: "list" | "picture") => void] {
  const [view, set] = useState<"list" | "picture">(() => {
    let kept: string | null = null;
    try { kept = localStorage.getItem(VIEW); } catch { /* the usual one */ }
    return kept === "list" || kept === "picture" ? kept : narrow() ? "list" : "picture";
  });
  return [view, (v) => { set(v); try { localStorage.setItem(VIEW, v); } catch { /* for this visit only */ } }];
}

/** Highlights that say the most about an idea: those with a note first, then the newest. */
function bestHighlights(data: MapData, idea: Idea): Highlight[] {
  const ids = new Set(idea.highlights);
  return data.highlights.filter((h) => ids.has(h.id)).sort((a, b) => Number(!!b.note) - Number(!!a.note) || b.created - a.created);
}
function cardsAbout(cards: Card[], idea: Idea): Card[] {
  const marked = new Set(idea.highlights), keys = [idea.key, ...idea.also.map((a) => a.key)];
  return cards.filter((c) => !c.suspended && (marked.has(c.highlightId) || !!mention(`${c.front}\n${c.back}\n${c.context}`, keys)));
}
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function IdeaPage({ idea, data }: { idea: Idea; data: MapData }) {
  const [view, setView] = useView();
  const near = neighbours(data.graph, idea), marks = useMemo(() => bestHighlights(data, idea), [data, idea]);
  const items = idea.items.flatMap((id) => data.items.get(id) ?? []).sort((a, b) => Math.max(b.openedAt, b.addedAt) - Math.max(a.openedAt, a.addedAt));
  const notes = data.notes.filter((n) => idea.notes.includes(n.id));
  const cards = useLive(async () => cardsAbout(await allCards(), idea), [idea.key, idea.highlights.join()], [] as Card[]);
  const at = trail.findIndex((t) => t.key === idea.key);
  trail = at >= 0 ? [...trail.slice(0, at), { key: idea.key, name: idea.name }] : [...trail, { key: idea.key, name: idea.name }].slice(-6);
  // An idea found only in what is kept away from AI isn't put into a question: its name came from there.
  const mayAsk = !items.length || items.some((i) => !i.noAi);
  const what = idea.what.find((w) => !data.items.get(w.docId)?.noAi) ?? idea.what[0];

  const things: Thing[] = [
    ...items.map((i): Thing => ({ id: `i:${i.id}`, kind: "item", label: i.title || "Untitled", sub: KIND_NAME.item, href: hrefFor.item(i.id) })),
    ...near.map((c): Thing => ({ id: `c:${c.key}`, kind: "idea", label: c.name, sub: idea.near.get(c.key)!.how || countsOf(c), href: hrefFor.map({ c: c.key }) })),
    ...marks.slice(0, 8).map((h): Thing => ({ id: `h:${h.id}`, kind: "highlight", label: short(passageWords(h), 70), sub: KIND_NAME.highlight, href: hrefFor.highlight(h.docId, h.id), colour: `var(--sw-${h.color})` })),
    ...notes.map((n): Thing => ({ id: `n:${n.id}`, kind: "note", label: n.title || "Untitled note", sub: KIND_NAME.note, href: hrefFor.notes(n.id) })),
  ];

  return (
    <main className="wrap page map">
      <nav aria-label="The way here">
        <ol className="map-crumbs">
          <li><a href={hrefFor.map()}>Your ideas</a></li>
          {trail.slice(0, -1).map((t) => <li key={t.key}><a href={hrefFor.map({ c: t.key })} dir="auto">{t.name}</a></li>)}
          <li aria-current="page" dir="auto">{idea.name}</li>
        </ol>
      </nav>
      <h1 dir="auto">{idea.name}</h1>
      <p className="lead">{countsOf(idea)}</p>
      {what && <div className="map-what"><p dir="auto">{what.text}</p><AiBy by={what.by} /></div>}
      <div className="map-acts">
        {mayAsk && <a className="btn primary" href={hrefFor.explore({ ask: askAbout(idea.name) })}>Ask about this</a>}
        {cards.length > 0 && <a className="btn" href={hrefFor.practice({ ids: cards.slice(0, 40).map((c) => c.id).join(",") })}>Practise this</a>}
        <div className="seg" role="group" aria-label="Show as">
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          <button type="button" aria-pressed={view === "picture"} onClick={() => setView("picture")}>Picture</button>
        </div>
      </div>
      {view === "picture"
        ? <Picture name={idea.name} seed={idea.key} things={things} />
        : <Lists idea={idea} items={items} near={near} marks={marks} notes={notes} cards={cards} data={data} />}
      <Change idea={idea} data={data} />
      <LinkedHere kind="idea" id={idea.key} />
    </main>
  );
}

function Lists({ idea, items, near, marks, notes, cards, data }: { idea: Idea; items: MapData["items"] extends Map<string, infer T> ? T[] : never; near: Idea[]; marks: Highlight[]; notes: MapData["notes"]; cards: Card[]; data: MapData }) {
  const [room, setRoom] = useState(6), [markRoom, setMarkRoom] = useState(8);
  const shown = items.slice(0, room), ids = shown.map((i) => i.id).join();
  const passages = useLive(async () => {
    const out = new Map<string, Passage>();
    for (const i of shown) { const [p] = await passagesOf(i.id, idea, mention).catch(() => []); if (p) out.set(i.id, p); }
    return out;
  }, [ids, idea.key], new Map<string, Passage>());
  return <>
    {items.length > 0 && <section>
      <h2>Where it comes up</h2>
      <ul className="map-list">
        {shown.map((i) => {
          const p = passages.get(i.id);
          return <li key={i.id}><a href={p?.href ?? hrefFor.item(i.id)}><b dir="auto">{i.title || "Untitled"}</b>{p && <q dir="auto">{p.text}</q>}</a></li>;
        })}
      </ul>
      {items.length > room && <ShowMore left={items.length - room} onMore={(all) => setRoom(all ? items.length : room + 20)} />}
    </section>}
    {marks.length > 0 && <section>
      <h2>Your highlights and notes on them</h2>
      <ul className="map-list">
        {marks.slice(0, markRoom).map((h) => <li key={h.id}><a href={hrefFor.highlight(h.docId, h.id)}><q dir="auto">{short(passageWords(h), 220)}</q>{h.note && <span dir="auto">{h.note}</span>} <span>{data.items.get(h.docId)?.title}</span></a></li>)}
      </ul>
      {marks.length > markRoom && <ShowMore left={marks.length - markRoom} onMore={(all) => setMarkRoom(all ? marks.length : markRoom + 30)} />}
    </section>}
    {notes.length > 0 && <section>
      <h2>Your notes</h2>
      <ul className="map-list">{notes.map((n) => <li key={n.id}><a href={hrefFor.notes(n.id)} dir="auto">{n.title || "Untitled note"}</a></li>)}</ul>
    </section>}
    {near.length > 0 && <section>
      <h2>Close to it</h2>
      <ul className="map-list">
        {near.slice(0, 20).map((c) => <li key={c.key}><a href={hrefFor.map({ c: c.key })}><b dir="auto">{c.name}</b><span>{[idea.near.get(c.key)!.how, countsOf(c)].filter(Boolean).join(" · ")}</span></a></li>)}
      </ul>
    </section>}
    {cards.length > 0 && <section>
      <h2>Flashcards about it</h2>
      <ul className="map-list">{cards.slice(0, 8).map((c) => <li key={c.id}><span dir="auto">{short(c.front.replace(/[{}]/g, ""), 160)}</span></li>)}</ul>
      {cards.length > 8 && <p className="muted">And {many(cards.length - 8, "more")}.</p>}
    </section>}
  </>;
}

/** Rename, join, separate or hide. What is chosen here goes to the person's other devices. */
function Change({ idea, data }: { idea: Idea; data: MapData }) {
  const [name, setName] = useState(idea.name), [into, setInto] = useState(""), [twin, setTwin] = useState<Idea | null>(null);
  const others = useMemo(() => [...data.graph.ideas.values()].filter((c) => c.key !== idea.key).sort((a, b) => a.name.localeCompare(b.name)), [data, idea.key]);
  const failed = () => toast("Couldn’t save that. Try again.", true);
  const save = (next: string) => { setTwin(null); void editIdea(idea.key, { name: next }).then(() => toast("Renamed"), failed); };
  const rename = () => {
    const next = name.trim(), key = conceptKey(next);
    if (!next || next === idea.name) return;
    // Another idea goes by that name: two that look alike would stand on the map.
    const other = key ? others.find((c) => c.key === resolve(key, data.edits) || conceptKey(c.name) === key) : undefined;
    if (other) setTwin(other); else save(next);
  };
  const join = (to: Idea | undefined) => {
    if (!to) return;
    void editIdea(idea.key, { into: to.key }).then(() => {
      toast(`Joined with ${to.name}`, false, { label: "Undo", run: () => void editIdea(idea.key, { into: "" }).catch(failed) });
      navigate(hrefFor.map({ c: to.key }));
    }, failed);
  };
  // Where joins went in a circle, this one is joined to another too: that is undone first, or nothing would come apart.
  const separate = async (key: string) => {
    if (data.edits.get(idea.key)?.into) await editIdea(idea.key, { into: "" });
    await editIdea(key, { into: "" });
  };
  const hide = () => void editIdea(idea.key, { hidden: true }).then(() => {
    toast(`${idea.name} is hidden`, false, { label: "Undo", run: () => void editIdea(idea.key, { hidden: false }).catch(failed) });
    navigate(hrefFor.map());
  }, failed);
  return (
    <details>
      <summary>Change this idea</summary>
      <form className="row" onSubmit={(e) => { e.preventDefault(); rename(); }}>
        <label className="field">Name<input value={name} maxLength={80} dir="auto" onChange={(e) => { setName(e.target.value); setTwin(null); }} /></label>
        <button type="submit" className="btn" disabled={!name.trim() || name.trim() === idea.name}>Rename</button>
      </form>
      {twin && (
        <div className="row map-twin">
          <p role="status">There is already an idea with that name: <span dir="auto">{twin.name}</span>.</p>
          <button type="button" className="btn" onClick={() => join(twin)}>Join them</button>
          <button type="button" className="btn" onClick={() => save(name.trim())}>Rename anyway</button>
        </div>
      )}
      {others.length > 0 && (
        <div className="row">
          <label className="field">The same as<select value={into} onChange={(e) => setInto(e.target.value)}><option value="">Choose an idea</option>{others.slice(0, 500).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <button type="button" className="btn" disabled={!into} onClick={() => join(others.find((c) => c.key === into))}>Join them</button>
        </div>
      )}
      {idea.also.map((a) => <div className="row" key={a.key}><span dir="auto">Also counts “{a.name}”.</span><button type="button" className="btn" onClick={() => void separate(a.key).catch(failed)}>Separate it</button></div>)}
      <div className="row"><button type="button" className="btn" onClick={hide}>Hide this idea</button></div>
    </details>
  );
}
