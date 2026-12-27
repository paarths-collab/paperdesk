// A suggested use of the time available. All the evidence comes from the local library.
import { canSpoil } from "./aiContext";
import { isLater } from "./bring/lists/mark";
import { conceptKey, mention } from "./concepts";
import { full, keyTerms } from "./gist";
import { daysLater } from "./recall";
import { stem } from "./stem";
import { isForToday, isReminded, isTicked } from "./tasks";
import type { Card, Doc, Task } from "./types";

export const usable = (d: Doc) => !d.deleted && !d.noAi && !isLater(d);
export const finishedReading = (d: Doc) => d.done || d.progress > 0.97;
const sameFolder = (a: Doc, b: Doc) => !!a.folderId && a.folderId === b.folderId;
const labels = (d: Doc) => [d.title, d.goal, ...d.tags].join(" ");
const common = new Set("read reading book chapter article learn learning understand study improve help practice practise explain want need make example introduction answer question means called important".split(" "));

/** Keep real words for citations. Match their different forms using the library's search rules. */
function terms(text: string) {
  const found = new Map<string, string>();
  for (const word of text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (!full(word) || word.length > 40) continue;
    const key = conceptKey(word);
    if (key && !common.has(key)) found.set(key.endsWith("us") ? key : stem(key), word);
  }
  return found;
}

// A new library snapshot gives each changed item a new object. Scrolling through a book
// should only have to tokenize the changing passage, not the whole library again.
const previews = new WeakMap<Doc, { heading: Map<string, string>; body: Map<string, string> | null }>();
function evidenceFrom(d: Doc) {
  const cached = previews.get(d);
  if (cached) return cached;
  const heading = terms(labels(d).slice(0, 1200));
  const body = canSpoil(d) ? null : terms((d.summary || d.text).slice(0, 480));
  const value = { heading, body };
  previews.set(d, value);
  return value;
}

export interface Match {
  doc: Doc;
  reason: string;
  score: number;
  evidence: "interest" | "missed" | "goal" | "passage" | "tag" | "topic" | "folder";
  terms: string[];
  place?: { offset: number; snippet: string };
}
export interface Connections { previous?: Match; next?: Match; missed: Card[] }

/** A successful retry closes a gap. Keep the question, never its answer, as evidence for the next read. */
export function missedRecently(cards: readonly Card[], now: number): Card[] {
  const since = daysLater(now, -7);
  return cards.filter((c) => {
    const last = c.history.at(-1);
    return !c.deleted && !c.suspended && last?.grade === "again" && last.at >= since && last.at <= now;
  }).sort((a, b) => b.history.at(-1)!.at - a.history.at(-1)!.at);
}

export interface ReadingContext {
  passage?: string;
  interest?: string;
  folderOnly?: boolean;
  /** An explicit project can include misses from other items in this folder. */
  project?: boolean;
}

/** Query the library list, never entire books. In particular, do not disclose a plot through a match or excerpt. */
export function rankReading(item: Doc, docs: readonly Doc[], cards: readonly Card[], now: number, context: ReadingContext = {}) {
  const matches: Match[] = [];
  if (!usable(item)) return { matches, missed: [] as Card[] };
  const sources = new Set([item.id]);
  if (context.project && item.folderId) {
    for (const d of docs) if (usable(d) && sameFolder(item, d)) sources.add(d.id);
  }
  const missed = missedRecently(cards.filter((c) => sources.has(c.docId)), now).slice(0, context.project ? 12 : 5);
  const gap = terms(missed.map((c) => c.front.split("\n")[0].replace(/\{\{.*?(?:\}\}|$)/g, " ").slice(0, 240)).join(" "));
  const goal = terms((item.goal || "").slice(0, 600));
  const topic = terms([item.title, ...item.tags].join(" "));
  const passage = terms(keyTerms(context.passage?.slice(-1200) ?? "", 6, item.lang).join(" "));
  const interest = terms(context.interest?.slice(0, 100) ?? "");
  const tags = new Set(item.tags.map(conceptKey).filter(Boolean));
  const selectedTag = context.interest && conceptKey(context.interest);
  if (!(gap.size || goal.size || topic.size || passage.size || selectedTag || tags.size || context.folderOnly)) return { matches, missed };
  for (const d of docs) {
    if (d.id === item.id || !usable(d)) continue;
    const project = sameFolder(item, d);
    if (context.folderOnly && !project) continue;
    const tag = d.tags.find((t) => tags.has(conceptKey(t)));
    const { heading, body } = evidenceFrom(d);
    const shared = (from: Map<string, string>, minLength: number) => {
      const hits = [...from].filter(([key]) => heading.has(key) || body?.has(key));
      return hits.length > 1 || hits.some(([key, raw]) => heading.has(key) || raw.length >= minLength) ? hits : [];
    };
    const interests = shared(interest, 4);
    if (selectedTag && !interests.length && d.tags.some((t) => conceptKey(t) === selectedTag)) interests.push([selectedTag, context.interest!]);
    if (context.interest && !interests.length) continue;
    const gaps = shared(gap, 7), goals = shared(goal, 5), here = shared(passage, 7), topics = shared(topic, 8);
    const evidence: Match["evidence"] = gaps.length ? "missed" : goals.length ? "goal" : here.length ? "passage"
      : interests.length ? "interest" : tag ? "tag" : topics.length ? "topic" : "folder";
    // A folder alone is evidence only when someone explicitly asks to read that folder.
    if (evidence === "folder" && !context.folderOnly) continue;
    const first = ({ missed: gaps, goal: goals, passage: here, interest: interests, topic: topics, tag: [], folder: [] })[evidence];
    const words = evidence === "tag" && tag ? [tag] : first.slice(0, 2).map(([, raw]) => raw);
    const why = { missed: "From a missed question about ", goal: "From your goal · ", passage: "Also in this passage · ",
      interest: "Matches your topic · ", tag: "Also tagged ", topic: "Also covers ", folder: "In your selected folder" }[evidence];
    const reason = why + words.map((w) => "“" + w + "”").join(" and ");
    const score = Math.min(gaps.length, 3) * 10 + Math.min(goals.length, 3) * 6 + Math.min(here.length, 3) * 5 +
      Math.min(interests.length, 3) * 8 + Math.min(topics.length, 3) + (tag ? 4 : 0) + (project ? 3 : 0) +
      (first.some(([key]) => heading.has(key)) ? 2 : 0);
    matches.push({ doc: d, score, reason: reason + (project && evidence !== "folder" ? " · Same folder" : ""), terms: words, evidence });
  }
  matches.sort((a, b) => b.score - a.score || b.doc.openedAt - a.doc.openedAt || a.doc.words - b.doc.words);
  return { matches, missed };
}

/** Only find quotations for a small set of matches that are actually shown. */
export function matchPassage(match: Match) {
  if (!usable(match.doc) || canSpoil(match.doc) || !match.terms.length) return undefined;
  const text = match.doc.text.slice(0, 6000);
  const hit = mention(text, match.terms.map(conceptKey), match.doc.lang);
  return hit ? { offset: hit[0], snippet: text.slice(hit[0], hit[1]) } : undefined;
}

export function connectionsFor(item: Doc, docs: readonly Doc[], cards: readonly Card[], now: number, passage = ""): Connections {
  const { matches, missed } = rankReading(item, docs, cards, now, { passage });
  const previous = matches.find(({ doc }) => finishedReading(doc) || doc.progress > 0.02);
  const next = matches.find(({ doc }) => !finishedReading(doc) && doc.progress <= 0.02);
  if (previous) previous.place = matchPassage(previous);
  return { missed, ...(previous && { previous }), ...(next && { next }) };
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
export function allocateTime(minutes: number, reading: number, due: number, actions: number, measurements: number, priority?: "recall" | "apply" | "stretch" | "steady") {
  const budget = Math.max(0, Math.floor(minutes));
  let left = budget;
  const measure = Math.min(left, measurements, 2);
  left -= measure;
  const reserve = reading > 0 ? Math.min(left, Math.max(1, Math.floor(left / 3))) : 0;
  const actionCount = Math.min(actions, budget >= 15 && priority !== "apply" ? 2 : 1, left - reserve);
  const reviewLimit = Math.min(left - reserve - actionCount, reading || actionCount ? Math.ceil(budget / (priority === "recall" ? 2 : 3)) : left);
  const cards = Math.min(due, Math.floor(reviewLimit * 60 / 25)), review = Math.ceil(cards * 25 / 60);
  left -= review;
  const perAction = actionCount ? Math.min(priority === "apply" ? 2 : 5, Math.floor((left - reserve) / actionCount)) : 0;
  const read = Math.min(reading, left - perAction * actionCount);
  return { measure, cards, review, actionCount, perAction, read };
}
