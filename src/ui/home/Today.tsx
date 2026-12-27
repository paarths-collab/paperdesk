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
import { comingUp, countToday, minutesFor } from "../practice/sitting";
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
function Reading({ d, begun, pace }: { d: Doc; begun: boolean; pace: number }) {
  const read = Math.round(Math.min(1, d.progress) * 100), left = timeLeft(d, pace);
  return (
    <div className="today-read" style={{ "--c": genreColor(d.genre) } as CSSProperties}>
      <Cover d={d} />
      <div>
        <h2>{begun ? "Continue reading" : "Next to read"}</h2>
        <p className="today-title" lang={otherLang(d.lang)}>{d.title}</p>
        {begun && <div className="bar" aria-hidden="true"><span style={{ width: `${Math.max(3, read)}%` }} /></div>}
        <p className="today-left">{begun && <span className="sr">{read}% read{left && ", "}</span>}{left}{begun && left && " left"}</p>
      </div>
      {/* The button's area covers the whole card, so a tap on the cover or the title works too. */}
      <a className="btn primary" href={hrefFor.read(d.id)}>{begun ? "Continue" : "Start reading"}<span className="sr" lang={otherLang(d.lang)}> “{d.title}”</span></a>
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

/** `above`: how many pixels of the screen something else takes above the block. */
export function Today({ docs, data: { now, settings, sessions, tasks, cards }, above = 0 }: { docs: Doc[]; data: TodayData; above?: number }) {
  const pace = useMemo(() => ownPace(sessions, now), [sessions, now]);
  const begun = useMemo(() => underWay(docs), [docs]);
  const item = begun[0] ?? newestUnread(docs);
  // A phone's bar at the bottom has no room for Practice (feed.css), so Home leads there whenever there are cards.
  const { perDay } = settings.recall, due = countToday(cards, perDay, now), practice = usePhone() ? cards.length > 0 : due > 0;
  const next = due ? null : comingUp(cards, perDay, now);
  const goal = goalToday(sessions, settings.goal.minutes, now);
  const actions = useActions(tasks, now);
  const followUp = useHermesFollowUp(tasks, docs);
  const [lines] = useState(() => linesFor(window.innerWidth, window.innerHeight - above));
  const room = shareLines(lines, { others: Math.min(2, begun.length - 1), actions: actions.today.length, cards: practice ? 1 : 0 });
  const others = begun.slice(1, 1 + room.others);
  const reminders = actions.today.filter((t) => urgency(t, now) === 0).slice(0, REMINDERS);
  const few = actions.today.slice(0, room.actions).filter((t) => !reminders.includes(t));
  if (!item && !practice && !goal && !actions.all.length && !followUp) return null;
  return (
    <section className="today" aria-label="Today">
      <Reminders list={reminders} actions={actions} />
      {item && <Reading d={item} begun={begun.length > 0} pace={pace} />}
      {others.length > 0 && <ul className="today-others" aria-label="Also under way">
        {others.map((d) => <li key={d.id}><a className="today-line" href={hrefFor.read(d.id)}>
          <span className="today-words" lang={otherLang(d.lang)}>{d.title}</span>{d.words > 0 && <small><span className="sr">, </span>{timeLeft(d, pace)} left</small>}<Icon name="chevron" />
        </a></li>)}
      </ul>}
      {item && <Moods d={item} begun={begun.length > 0} cards={due} />}
      {(goal || practice) && <div className="today-part">
        {goal && <Goal g={goal} />}
        {practice && <a className="today-line" href={hrefFor.practice()}>
          <Icon name="cards" /><span className="today-words">{due ? cardsText(due) : "Flashcards"}</span>
          {next && <small><span className="sr">, </span>{nextShort(next)}</small>}<Icon name="chevron" />
        </a>}
      </div>}
      <ActionList few={few} others={actions.all.filter((t) => !reminders.includes(t))} docs={docs} actions={actions} />
      {followUp && <HermesFollowUp key={followUp.id} task={followUp} />}
    </section>
  );
}
