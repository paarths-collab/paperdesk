// Before anything is typed: the last searches, and ways to look around the library.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { findOverview, type Overview, type Scope, type Shelfmark } from "../../lib/find";
import { genreColor } from "../../lib/palette";
import { Icon } from "../icons";
import { statusOf } from "../library-logic";
import { hrefFor } from "../router";
import { linkTo } from "./address";
import { ItemLine } from "./bits";
import { JUMP_KEY, openJump } from "./QuickKey";
import { clearRecent, recentSearches, removeRecent } from "./recent";

/** Shown of each list until more are asked for. */
const FEW = 8, READING = 3;
let last: Overview | null = null; // so that coming back shows the same page at once

export function Browse({ onGone }: { onGone: () => void }) {
  const [all, setAll] = useState(last), [recent, setRecent] = useState(recentSearches), [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    findOverview().then((o) => { last = o; if (live) setAll(o); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  const forget = (list: string[]) => { setRecent(list); onGone(); }; // the button that was pressed is gone
  if (failed && !all) return <p className="xp-wait" role="alert">Your library couldn’t be opened here. Reload the page to try again.</p>;
  if (all && !all.items && !recent.length) return <div className="empty"><b>Nothing to search yet</b>What you save, highlight and note can be found here. <a href={hrefFor.add()}>Add something to read</a> · <a href={hrefFor.books()}>Find a free book</a></div>;
  const reading = all?.reading.filter((d) => statusOf(d) === "reading").slice(0, READING) ?? [];
  return <>
    {recent.length > 0 && (
      <section className="xp-group" aria-labelledby="xp-recent">
        <h2 id="xp-recent">Recent searches <small>only on this device</small><button type="button" className="xp-clear" onClick={() => { clearRecent(); forget([]); }}>Clear all</button></h2>
        <ul className="xp-chips">
          {recent.map((q) => (
            <li key={q} className="xp-recent">
              <a className="chip" data-hit href={linkTo({ q })}><Icon name="history" /><span dir="auto">{q}</span></a>
              <button type="button" aria-label={`Forget “${q}”`} title="Forget" onClick={() => forget(removeRecent(q))}><Icon name="x" /></button>
            </li>
          ))}
        </ul>
      </section>
    )}
    {reading.length > 0 && (
      <section className="xp-group" aria-labelledby="xp-reading">
        <h2 id="xp-reading">Continue reading</h2>
        <ul>{reading.map((d) => <li key={d.id}><a className="xp-row" data-hit href={hrefFor.read(d.id)}><ItemLine d={d} /></a></li>)}</ul>
      </section>
    )}
    {all && <>
      <Marks title="Genres" marks={all.genres} to={(genre) => ({ genre })} dot={(name) => <span className="xp-dot" style={{ "--c": genreColor(name) } as CSSProperties} />} />
      <Marks title="Tags" marks={all.tags} to={(tag) => ({ tag })} />
      <Marks title="Authors" marks={all.authors} to={(author) => ({ author })} />
      <p className="ask-do"><a className="btn" data-hit href={hrefFor.explore({ ask: "" })}><Icon name="sparkles" />Ask your library</a></p>
      <p><a className="btn" data-hit href={hrefFor.map()}><Icon name="map" />Your ideas as a map</a></p>
      <p><a className="btn" data-hit href={hrefFor.books()}><Icon name="book" />Find a free book</a></p>
      <p className="xp-tip">Know its name? <button type="button" onClick={openJump}>Press {JUMP_KEY}</button> on any screen to jump straight to it.</p>
    </>}
  </>;
}

function Marks({ title, marks, to, dot }: { title: string; marks: Shelfmark[]; to: (name: string) => Scope; dot?: (name: string) => ReactNode }) {
  const [open, setOpen] = useState(false), id = `xp-by-${title}`, rest = marks.length - FEW;
  if (!marks.length) return null;
  return (
    <section className="xp-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul className="xp-chips">
        {(open || rest < 2 ? marks : marks.slice(0, FEW)).map((m) => (
          <li key={m.name}><a className="chip" data-hit href={linkTo({ scope: to(m.name) })}>{dot?.(m.name)}<span dir="auto">{m.name}</span><span className="n">{m.n}</span></a></li>
        ))}
        {rest >= 2 && <li><button type="button" className="chip xp-rest" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show fewer" : `${rest} more`}</button></li>}
      </ul>
    </section>
  );
}
