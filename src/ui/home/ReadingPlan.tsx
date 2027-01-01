import { useMemo, useState } from "react";
import { usePatterns } from "../../lib/hermesLearning";
import { useHermesMemory } from "../../lib/hermesMemory";
import { usePathFocus } from "../../lib/readingPath";
import { dueExperiments } from "../../lib/experiments";
import { allocateTime, connectionsFor, finishedReading, forToday, missedRecently, usable } from "../../lib/readingPlan";
import { dayStart, daysLater } from "../../lib/recall";
import type { Card, Doc, Task } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { Icon } from "../icons";
import { todays } from "../practice/sitting";
import { hrefFor } from "../router";
import { minutesToGo } from "./logic";
import "./reading-plan.css";

interface Props {
  docs: Doc[]; cards: Card[]; tasks: Task[]; now: number; pace: number; perDay: number; budget: number; wide?: boolean; ai: boolean;
}
const recent = (d: Doc) => d.openedAt || d.addedAt;
const stage = (d: Doc) => finishedReading(d) ? 2 : d.progress > 0.02 ? 0 : 1;

/** On small screens the plan does no extra reads until the reader opens it. */
export function ReadingPlan(props: Props) {
  const [open, setOpen] = useState(!!props.wide);
  return (
    <details className="today-part reading-plan" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><Icon name="clock" />{props.wide ? "Daily plan" : "Plan my day"}<Icon name="chevron" /></summary>
      {open && <Plan {...props} />}
    </details>
  );
}

function Plan({ docs, cards, tasks, now, pace, perDay, budget, wide, ai }: Props) {
  const [chosen, choose] = useState(""), [override, setMinutes] = useState<number | null>(null);
  const pathId = usePathFocus(docs);
  const memory = useHermesMemory(), patterns = usePatterns(ai ? memory : { ...memory, enabled: false });
  const typical = patterns?.minutes ? Math.max(5, patterns.minutes) : 0;
  const minutes = override ?? Math.min(budget || 15, typical || Infinity);
  const priority = patterns?.priority;
  const suggested = priority === "recall" ? patterns?.weakItem : priority === "apply" ? patterns?.openItem : undefined;
  const options = useMemo(() => {
    const items = docs.filter(usable).sort((a, b) => stage(a) - stage(b) || recent(b) - recent(a));
    const goals = items.filter((d) => d.goal?.trim());
    const byId = new Map(items.map((d) => [d.id, d]));
    const weak = missedRecently(cards, now).map((c) => byId.get(c.docId)).find(Boolean);
    const current = items[0], first = byId.get(pathId) ?? byId.get(suggested || "") ?? goals.find((d) => !finishedReading(d)) ?? weak ?? current;
    return [...new Set([first, current, ...goals, weak].filter((d): d is Doc => !!d))];
  }, [docs, cards, now, pathId, suggested]);
  const focus = options.find((d) => d.id === chosen) ?? options[0];
  const related = useMemo(() => focus && connectionsFor(focus, docs, cards, now), [focus, docs, cards, now]);
  const experiments = useLive(() => dueExperiments(daysLater(now, 7)).catch(() => []), [now], []);
  const visible = new Set(docs.filter(usable).map((d) => d.id));
  const pending = experiments.filter((e) => visible.has(e.docId) && tasks.some((t) => !t.deleted && t.id === e.taskId && t.docId === e.docId));
  const due = pending.filter((e) => e.due <= now);
  const actions = forToday(tasks, docs, focus, now);
  const available = cards.filter((c) => !c.docId || visible.has(c.docId));
  const counted = cards.filter((c) => c.docId && !visible.has(c.docId) && c.last >= dayStart(now)).length;
  const rank = (c: Card) => Number(c.docId === focus?.id) + (priority === "recall" && c.history.at(-1)?.grade === "again" ? 2 : 0);
  const review = todays(available, perDay - counted, now).cards
    .sort((a, b) => rank(b) - rank(a));
  const read = focus && !finishedReading(focus) ? focus : related?.next?.doc ?? options.find((d) => !finishedReading(d));
  const time = allocateTime(minutes, read ? (read.words ? minutesToGo(read, pace) : minutes) : 0, review.length, actions.length, due.length, priority);
  const later = pending.find((e) => e.due > now);
  const links: { href: string; title: string; minutes: number; icon: string }[] = [];
  for (const e of due.slice(0, time.measure)) links.push({ icon: "chart", href: hrefFor.read(e.docId, { do: "report" }), title: "Record " + e.measure, minutes: 1 });
  if (time.cards) links.push({ icon: "cards", href: hrefFor.practice({ ids: review.slice(0, time.cards).map((c) => c.id).join(",") }),
    title: "Review " + time.cards + (time.cards === 1 ? " flashcard" : " flashcards"), minutes: time.review });
  if (read && time.read) links.push({ icon: "book", href: hrefFor.read(read.id, { do: "learning" }), title: "Read “" + read.title + "”", minutes: time.read });
  for (const t of actions.slice(0, time.actionCount)) links.push({ icon: t.repeat ? "refresh" : "task", href: hrefFor.actions(), title: (wide ? "" : t.repeat ? "Practise · " : "Start · ") + t.text, minutes: time.perAction });
  if (priority === "apply" && time.actionCount) {
    const firstAction = links.splice(links.length - time.actionCount);
    links.splice(time.measure, 0, ...firstAction);
  }
  const next = related?.next;
  return (
    <div className="rp-body">
      <div className="rp-options">
        {options.length > 1 && <label>Focus on
          <select value={focus?.id} onChange={(e) => choose(e.target.value)}>
            {options.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        </label>}
        <label>Time available
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[...new Set([5, 10, 15, 25, 45, 60, minutes, budget])].filter((n) => n > 0).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} min</option>)}
          </select>
        </label>
      </div>
      {patterns && <div className="rp-adapt">
        <Icon name="sparkles" /><p>{patterns.reason} {priority === "recall" && review.length ? "Start with review." : priority === "apply" && actions.length ? "Try one small step first." : ""}
          {override === null && minutes < budget ? ` Plan shortened from ${budget} min.` : ""}</p>
      </div>}
      {focus?.goal?.trim() && <p className="rp-goal">{wide ? <Icon name="target" /> : "Your goal · "}<bdi>{focus.goal}</bdi></p>}
      {!!links.length && <ol aria-label="Suggested time for each step">
        {links.map((step, i) => <li key={i}><a href={step.href}>
          {wide && <Icon name={step.icon} />}<small>{step.minutes} min</small><span dir="auto">{step.title}</span>{!wide && <Icon name="chevron" />}
        </a></li>)}
      </ol>}
      {!links.length && !later && <p>Nothing due. <a href={hrefFor.library()}>Choose another item</a></p>}
      {next && <a className="rp-next" href={hrefFor.read(next.doc.id, { do: "learning" })}>
        {read === next.doc ? "Why this read?" : "Next · " + next.doc.title}<small>{next.reason}</small>
      </a>}
      {later && <a className="rp-next" href={hrefFor.read(later.docId, { do: "report" })}>
        {new Date(later.due).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · Measure {later.measure}
      </a>}
    </div>
  );
}
