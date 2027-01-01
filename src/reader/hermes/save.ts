import { db } from "../../lib/db";
import type { HermesSuggestion } from "../../lib/hermesContract";
import { forgetHermesTask, trackHermesTask } from "../../lib/hermesFollow";
import { recordHermesFeedback } from "../../lib/hermesMemory";
import { daysLater } from "../../lib/recall";
import { addCard, addTask, listCards, listTasks, removeCard, removeKept, removeTask } from "../../lib/study";
import { dayMark } from "../../lib/tasks";
import { keepPlace } from "../../ui/actions/places";
import type { Passage } from "./HermesCoach";

export function sourceRange(passage: Passage, quote: string): [number, number] {
  const i = passage.words.indexOf(quote);
  if (i < 0 || !quote) throw new Error("This quote wasn’t found in the passage.");
  const offset = (n: number) => passage.at + (passage.back?.(n) ?? n);
  return [offset(i), offset(i + quote.length - 1) + 1];
}

const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
const same = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();

/** Save the item together with its source. Never turn an unanswered proposal into an action. */
export async function accept(docId: string, passage: Passage, suggestion: HermesSuggestion, tomorrow: boolean, helpful: boolean) {
  const d = db(), { kind, quote, title, answer } = suggestion, { highlightId } = passage;
  const [offset] = sourceRange(passage, quote);
  if (kind === "card") return d.transaction("rw", [d.cards, d.meta, d.outbox], async () => {
    if ((await listCards(docId)).some((c) => same(c.front, title))) throw new Error("You already have this question for this item.");
    const card = await addCard({ docId, highlightId, front: title.trim(), back: answer.trim(), kind: "basic", context: quote, source: "ai" });
    if (helpful) await recordHermesFeedback("card", "helpful");
    return () => removeCard(card.id);
  });
  if (kind !== "action") throw new Error("There’s nothing to save.");
  const tables = [d.tasks, d.docs, d.kept, d.meta, d.settings, d.outbox];
  return d.transaction("rw", tables, async () => {
    if ((await listTasks(docId)).some((t) => !t.done && same(t.text, title))) throw new Error("This action is already on your list.");
    const task = await addTask({ docId, highlightId, text: tidy(title), due: dayMark(daysLater(Date.now(), tomorrow ? 1 : 0)) });
    const place = await keepPlace(docId, task.id, { offset, snippet: quote });
    await trackHermesTask(task);
    return () => d.transaction("rw", tables, async () => {
      await forgetHermesTask(task.id);
      await removeTask(task.id);
      await removeKept(place.id);
    });
  });
}
