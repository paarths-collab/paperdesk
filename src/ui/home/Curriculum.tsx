import { useMemo, useState } from "react";
import { curriculum, interestsFrom, pathProgress, pathSources } from "../../lib/curriculum";
import { db } from "../../lib/db";
import { PATH_LIMIT, pathItems, saveReadingPath, useSavedPath } from "../../lib/readingPath";
import { finishedReading, matchPassage, usable } from "../../lib/readingPlan";
import { dayStart, isDue } from "../../lib/recall";
import type { Card, Doc } from "../../lib/types";
import { useLive, useUserKey } from "../../lib/useLive";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { inMinutes } from "../../lib/reading";
import { minutesToGo } from "./logic";
import "./curriculum.css";

interface Props {
  docs: Doc[];
  cards: Card[];
  now: number;
  pace: number;
  wide: boolean;
}

/** No profile or free text is stored. For big libraries, defer matching until requested. */
export function Curriculum(props: Props) {
  const user = useUserKey();
  const [open, toggle] = useState(props.wide && props.docs.length <= 300);
  const [visited, mark] = useState(open);
  if (!props.docs.some(usable)) return null;
  return <details className="path-home" open={open} onToggle={(e) => {
    toggle(e.currentTarget.open);
    if (e.currentTarget.open) mark(true);
  }}>
    <summary><Icon name="map" />Reading path<Icon name="chevron" /></summary>
    {visited && <PathEditor key={user} {...props} />}
  </details>;
}

function PathEditor({ docs, cards, now, pace }: Props) {
  const savedIds = useSavedPath();
  const saved = useMemo(() => pathItems(savedIds, docs), [savedIds, docs]);
  const [editing, edit] = useState(false), [focus, choose] = useState("");
  const [input, type] = useState(""), [interest, search] = useState(""), [same, restrict] = useState(false);
  const [draft, change] = useState<string[] | null>(null);
  const [pending, busy] = useState(false), [notice, announce] = useState("");
  const day = dayStart(now);
  const choices = useMemo(() => pathSources(docs, cards, now), [docs, cards, day]);
  const topics = useMemo(() => interestsFrom(choices), [choices]);
  const source = choices.find((d) => d.id === focus) ?? saved[0] ?? choices[0];
  const folder = useLive(async () => {
    if (!source.folderId || !editing) return "";
    const row = await db().folders.get(source.folderId).catch(() => undefined);
    return row && !row.deleted ? row.name : "";
  }, [source.folderId, editing], "");
  const course = useMemo(() => curriculum(source, choices, cards, now, {
    interest, folderOnly: !!source.folderId && same, project: true,
  }), [source, choices, cards, day, interest, same]);
  const existing = saved.length > 0;
  const items = draft ? pathItems(draft, docs) : existing && !editing ? saved : pathItems(course.ids, docs);
  const ids = items.map((item) => item.id);
  const progress = pathProgress(items);
  const prior = course.prior.find((m) => finishedReading(m.doc) && !ids.includes(m.doc.id));
  const passage = useMemo(() => prior && matchPassage(prior), [prior]);
  const due = course.missed.filter((c) => isDue(c, now));
  function customize() {
    edit(true);
    announce("");
    change(ids);
  }
  function reset() {
    edit(false);
    choose(""); search(""); type(""); restrict(false); change(null);
  }
  async function save(order: string[]) {
    busy(true);
    try {
      await saveReadingPath(order);
      reset();
      announce(order.length ? "Path saved on this device. Daily plan will start with your next unfinished item." : "Saved path cleared. Your library is unchanged.");
    } catch { announce("Couldn’t save this path. Check your library and try again."); }
    finally { busy(false); }
  }
  function move(index: number, delta: number) {
    const order = [...ids];
    order.splice(index + delta, 0, ...order.splice(index, 1));
    change(order);
  }
  const candidates = choices.filter((d) => !ids.includes(d.id) && (!same || !source.folderId || d.folderId === source.folderId));
  return <div className="path-main">
    {editing ? <form className="path-controls" onSubmit={(e) => { e.preventDefault(); search(input.trim()); change(null); }}>
      <label>Start from
        <select value={source.id} onChange={(e) => { choose(e.target.value); restrict(false); change(null); }}>
          {choices.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
      </label>
      {source.folderId && <label className="path-check"><input type="checkbox" checked={same} onChange={(e) => { restrict(e.target.checked); change(null); }} />
        Only this folder{folder && <> · <bdi>{folder}</bdi></>}</label>}
      <label>Topic or skill
        <span><input type="search" placeholder="For example, attention" value={input} maxLength={100} onChange={(e) => type(e.target.value)} />
          <button type="submit">Find matches</button></span>
      </label>
      {topics.length > 0 && <div className="path-topics">
        <span>Tags from past reads</span>
        {topics.map(({ tag, count }) => <button key={tag} type="button" aria-pressed={interest === tag}
          onClick={() => { const v = tag === interest ? "" : tag; type(v); search(v); change(null); }}>{tag} · {count}</button>)}
      </div>}
    </form> : null}
    <div className="path-aim">
      <span dir="auto">{source.goal?.trim() || source.title}</span>
      <button type="button" disabled={pending} onClick={() => editing ? reset() : customize()}>{editing ? "Cancel" : existing ? "Edit path" : "Customize"}</button>
    </div>
    {items.length > 0 && <>
      <div className="path-meter">
        <progress aria-label="Reading path progress" value={progress.percent} max={100} />
        <small>{progress.done} of {items.length} finished</small>
      </div>
      <ol aria-label="Reading order">
        {items.map((item, index) => {
          const match = course.matches.find((m) => m.doc.id === item.id);
          const done = finishedReading(item), next = progress.next === item;
          return <li className={next ? "path-active" : ""} key={item.id}>
            <a href={hrefFor.read(item.id, { do: "learning" })}>
              <span className="path-number">{done ? <Icon name="check" /> : index + 1}</span>
              <span><b dir="auto">{item.title}</b>
                <small>{item.id === source.id ? (source.goal ? "Your reading goal" : "Starting point") : match?.reason ?? "Added to your path"}</small>
              </span>
              <small>{done ? "Finished" : next ? "Up next" : item.progress > .02 ? Math.round(item.progress * 100) + "% read" : item.words ? inMinutes(minutesToGo(item, pace)) : "Read"}</small>
            </a>
            {editing && <div className="path-order">
              <button type="button" disabled={!index} aria-label={"Move earlier · " + item.title} title="Move earlier" onClick={() => move(index, -1)}><Icon name="move-up" /></button>
              <button type="button" disabled={index === items.length - 1} aria-label={"Move later · " + item.title} title="Move later" onClick={() => move(index, 1)}><Icon name="move-down" /></button>
              <button type="button" aria-label={"Remove · " + item.title} title="Remove from path" onClick={() => change(ids.filter((id) => id !== item.id))}><Icon name="x" /></button>
            </div>}
          </li>;
        })}
      </ol>
    </>}
    {editing && items.length < PATH_LIMIT && !!candidates.length && <select className="path-add" aria-label="Add to path" value="" onChange={(e) => change([...ids, e.target.value])}>
      <option disabled value="">Add another item…</option>
      {candidates.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
    </select>}
    {(!existing || editing) && items.length < 2 && <p>{interest ? "No further matches for this topic." : "Try a topic or add another item to build a sequence."} <a href={hrefFor.add()}>Add reading</a></p>}
    {!!items.length && !progress.next && <p>Path complete. <a href={hrefFor.read(items.at(-1)!.id, { do: "report" })}>See what changed</a></p>}
    {prior && <a className="path-extra" href={passage ? hrefFor.passage(prior.doc.id, passage) : hrefFor.read(prior.doc.id)}>
      <Icon name="history" /><span>Revisit <bdi>{prior.doc.title}</bdi><small>{prior.reason}</small></span></a>}
    {!!due.length && <a className="path-extra" href={hrefFor.practice({ ids: due.map((c) => c.id).join(",") })}>
      <Icon name="cards" />Review {due.length} missed {due.length === 1 ? "question" : "questions"} first</a>}
    <div className="path-footer">
      {(editing || (!existing && items.length >= 2)) && <button type="button" disabled={pending || items.length < 2} onClick={() => void save(ids)}>{existing ? "Update path" : "Save path"}</button>}
      {editing && existing && <button type="button" disabled={pending} onClick={() => void save([])}>Clear saved path</button>}
      {existing && !editing && <small>Saved on this device</small>}
      {!existing && items.length >= 2 && <small>Save to use this order in your daily plan.</small>}
    </div>
    {notice && <p role="status">{notice}</p>}
  </div>;
}
