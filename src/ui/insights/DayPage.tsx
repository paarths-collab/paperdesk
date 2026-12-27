// #/insights?day=2026-12-25: what one day held, each thing leading to its place, and a note of one's own.
import { passageWords } from "../../lib/highlightWords";
import { useMemo } from "react";
import { minutes } from "../../lib/habit";
import { followed } from "../../lib/learn";
import { roundWords, LEVELS } from "../../reader/session/words";
import { dayKey } from "../../lib/recall";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { dayHref } from "./charts";
import { DayNote } from "./DayNote";
import { dayOf, emptyOf, nextDay, titleMap, type DayOf } from "./logic";
import type { Data } from "./useData";
import { longDay, many, minutesText } from "./words";

/** Long lists show this many; the rest are one press away, in the place they belong. */
const MOST = 20;
const time = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const cut = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

export function DayPage({ day, data }: { day: string; data: Data }) {
  const today = dayKey(data.now), d = useMemo(() => dayOf(data, day), [data, day]), titles = useMemo(() => titleMap(data.docs), [data]);
  const title = longDay(day, day.slice(0, 4) !== today.slice(0, 4)), later = day >= today;
  return (
    <>
      <p className="in-back"><a className="d-back" href={hrefFor.insights()}><Icon name="back" />Insights</a></p>
      <h1>{title}</h1>
      <nav className="in-days" aria-label="Days">
        <a className="btn" href={dayHref(nextDay(day, -1))}><Icon name="back" />Day before</a>
        {!later && <a className="btn" href={dayHref(nextDay(day, 1))}>Day after<Icon name="chevron" /></a>}
      </nav>
      {emptyOf(d) ? <p className="in-say">Nothing that day.</p> : <Held d={d} titles={titles} />}
      {day <= today && <DayNote key={day} day={day} today={day === today} />}
    </>
  );
}

function Held({ d, titles }: { d: DayOf; titles: Map<string, string> }) {
  const named = (id: string) => titles.get(id) ?? "An item you removed";
  const words = roundWords(d.words), about = words ? `, about ${many(words, "word")}` : "";
  const read = d.sittings.reduce((t, s) => t + s.read, 0), listen = d.sittings.reduce((t, s) => t + s.listen, 0);
  // The same three ways of saying it as the week's sentence.
  const did = listen >= 60_000 ? (read >= 60_000 ? "read and listened" : "listened") : "read";
  return (
    <>
      {d.ms >= 60_000 && <p className="in-say">You {did} for {minutesText(minutes(d.ms))}{about}.</p>}
      {d.asked > 0 && <p className="in-say">Questions: {d.right} of {d.asked} right.</p>}
      {d.sittings.length > 0 && <Part id="read" name="Read">
        {d.sittings.map((s) => (
          <li key={s.start}>
            {titles.has(s.docId) ? <a href={hrefFor.read(s.docId)}>{named(s.docId)}</a> : <span>{named(s.docId)}</span>}
            <small>{[time(s.start), s.ms >= 60_000 ? `${minutesText(minutes(s.ms))}${s.listen > s.read ? " listening" : ""}` : "under a minute",
              s.understood ? `followed ${LEVELS[s.understood - 1].toLowerCase()}` : "", s.asked ? `${s.right} of ${many(s.asked, "question")} right` : ""].filter(Boolean).join(" · ")}</small>
            {s.understood > 0 && followed(s.understood) && <span className="sr">, followed well</span>}
          </li>
        ))}
      </Part>}
      {d.highlights.length > 0 && <Part id="marked" name="Marked" more={d.highlights.length - MOST} all={`${hrefFor.notes()}?view=highlights`}>
        {d.highlights.slice(0, MOST).map((h) => (
          <li key={h.id}><a href={hrefFor.highlight(h.docId, h.id)} dir="auto">{cut(passageWords(h))}</a><small>{h.note ? `${cut(h.note, 100)} · ` : ""}{named(h.docId)}</small></li>
        ))}
      </Part>}
      {d.notes.length > 0 && <Part id="noted" name="Notes" more={d.notes.length - MOST} all={hrefFor.notes()}>
        {d.notes.slice(0, MOST).map((n) => <li key={n.id}><a href={hrefFor.notes(n.id)} dir="auto">{n.title || "Untitled note"}</a></li>)}
      </Part>}
      {(d.made.length > 0 || d.answers > 0) && <Part id="cards" name="Words and flashcards" more={d.made.length - MOST} all={hrefFor.practice({ view: "all" })}>
        {d.answers > 0 && <li><a href={hrefFor.practice()}>You answered {many(d.answers, "flashcard")} and remembered {d.remembered}</a></li>}
        {d.made.slice(0, MOST).map((c) => <li key={c.id}><span dir="auto">{cut(c.front.replace(/\{\{(.+?)\}\}/g, "$1"), 100)}</span><small>{c.kind === "word" ? "New word" : "New flashcard"}</small></li>)}
      </Part>}
      {d.done.length > 0 && <Part id="done" name="Actions done">
        {d.done.map((t) => <li key={t.id}><a href={hrefFor.actions()} dir="auto">{t.text}</a></li>)}
      </Part>}
    </>
  );
}

function Part({ id, name, children, more = 0, all }: { id: string; name: string; children: React.ReactNode; more?: number; all?: string }) {
  return (
    <section className="in-part" aria-labelledby={`in-${id}`}>
      <h2 id={`in-${id}`}>{name}</h2>
      <ul className="in-list">{children}</ul>
      {more > 0 && <p><a className="btn" href={all}>And {more.toLocaleString("en-GB")} more</a></p>}
    </section>
  );
}
