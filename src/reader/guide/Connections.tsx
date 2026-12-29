import { useEffect, useMemo, useState } from "react";
import { conceptKey, mention } from "../../lib/concepts";
import { curriculum, pathProgress } from "../../lib/curriculum";
import { db } from "../../lib/db";
import { matchPassage, usable, type Match } from "../../lib/readingPlan";
import { pathItems, saveReadingPath, useSavedPath } from "../../lib/readingPath";
import { isDue } from "../../lib/recall";
import { listDocs } from "../../lib/repo";
import { listCards } from "../../lib/study";
import type { Doc } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../../ui/router";
import { useMarksHidden } from "../after/hide";
import { openBeside, useWide } from "../beside/open";
import { justRead } from "../passage";
import { useReader } from "../reader";
import { Icon } from "../shared";
import "./Connections.css";

const excerpt = (text: string) => text.length > 240 ? text.slice(0, 237).trimEnd() + "…" : text;

/** Only inspect another item's recent highlights when the reader asks to compare it.
 * No notes, hidden highlights, or unread passages from unfinished books. */
function Compare({ match, passage }: { match: Match; passage: string }) {
  const hidden = useMarksHidden();
  const wide = useWide(), reader = useReader();
  const { doc, terms } = match;
  const keys = terms.map(conceptKey);
  const mark = useLive(async () => {
    if (hidden) return null;
    try {
      const source = await db().docs.get(doc.id);
      if (!source || !usable(source)) return null;
      // (A saved word isn’t a highlight: it is left out before the 60 are counted.)
      const marks = await db().highlights.where("docId").equals(doc.id).reverse().filter((h) => !h.deleted && !h.lookup).limit(60).toArray();
      for (const h of marks) {
        const hit = mention(h.text.slice(0, 1000), keys, doc.lang);
        if (hit) return { id: h.id, snippet: h.text.slice(...hit) };
      }
    } catch { /* The library excerpt can still be useful. */ }
    return null;
  }, [doc.id, hidden, keys.join("|")], null);
  const previous = mark || match.place;
  const here = mention(passage, keys);
  const href = mark ? hrefFor.highlight(doc.id, mark.id) : match.place ? hrefFor.passage(doc.id, match.place) : "";
  return <div className="cx-compare">
    {here && <><small>In this passage</small><blockquote dir="auto">{excerpt(passage.slice(...here))}</blockquote></>}
    {previous && <><a href={href}>{mark ? "Your highlight in " : "Passage from "}<bdi>{doc.title}</bdi></a>
      <blockquote dir="auto">{excerpt(previous.snippet)}</blockquote></>}
    <p>{here && previous ? "Where do these two passages agree, and what would you do differently after reading both?" :
      <>Which idea from <bdi>{doc.title}</bdi> would help you apply what you just read?</>}</p>
    <button type="button" onClick={() => {
      reader.guide?.setOpen(false);
      reader.setSheet(null);
      openBeside({ kind: "item", id: doc.id, h: mark?.id, at: match.place?.offset }, reader.doc);
    }}>{wide ? "Read side by side" : "Open and come back"}</button>
  </div>;
}

function Link({ match, prior, passage }: { match: Match; prior: boolean; passage: string }) {
  const [open, toggle] = useState(false);
  const { doc, reason } = match;
  const place = useMemo(() => prior ? matchPassage(match) : undefined, [match, prior]);
  const href = prior ? (place ? hrefFor.passage(doc.id, place) : hrefFor.read(doc.id)) : hrefFor.read(doc.id, { do: "learning" });
  return <div className="cx-link">
    <a className="cx-target" href={href}>
      <span><b>{prior ? "Revisit " : "Read next · "}<bdi>{doc.title}</bdi></b><small>{reason}</small></span>
      <Icon name="arrow" />
    </a>
    {prior && !!match.terms.length && <>
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>{open ? "Close comparison" : "Compare ideas"}</button>
      {open && <Compare match={{ ...match, place }} passage={passage} />}
    </>}
  </div>;
}

function GuidePath({ docs, source, ids }: { docs: Doc[]; source: Doc; ids: string[] }) {
  const saved = pathItems(useSavedPath(), docs);
  const [busy, setBusy] = useState(false), [error, fail] = useState(false);
  const using = saved.length > 0;
  const items = using ? saved : pathItems(ids, docs);
  if (items.length < 2) return null;
  const { done, percent } = pathProgress(items);
  async function save() {
    setBusy(true);
    try { await saveReadingPath(ids); }
    catch { fail(true); }
    finally { setBusy(false); }
  }
  return <details className="cx-path">
    <summary>{using ? "Saved reading path" : "Suggested reading path"}<small>{done} of {items.length} finished</small></summary>
    <progress aria-label="Reading path progress" value={percent} max={100} />
    <ol>
      {items.map((d) => <li key={d.id}>
        {d.id === source.id ? <b aria-current="step">{d.title} · Here</b> : <a href={hrefFor.read(d.id, { do: "learning" })}>{d.title}</a>}
      </li>)}
    </ol>
    {using ? <a href={hrefFor.home()}>Edit your path on Home</a> : <button type="button" disabled={busy} onClick={() => void save()}>Save path on this device</button>}
    {error && <p role="alert">Couldn’t save this path. Reopen the guide and try again.</p>}
  </details>;
}

/** One library subscription while Focus is visible. Scrolling updates the passage, never the database query. */
export function Connections() {
  const reader = useReader(), { doc, api, attention, progress } = reader;
  const [passage, setPassage] = useState(() => usable(doc) ? justRead(reader, 160)?.text.slice(-1200) ?? "" : "");
  useEffect(() => {
    if (!usable(doc)) return;
    const timer = setTimeout(() => setPassage(justRead({ api, attention }, 160)?.text.slice(-1200) ?? ""), 450);
    return () => clearTimeout(timer);
  }, [api, attention, progress.pct, doc.id, doc.noAi]);
  const library = useLive(async () => {
    if (!usable(doc)) return null;
    try {
      const [docs, cards] = await Promise.all([listDocs(), listCards(doc.id)]);
      const source = docs.find((d) => d.id === doc.id);
      return source && usable(source) ? { source, docs, cards } : null;
    } catch { return null; }
  }, [doc.id, doc.noAi], null);
  const related = useMemo(() => library && curriculum({ ...library.source, goal: doc.goal ?? library.source.goal },
    library.docs, library.cards, Date.now(), { passage }), [library, doc.goal, passage]);
  if (!library || !related || !usable(doc)) return null;
  const previous = related.prior[0], { next } = related;
  const missed = related.missed.filter((c) => isDue(c, Date.now()));
  const more = related.matches.filter((m) => m !== previous && m !== next).slice(0, 4);
  return <section className="rx-group cx-reading" aria-label="Connections in your library">
    <h3>Connections in your library</h3>
    {!!missed.length && <a className="cx-recall" href={hrefFor.practice({ ids: missed.map((c) => c.id).join(",") })}>
      Review {missed.length} missed {missed.length === 1 ? "question" : "questions"}<Icon name="cards" />
    </a>}
    {!previous && !next && <p>No clear connection yet. Set a goal or add another item on this topic.</p>}
    {previous && <Link key={previous.doc.id} match={previous} prior passage={passage} />}
    {next && <Link key={next.doc.id} match={next} prior={false} passage={passage} />}
    {!!more.length && <details><summary>More connections · {more.length}</summary>
      {more.map((m) => <Link key={m.doc.id} match={m} prior={related.prior.includes(m)} passage={passage} />)}
    </details>}
    <GuidePath docs={library.docs} source={doc} ids={related.ids} />
  </section>;
}
