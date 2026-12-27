// No transcript, embedding or copy of the library. The same calculation powers
// the daily plan, the local guide and the (separately opt-in) coaching summary.
import { stillChecking } from "./aiHold";
import { db } from "./db";
import { allExperiments } from "./experiments";
import { readGoalOutcome } from "./goalOutcome";
import { hermesContext, hermesPreference, type HermesMemory } from "./hermesMemory";
import { sittings } from "./learn";
import { savedGoal } from "./readingGoal";
import { daysLater } from "./recall";
import { isForToday, isTicked } from "./tasks";
import { useLive } from "./useLive";

export interface Patterns {
  minutes: number;
  priority: "recall" | "apply" | "stretch" | "steady";
  reason: string;
  guidance: string;
  evidence: string[];
  summary: string;
  // Local navigation only. Never part of the model input.
  weakItem?: string;
  openItem?: string;
  next?: "practice" | "actions" | "report";
}

export async function studyPatterns(m: HermesMemory, item = "", now = Date.now()): Promise<Patterns | null> {
  if (!m.enabled || !m.learn) return null;
  const d = db(), since = Math.max(daysLater(now, -89), m.since);
  const valid = (at: number) => at >= since && at <= now;
  const [sessions, cards, tasks, trials, checking] = await Promise.all([
    d.sessions.where("start").between(since, now, true, true).toArray(),
    d.cards.where("updatedAt").aboveOrEqual(since).toArray(),
    d.tasks.where("updatedAt").aboveOrEqual(since).toArray(),
    allExperiments(), stillChecking(),
  ]);
  const measured = trials.filter(e => valid(e.recorded ?? 0) && e.log.length > 0 && e.after !== undefined);
  const ids = new Set([item, ...measured.map(e => e.docId), ...sessions.map(s => s.docId), ...cards.map(c => c.docId), ...tasks.map(t => t.docId)]);
  ids.delete("");
  const docs = await d.docs.bulkGet([...ids]);
  const allowed = new Set(docs.flatMap(row => row && !row.deleted && !row.noAi && (!checking || row.noAi === false) ? [row.id] : []));
  if (item && !allowed.has(item)) return null;
  const visits = sittings(sessions.filter(s => allowed.has(s.docId) && valid(s.end))).filter(s => s.ms >= 60_000);
  const times = visits.slice(-30).map(v => v.ms).sort((a, b) => a - b);
  const minutes = times.length >= 3 ? Math.max(1, Math.round(times[Math.floor(times.length / 2)] / 60_000)) : 0;
  const rows = cards.filter(c => allowed.has(c.docId) && !c.deleted && !c.suspended);
  const reviews = rows.flatMap(c => c.history.filter(h => valid(h.at)).map(h => ({ ...h, docId: c.docId })))
    .sort((a, b) => b.at - a.at);
  const local = item ? reviews.filter(h => h.docId === item) : [];
  const useItem = local.length >= 3;
  const sample = (useItem ? local : reviews).slice(0, 20);
  const missed = sample.filter(r => r.grade === "again").length;
  const weakItem = rows.filter(c => c.history.at(-1)?.grade === "again" && valid(c.last))
    .sort((a,b) => b.last - a.last)[0]?.docId;
  const actions = tasks.filter(t => allowed.has(t.docId) && !t.deleted && !t.paused && valid(t.created));
  const open = actions.filter(t => !t.done && isForToday(t, now) && !isTicked(t, now));
  const tried = actions.filter(t => t.repeat ? t.log.some(valid) : t.done && valid(t.doneAt));
  const linked = await d.tasks.bulkGet(measured.map(e => e.taskId));
  const results = measured.filter((e, i) => allowed.has(e.docId) && linked[i]?.docId === e.docId && !linked[i]?.deleted);
  const improved = results.filter(e => e.direction === "higher" ? e.after! > e.before : e.after! < e.before).length;
  const current = docs.find(row => row?.id === item);
  const goal = current && savedGoal(current);
  const outcome = goal && await readGoalOutcome(item, goal);
  const struggle = outcome && valid(outcome.at) && outcome.status !== "yes";
  const ratings = visits.filter(v => v.understood && (!item || v.docId === item)).slice(-5);
  const lost = ratings.filter(v => v.understood <= 2).length;
  const evidence: string[] = [];
  const facts: string[] = [];
  if (minutes) {
    evidence.push(`Typical session · ${minutes} min across ${times.length} visits`);
    facts.push(`Typical session ${minutes} min.`);
  }
  if (sample.length) {
    const scope = useItem ? "on this item" : "across the library";
    evidence.push(`Missed ${missed} of the last ${sample.length} reviews ${scope}`);
    facts.push(`Missed ${missed}/${sample.length} recent reviews ${scope}.`);
  }
  if (lost) {
    evidence.push(`Rated understanding 1–2 out of 5 in ${lost} of ${ratings.length} recent visits`);
    facts.push(`Low understanding in ${lost}/${ratings.length} rated visits.`);
  }
  if (actions.length) {
    evidence.push(`Tried ${tried.length} of ${actions.length} actions · ${open.length} due`);
    facts.push(`Tried ${tried.length}/${actions.length} actions, ${open.length} due.`);
  }
  if (results.length) {
    evidence.push(`${improved} of ${results.length} experiments moved in the intended direction`);
    facts.push(`${improved}/${results.length} experiments moved toward target.`);
  }
  if (struggle) evidence.push("You marked this goal as still in progress");
  if (!evidence.length || d !== db()) return null;

  let priority: Patterns["priority"] = "steady", next: Patterns["next"];
  let reason = minutes ? `Your typical session lasts ${minutes} minutes.` : "Still learning from your practice.";
  let guidance = "Try a single idea, then check what you remember.";
  if (lost >= 2 || (sample.length >= 3 && missed / sample.length >= 0.3)) {
    priority = "recall"; next = "practice";
    reason = lost >= 2 ? `You rated ${lost} recent visits hard to follow.` : `You missed ${missed} of ${sample.length} recent reviews${useItem ? " here" : ""}.`;
    guidance = "Use a short example and one recall question before moving on.";
  } else if (open.length >= 2 || struggle || (results.length > 0 && improved === 0)) {
    priority = "apply"; next = open.length >= 2 ? "actions" : "report";
    reason = open.length >= 2 ? `You have ${open.length} actions due.` : struggle ? "You’re still working toward this goal." : "Your last experiments missed their targets.";
    guidance = open.length >= 2 ? "Break an existing action into a two-minute step. Avoid adding more work."
      : "Change one thing in the next experiment and measure the result.";
  } else if (sample.length >= 5 && missed / sample.length <= 0.1 && !lost) {
    priority = "stretch";
    reason = `You recalled ${sample.length - missed} of ${sample.length} recent answers.`;
    guidance = "Test the idea in a new situation and look for a counterexample.";
  }
  // Only fixed phrases and counts are eligible. Goals, topic names, measures,
  // task titles, session dates, document IDs and answers cannot enter this text.
  const advice = m.difficulty === "auto" ? guidance : "";
  const summary = [advice, ...facts].filter(Boolean).join(" ");
  return { priority, guidance, reason, summary, minutes, evidence, weakItem, openItem: open[0]?.docId, next };
}

export function usePatterns(m: HermesMemory, item = "") {
  return useLive(() => studyPatterns(m, item).catch(() => null), [m.enabled, m.learn, m.since, m.difficulty, item], null);
}

/** A local-only mode must not leak a preference inferred from study history. */
export function coachDetails(m: HermesMemory, patterns: Patterns | null) {
  const explicit = hermesPreference(m);
  const shared = m.enabled && m.learn && m.shareLearning && patterns;
  const preferred = !shared || explicit !== "auto" ? explicit :
    shared.priority === "recall" ? "card" : shared.priority === "apply" || shared.priority === "stretch" ? "action" : "auto";
  const base = hermesContext(m);
  const memory = shared ? [base, shared.summary].filter(Boolean).join("\n").slice(0, 1200) : base;
  return { preferred, memory } as const;
}
