// Return on time, from dated activity attached to items still in the library.
// Repeated grades and habit ticks are useful, but aren't additional ideas or actions.
import type { Experiment } from "./experiments";
import type { GoalOutcome } from "./goalOutcome";
import { dayKey, dayStart, daysLater } from "./recall";
import type { Card, Doc, Session, Task } from "./types";

export type Period = 7 | 30 | "all";
export interface Evidence {
  docs: Pick<Doc, "id" | "title" | "deleted" | "goal">[];
  sessions: Session[];
  cards: Card[];
  tasks: Task[];
  experiments: Experiment[];
  assessments: GoalOutcome[];
}

const blank = () => ({
  reading: 0, practice: 0, checked: 0, correct: 0, reviewed: 0, recalled: 0, applied: 0,
  measured: 0, improved: 0, unchanged: 0, unlogged: 0, assessed: 0, met: 0, timedActions: 0,
});
export type Returns = ReturnType<typeof blank>;
interface Item extends Returns {
  id: string;
  title: string;
  goal?: string;
  answer?: GoalOutcome["status"];
  pending: number;
  toTry: number;
  missed: string[];
  result?: Experiment;
}
export const timeSpent = (m: Returns) => m.reading + m.practice;
export const timeLabel = (ms: number) => {
  if (ms <= 0) return "—";
  if (ms < 60_000) return "<1 min";
  const min = Math.round(ms / 60_000);
  return min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + min % 60 + " min" : "");
};
export const hasEvidence = (m: Returns) => !!(timeSpent(m) || m.reviewed || m.checked || m.applied || m.measured || m.unlogged || m.assessed);

function collect(data: Evidence, start: number, end: number, now: number) {
  const rows = new Map<string, Item>();
  for (const { id, title, goal, deleted } of data.docs) {
    if (id && !deleted) rows.set(id, { ...blank(), id, title, goal, pending: 0, toTry: 0, missed: [] });
  }
  const within = (at: number) => at >= start && at < end;
  const from = start ? dayKey(start) : "", until = dayKey(end - 1);
  for (const s of data.sessions) {
    const row = rows.get(s.docId);
    if (!row || s.deleted || !within(s.start)) continue;
    if (s.kind === "recall") row.practice += s.ms;
    else row.reading += s.ms;
    // Standalone practice also saves asked and right; its grades are counted below.
    if (s.kind !== "recall" || s.from || s.to) {
      row.checked += s.asked;
      row.correct += Math.min(s.right, s.asked);
    }
  }
  for (const card of data.cards) {
    const row = rows.get(card.docId);
    if (!row || card.deleted) continue;
    if (!card.suspended && card.history.at(-1)?.grade === "again") row.missed.push(card.id);
    if (!card.created) continue;
    // A miss followed by an immediate retry is one failed retrieval. Compare only
    // the first saved attempt on each reading day after the card was made.
    const seen = new Set<number>();
    const earliest = daysLater(card.created, 1);
    for (const h of card.history) {
      if (h.at < earliest || !within(h.at)) continue;
      const day = dayStart(h.at);
      if (seen.has(day)) continue;
      seen.add(day);
      row.reviewed++;
      if (h.grade !== "again") row.recalled++;
    }
  }
  const tasks = new Map(data.tasks.filter((t) => !t.deleted && rows.has(t.docId)).map((t) => [t.id, t]));
  const tried = new Set<string>(), logged = new Set<string>();
  for (const e of data.experiments) {
    const row = rows.get(e.docId);
    if (!row || tasks.get(e.taskId)?.docId !== e.docId) continue;
    const log = e.log.filter((key) => key <= dayKey(now) && key >= dayKey(e.start) && key < dayKey(e.due));
    if (log.length) logged.add(e.taskId);
    if (log.some((key) => key >= from && key <= until)) tried.add(e.taskId);
    if (e.after === undefined) {
      if (e.due <= now) row.pending++;
    } else if (e.recorded && within(e.recorded)) {
      if (!log.length) { row.unlogged++; continue; }
      row.measured++;
      if (e.after === e.before) row.unchanged++;
      else if ((e.after > e.before) === (e.direction === "higher")) row.improved++;
      if (!row.result || e.recorded > (row.result.recorded ?? 0)) row.result = e;
    }
  }
  for (const t of tasks.values()) {
    const row = rows.get(t.docId)!;
    if (tried.has(t.id) || (t.repeat ? t.log.some(within) : t.done && within(t.doneAt))) row.applied++;
    if (!t.done && !t.paused && !t.log.length && !logged.has(t.id)) row.toTry++;
  }
  for (const assessment of data.assessments) {
    const row = rows.get(assessment.docId);
    if (!row || assessment.at > now) continue;
    row.answer = assessment.status;
    if (!within(assessment.at)) continue;
    row.assessed = 1;
    if (assessment.status === "yes") row.met = 1;
  }
  const totals = blank();
  const items = [...rows.values()].filter(hasEvidence);
  const fields = Object.keys(totals) as (keyof Returns)[];
  for (const item of items) {
    if (timeSpent(item)) item.timedActions = item.applied;
    for (const k of fields) totals[k] += item[k];
  }
  items.sort((a, b) => timeSpent(b) - timeSpent(a) || b.applied - a.applied || a.title.localeCompare(b.title));
  return { totals, items, pending: [...rows.values()].find((r) => r.pending > 0) };
}

export function readingRoi(data: Evidence, now: number, period: Period) {
  const start = period === "all" ? 0 : daysLater(now, 1 - period);
  const previous = period === "all" ? undefined : collect(data, daysLater(start, -period), start, now).totals;
  return { ...collect(data, start, now + 1, now), previous, start, period };
}

export type ReadingRoi = ReturnType<typeof readingRoi>;

/** Only pair actions and time for items that actually have time recorded in the window. */
export function timePerAction(totals: Returns) {
  return totals.timedActions ? timeSpent(totals) / totals.timedActions : null;
}

/** One concrete follow-up. An outstanding measurement stays visible even after a quiet month. */
export function followUp(report: ReadingRoi) {
  const { items, pending } = report;
  if (pending) return { item: pending, reason: "Your experiment is due. Record the result in the same units.", action: "Measure again" };
  const missed = items.find((item) => item.missed.length);
  if (missed) return { item: missed, reason: "Try the cards you missed before looking at the answers.", action: "Practise now", cards: missed.missed.slice(0, 40) };
  const goal = items.find((item) => item.goal && !item.answer);
  if (goal) return { item: goal, reason: "Check whether this reading delivered what you wanted.", action: "Review goal" };
  const revisit = items.find((item) => item.answer && item.answer !== "yes");
  if (revisit) return { item: revisit, reason: "Your goal is still open. Revisit the most relevant section and try one step.", action: "Open reading guide", guide: true };
  const action = items.find((item) => item.toTry);
  if (action) return { item: action, reason: "Try one of your saved actions and measure what changes.", action: "Try an experiment" };
  const first = items[0];
  if (first) return { item: first, reason: first.applied ? "Check if the change lasts when you repeat it." : "Put one idea into practice or explain it from memory.", action: "Open report" };
}
