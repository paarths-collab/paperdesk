// Saved evidence for one item. Checks measure answers, reviews measure repetitions,
// and application needs a tick or a day the reader actually tried the idea.
import { db } from "./db";
import { itemExperiments } from "./experiments";
import { questionsAlone, sittings } from "./learn";
import { isDue } from "./recall";
import { listCards, listKept, listTasks } from "./study";

export async function learningEvidence(docId: string) {
  const [sessions, cards, tasks, notes, experiments] = await Promise.all([
    db().sessions.where("docId").equals(docId).toArray(), listCards(docId), listTasks(docId),
    listKept(docId, "recall-note"), itemExperiments(docId),
  ]);
  return { sessions, cards, tasks, notes, experiments };
}

// Re-evaluate what is due as time passes without remounting the forms or rereading the database.
export function learningReport(evidence: Awaited<ReturnType<typeof learningEvidence>>, now = Date.now()) {
  const { sessions, cards, tasks, notes, experiments } = evidence;
  const visits = sittings(sessions);
  // A practice session also has asked/right. Count that only via the card's own review history.
  const checks = [...visits, ...questionsAlone(sessions)];
  const asked = checks.reduce((n, v) => n + v.asked, 0), right = checks.reduce((n, v) => n + Math.min(v.asked, v.right), 0);
  const reviews = cards.reduce((n, c) => n + c.reviews, 0), remembered = cards.reduce((n, c) => n + Math.min(c.reviews, c.right), 0);
  const active = cards.filter((c) => !c.suspended);
  const missed = active.filter((c) => c.history.at(-1)?.grade === "again").sort((a, b) => b.last - a.last);
  const due = active.filter((c) => isDue(c, now)).length;
  const tried = new Set(experiments.filter((e) => e.log.length).map((e) => e.taskId));
  const applied = tasks.filter((t) => tried.has(t.id) || (t.repeat ? t.log.length > 0 : t.done));
  const running = new Set(experiments.filter((e) => e.after === undefined).map((e) => e.taskId));
  const available = tasks.filter((t) => !running.has(t.id));
  const open = experiments.filter((e) => e.after === undefined);
  const results = experiments.filter((e) => e.after !== undefined).sort((a, b) => (b.recorded ?? 0) - (a.recorded ?? 0));
  const latest = sessions.filter((s) => !s.deleted && s.understood).sort((a, b) => b.end - a.end)[0]?.understood;
  const explanations = [...notes].sort((a, b) => b.updatedAt - a.updatedAt).flatMap(({ data }) => {
    const note = data as { text?: unknown; section?: unknown } | null;
    if (typeof note?.text !== "string" || !note.text.trim()) return [];
    return [{ text: note.text.trim(), section: typeof note.section === "string" ? note.section : "" }];
  });
  const dueTrial = open.find((e) => e.due <= now && tasks.some((task) => task.id === e.taskId));
  const next = dueTrial ? "Measure the result below using the same unit as your starting value."
    : missed.length ? "Try answering the missed cards aloud before revealing the answers."
    : asked > right || (latest && latest <= 2) ? "Explain the part that was unclear in your own words. Then check it against the passage."
    : due ? "Practise the cards due now to see what stayed with you."
    : !asked && !reviews ? "Close the text and recall one idea. Check your answer before reading on."
    : !tasks.length ? "Choose one idea you can try today and turn it into a small action."
    : open.length ? "Log the days you try the action. Measure again at the end."
    : !results.length ? "Try one action for a week and track a change you can measure."
    : "Check whether the change lasts. Repeat the experiment under similar conditions.";
  return {
    ms: visits.reduce((n, v) => n + v.ms, 0), listen: visits.reduce((n, v) => n + v.listen, 0),
    asked, right, latest, explanations, reviews, remembered, due, missed,
    cards: active.length, saved: cards.length, tasks, applied, available, open, results, next,
    lastVisit: visits.length > 1 ? visits.at(-1) : undefined,
  };
}
