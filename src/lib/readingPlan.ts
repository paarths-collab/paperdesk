// A suggested use of the time available. All the evidence comes from the local library.
import { canSpoil } from "./aiContext";
import { isLater } from "./bring/lists/mark";
import { conceptKey, mention } from "./concepts";
import { full, keyTerms } from "./gist";
import { daysLater } from "./recall";
import { isForToday, isReminded, isTicked } from "./tasks";
import type { Card, Doc, Task } from "./types";

export const usable = (d: Doc) => !d.deleted && !d.noAi && !isLater(d);
export const finishedReading = (d: Doc) => d.done || d.progress > 0.97;
const sameFolder = (a: Doc, b: Doc) => !!a.folderId && a.folderId === b.folderId;
const labels = (d: Doc) => [d.title, d.goal, ...d.tags].join(" ");
const common = new Set("read reading book chapter article learn learning understand study improve help practice practise explain want need make example introduction answer question means called important".split(" "));

/** Match whole words, with the same spelling and plural rules as the knowledge map. */
function terms(text: string) {
  const found = new Map<string, string>();
  for (const word of text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (!full(word) || word.length > 40) continue;
    const key = conceptKey(word);
    if (key && !common.has(key)) found.set(key, word);
  }
  return found;
}

export interface Match { doc: Doc; reason: string; score: number; place?: { offset: number; snippet: string } }
export interface Connections { previous?: Match; next?: Match; missed: Card[] }

/** A successful retry closes a gap. Keep the question, never its answer, as evidence for the next read. */
export function missedRecently(cards: readonly Card[], now: number): Card[] {
  const since = daysLater(now, -7);
  return cards.filter((c) => {
    const last = c.history.at(-1);
    return !c.deleted && !c.suspended && last?.grade === "again" && last.at >= since && last.at <= now;
  }).sort((a, b) => b.history.at(-1)!.at - a.history.at(-1)!.at);
}

/** The source of each match is shown. Folder membership alone is not evidence for a recommendation. */
export function connectionsFor(item: Doc, docs: readonly Doc[], cards: readonly Card[], now: number, passage = ""): Connections {
  if (!usable(item)) return { missed: [] };
  const missed = missedRecently(cards.filter((c) => c.docId === item.id), now).slice(0, 5);
  const gap = terms(missed.map((c) => c.front.split("\n")[0].replace(/\{\{.+?\}\}/g, " ").slice(0, 240)).join(" "));
  const goal = terms((item.goal || "").slice(0, 600));
  const topic = terms([item.title, ...item.tags, ...keyTerms(passage.slice(-1200), 6, item.lang)].join(" "));
  const tags = new Set(item.tags.map(conceptKey).filter(Boolean));
  const out: Connections = { missed };
  let earlierTerms: string[] = [];
  if (!gap.size && !goal.size && !topic.size && !tags.size) return out;
  for (const d of docs) {
    if (d.id === item.id || !usable(d)) continue;
    const tag = d.tags.find((t) => tags.has(conceptKey(t)));
    const heading = terms(labels(d));
    const body = canSpoil(d) ? new Map<string, string>() : terms((d.summary || d.text).slice(0, 480));
    const shared = (from: Map<string, string>, minLength: number) => {
      const hits = [...from].filter(([key]) => heading.has(key) || body.has(key));
      return hits.length > 1 || hits.some(([key]) => heading.has(key) || key.length >= minLength) ? hits : [];
    };
    const gaps = shared(gap, 7), goals = shared(goal, 5), topics = shared(topic, 8);
    const first = gaps.length ? gaps : goals.length ? goals : topics;
    if (!tag && !first.length) continue;
    const words = first.slice(0, 2).map(([, raw]) => "“" + raw + "”").join(" and ");
    const reason = gaps.length ? "From a missed question about " + words : goals.length ? "Matches your goal through " + words
      : tag ? "Also tagged “" + tag + "”" : "Also covers " + words;
    const score = Math.min(gaps.length, 3) * 6 + Math.min(goals.length, 3) * 5 + Math.min(topics.length, 3) +
      (tag ? 4 : 0) + (sameFolder(item, d) ? 3 : 0) + (first.some(([key]) => heading.has(key)) ? 2 : 0);
    const group = finishedReading(d) || d.progress > 0.02 ? "previous" : "next", best = out[group];
    if (!best || score > best.score || (score === best.score && d.openedAt > best.doc.openedAt)) {
      out[group] = { doc: d, score, reason: reason + (sameFolder(item, d) ? " · Same folder" : "") };
      if (group === "previous") earlierTerms = first.map(([key]) => key);
    }
  }
  // Jump to a real mention when possible. Never send the reader ahead in an unfinished book.
  const previous = out.previous;
  if (previous && earlierTerms.length && !canSpoil(previous.doc)) {
    const text = previous.doc.text.slice(0, 6000), hit = mention(text, earlierTerms, previous.doc.lang);
    if (hit) previous.place = { offset: hit[0], snippet: text.slice(hit[0], hit[1]) };
  }
  return out;
}

export function forToday(tasks: readonly Task[], docs: readonly Doc[], focus: Doc | undefined, now: number): Task[] {
  const visible = new Map(docs.filter(usable).map((d) => [d.id, d]));
  const related = (id: string) => {
    const d = visible.get(id);
    if (!focus || !d) return 0;
    return d.id === focus.id ? 2 : sameFolder(d, focus) || d.tags.some((tag) => focus.tags.includes(tag)) ? 1 : 0;
  };
  const priority = (t: Task) => (isReminded(t, now) ? 10 : isForToday(t, now) ? 5 : 0) + related(t.docId);
  return tasks.filter((t) => !t.deleted && !t.done && !t.paused && !isTicked(t, now) && (!t.docId || visible.has(t.docId)) &&
    (isForToday(t, now) || isReminded(t, now) || (!t.repeat && !t.due && related(t.docId))))
    .sort((a, b) => priority(b) - priority(a) || a.due - b.due);
}

/** Minutes to spend starting an action are a time box, not a prediction of its duration. */
export function allocateTime(minutes: number, reading: number, due: number, actions: number, measurements: number) {
  const budget = Math.max(0, Math.floor(minutes));
  let left = budget;
  const measure = Math.min(left, measurements, 2);
  left -= measure;
  const reserve = reading > 0 ? Math.min(left, Math.max(1, Math.floor(left / 3))) : 0;
  const actionCount = Math.min(actions, budget >= 15 ? 2 : 1, left - reserve);
  const reviewLimit = Math.min(left - reserve - actionCount, reading || actionCount ? Math.ceil(budget / 3) : left);
  const cards = Math.min(due, Math.floor(reviewLimit * 60 / 25)), review = Math.ceil(cards * 25 / 60);
  left -= review;
  const perAction = actionCount ? Math.min(5, Math.floor((left - reserve) / actionCount)) : 0;
  const read = Math.min(reading, left - perAction * actionCount);
  return { measure, cards, review, actionCount, perAction, read };
}
