// #/insights: what was understood and what stays, beside how much was read. Each part says it in a sentence first,
// with a small picture under it, and only shows when there is something to show.
import { useMemo } from "react";
import { byDay, minutes } from "../../lib/habit";
import { questionsAlone, sittings } from "../../lib/learn";
import { dayNamed } from "../../reader/session/words";
import { downloadBlob, stamp } from "../download";
import { countToday } from "../practice/sitting";
import { inDays } from "../practice/wording";
import { hrefFor } from "../router";
import { Columns, dayHref, Key, Numbers, type Column } from "./charts";
import { FromGoodreads } from "./Goodreads";
import { Helps } from "./Helps";
import { ReadingReturns } from "./ReadingReturns";
import { came, daysCsv, daysToWait, fading, finishing, following, stays, titleMap, week, type Came, type Finishing, type Following, type Fading, type Stays, type Week, since, WEEKS } from "./logic";
import type { Data } from "./useData";
import { dateShort, listed, longDay, many, minutesText, shortDay } from "./words";
import { Year } from "./Year";

function ThisWeek({ w, goal }: { w: Week; goal: number }) {
  const total = minutes(w.ms), listening = minutes(w.listen), reading = minutes(w.read);
  const columns: Column[] = w.days.map((d) => ({
    key: d.day, label: shortDay(d.day), value: d.ms >= 60_000 ? String(minutes(d.ms)) : "", href: dayHref(d.day),
    parts: [{ n: d.read / 60_000, look: "solid" }, { n: d.listen / 60_000, look: "striped" }],
    says: `${longDay(d.day)}: ${d.ms < 60_000 ? "no reading" : d.listen >= 60_000 ? [d.read >= 60_000 && `${minutesText(minutes(d.read))} reading`, `${minutesText(minutes(d.listen))} listening`].filter(Boolean).join(", ") : minutesText(minutes(d.ms))}`,
  }));
  return (
    <section className="in-part" aria-labelledby="in-week">
      <h2 id="in-week">This week</h2>
      <p className="in-say">{!w.active ? "No reading in the last seven days. Whenever you’re ready." : `You ${listening && reading ? "read and listened for" : listening ? "listened for" : "read"} ${minutesText(total)} on ${many(w.active, "day")}.`}</p>
      {w.active > 0 && <>
        <Columns name="Minutes on each of the last seven days" columns={columns} most={Math.max(...w.days.map((d) => d.ms / 60_000))}
          goal={goal} hint={`Minutes a day${goal > 0 ? `. The dashed line is your goal of ${goal}` : ""}. Press a day to see it.`} />
        {listening > 0 && <Key items={[["solid", "Reading"], ["striped", "Listening"]]} />}
        <Numbers caption="Minutes on each of the last seven days" head={["Day", "Reading", "Listening"]} rows={w.days.map((d) => [longDay(d.day), minutes(d.read), minutes(d.listen)])} />
      </>}
    </section>
  );
}

function followSaid(f: Following): string {
  if (!f.answered) return `You answered ${f.right} of ${many(f.asked, "question")} right.`;
  // (Not “you told us”: a sitting's level may come from what was ticked off, or from what the AI compared.)
  if (!f.followed) return `Following all of it was hard in ${f.answered === 1 ? "1 sitting" : `all ${f.answered} sittings`}.`;
  return `You followed most of it in ${f.followed} of ${many(f.answered, "sitting")}.`;
}
function Follow({ f }: { f: Following }) {
  const columns: Column[] = f.weeks.map((w) => ({
    key: w.from, label: dateShort(w.from).replace(" ", "\n"), value: w.answered ? `${w.followed}/${w.answered}` : "",
    parts: [{ n: w.followed, look: "solid" }, { n: w.answered - w.followed, look: "hollow" }],
    says: `Week from ${dateShort(w.from)}: ${w.answered ? `followed most of it in ${w.followed} of ${many(w.answered, "sitting")}` : "nothing to go by"}`,
  }));
  const weeks = f.weeks.filter((w) => w.answered).length;
  return (
    <section className="in-part" aria-labelledby="in-follow">
      <h2 id="in-follow">Do you follow what you read?</h2>
      <p className="in-say">{followSaid(f)}</p>
      {f.answered > 0 && f.asked > 0 && <p>Of {many(f.asked, "question")} after reading, you got {f.right} right.</p>}
      {weeks > 1 && <>
        <Columns name="Sittings followed in each of the last eight weeks" columns={columns} most={Math.max(...f.weeks.map((w) => w.answered))} hint="The last eight weeks." />
        <Key items={[["solid", "Followed most of it"], ["hollow", "Less than that"]]} />
        <Numbers caption="Sittings followed in each of the last eight weeks" head={["Week from", "Followed", "Out of"]} rows={f.weeks.map((w) => [dateShort(w.from), w.followed, w.answered])} />
      </>}
    </section>
  );
}

function WhatStays({ s, due }: { s: Stays; due: number }) {
  const parts = [["solid", "Firm", s.firm], ["striped", "Learning", s.learning], ["hollow", "Not asked yet", s.fresh]] as const;
  return (
    <section className="in-part" aria-labelledby="in-stays">
      <h2 id="in-stays">What stays</h2>
      <p className="in-say">{s.firm ? `${many(s.firm, "idea")} remembered.${s.learned ? ` ${many(s.learned, "idea")} answered right for the first time this month.` : ""}`
        : `${many(s.total, "idea")} on the way. None sits firmly yet: that takes a few weeks of being asked.`}</p>
      {s.answers > 0 && <p>In the last month you got {s.remembered} of {many(s.answers, "answer")} right.</p>}
      <div className="in-split" role="img" aria-label={parts.map(([, name, n]) => `${name}: ${n}`).join(", ")}>
        {parts.map(([look, , n]) => n > 0 && <i key={look} className={`is-${look}`} style={{ flexGrow: n }} />)}
      </div>
      <Key items={parts.map(([look, name, n]) => [look, `${name} ${n}`])} />
      {due > 0 && <p className="btns"><a className="btn" href={hrefFor.practice()}>Practise {many(due, "flashcard")}</a></p>}
    </section>
  );
}

function Slipping({ list, titles, wait }: { list: Fading[]; titles: Map<string, string>; wait(docId: string): number }) {
  return (
    <section className="in-part" aria-labelledby="in-slip">
      <h2 id="in-slip">Slipping away</h2>
      <ul className="in-rows">
        {list.slice(0, 4).map((x) => {
          const days = wait(x.docId);
          return (
            <li key={x.docId}>
              <span>{many(x.count, "idea")} from {titles.get(x.docId) ?? (x.docId ? "an item you removed" : "your own flashcards")} {x.count === 1 ? "is" : "are"} fading.</span>
              {days ? <span className="muted">{x.count === 1 ? "It" : "The first"} comes back {inDays(days)}.</span>
                : <a className="btn" href={hrefFor.practice(x.docId ? { doc: x.docId } : undefined)}>Practise these<span className="sr"> from {titles.get(x.docId) ?? "your flashcards"}</span></a>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CameOfIt({ c }: { c: Came }) {
  const tiles = ([
    [c.done, "action done", "actions done", hrefFor.actions()], [c.habits, "habit ticked", "habit ticks", hrefFor.actions()],
    [c.highlights, "highlight", "highlights", `${hrefFor.notes()}?view=highlights`], [c.notes, "note", "notes", hrefFor.notes()],
  ] as const).filter(([n]) => n > 0);
  const said = listed(tiles.map(([n, one, all]) => `${n} ${n === 1 ? one : all}`));
  return (
    <section className="in-part" aria-labelledby="in-came">
      <h2 id="in-came">What came of it</h2>
      <p className="in-say">In the last month: {said}.</p>
      <ul className="in-tiles">{tiles.map(([n, one, all, href]) => <li key={all}><a href={href}><b>{n.toLocaleString("en-GB")}</b> {n === 1 ? one : all}</a></li>)}</ul>
    </section>
  );
}

function Finish({ list, now }: { list: Finishing[]; now: number }) {
  return (
    <section className="in-part" aria-labelledby="in-finish">
      <h2 id="in-finish">Finishing</h2>
      <ul className="in-rows">
        {list.slice(0, 5).map((x) => <li key={x.id}><a href={hrefFor.read(x.id)}>{x.title}</a><span className="muted">at your pace {dayNamed(x.date, now)}</span></li>)}
      </ul>
    </section>
  );
}

export function Overview({ data }: { data: Data }) {
  const { sessions, cards, tasks, highlights, notes, docs, settings, now } = data;
  const all = useMemo(() => ({
    week: week(sessions, now), follow: following(sittings(since(sessions, now, WEEKS * 7 + 1)), now, questionsAlone(since(sessions, now, WEEKS * 7 + 1))),
    stays: stays(cards, now, data.past), fading: fading(cards, now),
    came: came(tasks, highlights, notes, now), finishing: finishing(docs, sessions, now), days: byDay(since(sessions, now, 372).filter((s) => s.kind !== "recall")),
    titles: titleMap(docs),
  }), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const { follow } = all, rated = follow.answered > 0 || follow.asked > 0, made = Object.values(all.came).some((n) => n > 0);
  const read = sessions.some((s) => s.kind !== "recall" && s.ms >= 60_000);
  const coming = [
    !read && "Read or listen for a minute, and your week appears here.",
    !rated && "After a short session you’re asked how much you followed. Your answers appear here.",
    !all.stays.total && "Make a flashcard from a highlight, and what stays with you appears here.",
  ].filter((x): x is string => !!x);
  const download = () => downloadBlob(new Blob([daysCsv(data)], { type: "text/csv" }), `paperdesk-days-${stamp()}.csv`);
  return (
    <>
      <p className="muted in-lead">What you read, remember and put into practice.</p>
      {docs.length > 0 && <ReadingReturns data={data} />}
      {read && <ThisWeek w={all.week} goal={settings.goal.minutes} />}
      {rated && <Follow f={follow} />}
      {all.stays.total > 0 && <WhatStays s={all.stays} due={countToday(cards, settings.recall.perDay, now)} />}
      {all.fading.length > 0 && <Slipping list={all.fading} titles={all.titles} wait={(id) => daysToWait(cards, id, settings.recall.perDay, now)} />}
      {(read || settings.needs.length > 0) && <Helps data={data} />}
      {made && <CameOfIt c={all.came} />}
      {all.finishing.length > 0 && <Finish list={all.finishing} now={now} />}
      {read && <Year days={all.days} now={now} />}
      <FromGoodreads now={now} />
      {coming.length > 0 && (
        <section className="in-part" aria-labelledby="in-coming">
          <h2 id="in-coming">{read || made || rated ? "Still to come" : "Nothing to show yet"}</h2>
          <ul className="in-reasons">{coming.map((c) => <li key={c}>{c}</li>)}</ul>
          {!read && <p className="btns"><a className="btn primary" href={hrefFor.library()}>Go to your library</a></p>}
        </section>
      )}
      {(read || made || rated || all.stays.total > 0) && <p className="btns in-end"><button type="button" className="btn" onClick={download}>Download as CSV</button><a className="btn ghost" href={dayHref(all.week.days[6].day)}>Today</a></p>}
    </>
  );
}
