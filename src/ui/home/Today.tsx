// The top of Home: reading first, then how you feel, how the day goes, and what to do. One calm block that stays
// within a phone's first screen. Each part shows only when it has something to show.
import { otherLang } from "../common";
import { useMemo, useState, type CSSProperties } from "react";
import { ownPace } from "../../lib/habit";
import { genreColor } from "../../lib/palette";
import { MOODS, type MoodId } from "../../lib/presets";
import type { Doc } from "../../lib/types";
import { Cover } from "../Cover";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { ActionList, Reminders, useActions } from "./Actions";
import { HermesFollowUp, useHermesFollowUp } from "./HermesFollowUp";
import { ReadingPlan } from "./ReadingPlan";
import { comingUp, minutesFor, todays } from "../practice/sitting";
import { nextShort } from "../practice/wording";
import { goalText, goalToday, moodHref, newestUnread, shareLines, timeLeft, underWay, urgency, type GoalToday } from "./logic";
import "./today.css";
import { usePhone } from "./usePhone";
import type { TodayData } from "./useToday";

/** Small lines in the block at most (others under way, flashcards, actions): as many as a phone's first screen has room for,
 *  above the chat button that floats over its lower corner. */
const linesFor = (width: number, height: number) => (width >= 640 || height >= 900 ? 5 : height >= 700 ? 4 : 2);
/** Reminders at most; they are shown even when that is a line too many. */
const REMINDERS = 3;

/** The one thing to go on with: its cover, how far it is, how long it still takes, and one large button. */
function Reading({ d, begun, pace, wide, due }: { d: Doc; begun: boolean; pace: number; wide: boolean; due: number }) {
  const read = Math.round(Math.min(1, d.progress) * 100), left = timeLeft(d, pace);
  const [modes, setModes] = useState(false);
  // The primary link's area includes the cover and title. The guide and modes sit above it.
  const start = <a className="btn primary" href={hrefFor.read(d.id)}>{begun ? "Continue" : "Start reading"}<span className="sr" lang={otherLang(d.lang)}> “{d.title}”</span>{wide && <Icon name="arrow" />}</a>;
  return (
    <div className="today-read" style={{ "--c": genreColor(d.genre) } as CSSProperties}>
      <Cover d={d} />
      <div>
        <h2>{wide && <Icon name="book" />}{begun ? "Continue reading" : "Next to read"}</h2>
        <p className="today-title" lang={otherLang(d.lang)}>{d.title}</p>
        {wide && (d.author || d.siteName) && <p className="desk-author" dir="auto">{d.author || d.siteName}</p>}
        {begun && <div className="bar" aria-hidden="true"><span style={{ width: `${Math.max(3, read)}%` }} /></div>}
        <p className="today-left">{begun && <span className={wide ? undefined : "sr"}>{read}% read{!wide && left && ", "}</span>}{left}{begun && left && " left"}</p>
        {wide && <div className="desk-controls">
          {start}
          <a className="btn" href={hrefFor.read(d.id, { do: "learning" })}>Reading guide</a>
          <button type="button" className="btn icon" title="Reading modes" aria-label="Reading modes" aria-expanded={modes} onClick={() => setModes(!modes)}><Icon name="ways" /></button>
        </div>}
      </div>
      {!wide ? start : modes && <Moods d={d} begun={begun} cards={due} />}
    </div>
  );
}

/** "5 flashcards to practise, about 2 minutes" */
const cardsText = (n: number, min = minutesFor(n)) => `${n} flashcard${n === 1 ? "" : "s"} to practise, about ${min} minute${min === 1 ? "" : "s"}`;

/** What each mood does, in a few words under its name: a touch screen never shows a title, and one of them reads aloud. */
const DOES: Record<MoodId, string> = { tired: "Reads to you", distracted: "One sentence", focused: "Quiet page", busy: "5 minutes", studying: "Questions", revising: "Flashcards" };

/** The six moods: each opens the item in a way that suits. */
function Moods({ d, begun, cards }: { d: Doc; begun: boolean; cards: number }) {
  return (
    <section className="today-part">
      <h2 id="today-moods">How are you feeling today?</h2>
      <p className="today-opens"><span>Pick one to open “</span><span>{d.title}</span><span>” that way</span></p>
      <ul className="today-moods" aria-labelledby="today-moods">
        {MOODS.map((m) => {
          const href = moodHref(m.id, d, begun, cards);
          return <li key={m.id}><a href={href} title={href === hrefFor.practice() ? cardsText(cards) : m.note}><span aria-hidden="true">{m.emoji}</span>{m.name}<small><span className="sr">: </span>{DOES[m.id]}</small></a></li>;
        })}
      </ul>
    </section>
  );
}

/** Today's minutes against the goal, and the week as seven dots. A day without reading is just an empty dot. */
function Goal({ g }: { g: GoalToday }) {
  return (
    <div className="today-goal">
      <p>{goalText(g)}{g.week > 0 && <small><span className="sr">. You read on </span>{g.week} of the last 7 days</small>}</p>
      {g.week > 0 && <span className="today-week" aria-hidden="true">{g.days.map((d) => <i key={d.day} className={d.read ? "is-read" : undefined}>{d.letter}</i>)}</span>}
      <div className="bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (g.minutes / g.goal) * 100)}%` }} /></div>
    </div>
  );
}

/** On a laptop the planner lives beside today's work, with its own column to expand into. */
export function TodayPlan({ docs, data: { settings, sessions, tasks, cards, now }, pace }: { docs: Doc[]; data: TodayData; pace: number }) {
  const goal = goalToday(sessions, settings.goal.minutes, now);
  return <>
    {!!(docs.length || tasks.length || cards.length) && <ReadingPlan ai={settings.ai.enabled} wide docs={docs} tasks={tasks} cards={cards} now={now} perDay={settings.recall.perDay}
      pace={pace} budget={goal && goal.minutes < goal.goal ? goal.goal - goal.minutes : settings.goal.minutes} />}
    {goal && <section className="desk-goal">
      <h2>Reading goal<a className="desk-all" href={hrefFor.insights()}>Insights<Icon name="chevron" /></a></h2>
      <Goal g={goal} />
    </section>}
  </>;
}

/** `above`: how many pixels of the screen something else takes above the block. */
export function Today({ docs, data: { now, settings, sessions, tasks, cards }, above = 0, wide = false }: { docs: Doc[]; data: TodayData; above?: number; wide?: boolean }) {
  const pace = useMemo(() => ownPace(sessions, now), [sessions, now]);
  const begun = useMemo(() => underWay(docs), [docs]);
  const item = begun[0] ?? newestUnread(docs);
  // A phone's bar at the bottom has no room for Practice (feed.css), so Home leads there whenever there are cards.
  const { perDay } = settings.recall, review = todays(cards, perDay, now), due = review.cards.length;
  const practice = usePhone() ? cards.length > 0 : due > 0;
  const sources = new Set(review.cards.map((c) => c.docId).filter(Boolean));
  const next = due ? null : comingUp(cards, perDay, now);
  const goal = wide ? null : goalToday(sessions, settings.goal.minutes, now);
  const actions = useActions(tasks, now);
  const followUp = useHermesFollowUp(tasks, docs);
  const [lines] = useState(() => linesFor(window.innerWidth, window.innerHeight - above));
  const room = shareLines(lines, { others: Math.min(2, begun.length - 1), actions: actions.today.length, cards: practice ? 1 : 0 });
  const others = begun.slice(1, 1 + room.others);
  const reminders = actions.today.filter((t) => urgency(t, now) === 0).slice(0, REMINDERS);
  const few = actions.today.slice(0, wide ? 3 : room.actions).filter((t) => !reminders.includes(t));
  // A finished book can still have an experiment to check, even when all actions are done.
  const plan = !wide && (item || due || tasks.length || docs.some((d) => d.goal && !d.noAi)) ?
    <ReadingPlan ai={settings.ai.enabled} docs={docs} tasks={tasks} cards={cards} now={now} perDay={perDay} pace={pace}
      budget={goal && goal.minutes < goal.goal ? goal.goal - goal.minutes : settings.goal.minutes} /> : null;
  if (!item && !practice && !goal && !actions.all.length && !followUp) return plan;
  const underway = others.length > 0 && <ul className="today-others" aria-label="Also under way">
    {others.map((d) => <li key={d.id} style={wide ? { "--desk-cover": genreColor(d.genre) } as CSSProperties : undefined}><a className="today-line" href={hrefFor.read(d.id)}>
      {wide && <Cover d={d} />}
      <span className="today-words" lang={otherLang(d.lang)}>{d.title}</span>{d.words > 0 && <small><span className="sr">, </span>{timeLeft(d, pace)} left</small>}<Icon name="chevron" />
    </a></li>)}
  </ul>;
  return (
    <section className="today" aria-label="Today">
      <Reminders list={reminders} actions={actions} />
      {item && <Reading d={item} begun={begun.length > 0} pace={pace} wide={wide} due={due} />}
      {!wide && underway}
      {!wide && item && <Moods d={item} begun={begun.length > 0} cards={due} />}
      {wide && practice && <a className="desk-practice" href={hrefFor.practice()}>
        <Icon name="cards" />
        <span>{due} flashcard{due === 1 ? "" : "s"} due
          <small>{sources.size > 1 ? `From ${sources.size} library items` : "Spaced review"}</small>
        </span>
        <strong>Start review<Icon name="chevron" /></strong>
      </a>}
      {!wide && (goal || practice) && <div className="today-part">
        {goal && <Goal g={goal} />}
        {practice && <a className="today-line" href={hrefFor.practice()}>
          <Icon name="cards" /><span className="today-words">{due ? cardsText(due) : "Flashcards"}</span>
          {next && <small><span className="sr">, </span>{nextShort(next)}</small>}<Icon name="chevron" />
        </a>}
      </div>}
      <ActionList few={few} others={actions.all.filter((t) => !reminders.includes(t))} docs={docs} actions={actions} wide={wide} />
      {followUp && <HermesFollowUp key={followUp.id} task={followUp} />}
      {wide && underway && <section className="desk-underway"><h2>Also reading</h2>{underway}</section>}
      {plan}
    </section>
  );
}
