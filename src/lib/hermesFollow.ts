// An accepted action stays a normal Paperdesk task. Only this device knows to ask how it went.
import { db } from "./db";
import { looseDoc } from "./feeds/loose";
import { HERMES_FOLLOWUPS, readHermesMemory, recordHermesFeedback } from "./hermesMemory";
import type { Doc, Task } from "./types";

export type ActionFeedback = "helpful" | "unhelpful" | "too-long";
// Keep the list bounded even if actions are deleted or never attempted.
const MAX_PENDING = 100;

async function pending(): Promise<string[]> {
  const ids = (await db().meta.get(HERMES_FOLLOWUPS))?.value;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

const allowed = (doc?: Doc) => !!doc && !doc.noAi && !doc.deleted;
const enabled = async () => (await readHermesMemory()).enabled && (await db().settings.get("me"))?.ai?.enabled !== false;
// Ending a habit isn't evidence of having tried it. Its ticks are.
const finished = (task: Task) => !task.deleted && (task.repeat ? task.log.length > 0 : task.done);

export async function trackHermesTask(task: Task): Promise<void> {
  if (!task.id || !task.docId || task.deleted) return;
  const d = db();
  await d.transaction("rw", d.meta, d.docs, d.settings, async () => {
    // A task can be the first thing that causes an item in a feed to join the library.
    if (!await enabled() || !allowed(await d.docs.get(task.docId) ?? await looseDoc(task.docId))) return;
    const ids = await pending();
    if (!ids.includes(task.id)) await d.meta.put({ key: HERMES_FOLLOWUPS, value: [...ids, task.id].slice(-MAX_PENDING) });
  });
}

async function remove(id: string, ids: string[]): Promise<void> {
  const rest = ids.filter((i) => i !== id);
  if (rest.length) await db().meta.put({ key: HERMES_FOLLOWUPS, value: rest });
  else await db().meta.delete(HERMES_FOLLOWUPS);
}

/** Undoing a save also cancels the question, even if the task is later restored. */
export async function forgetHermesTask(id: string): Promise<void> {
  const d = db();
  await d.transaction("rw", d.meta, async () => {
    const ids = await pending();
    if (ids.includes(id)) await remove(id, ids);
  });
}

/** Resolve the current wording only on Home. No quotes, titles or task text are copied to memory. */
export async function hermesFollowUp(tasks: Task[], docs: Doc[]): Promise<Task | null> {
  if (!tasks.some(finished) || !await enabled()) return null;
  const ids = new Set(await pending());
  if (!ids.size) return null;
  const sources = new Set(docs.filter(allowed).map((doc) => doc.id));
  return tasks.find((t) => ids.has(t.id) && sources.has(t.docId) && finished(t)) ?? null;
}

/** Consume and count in one transaction. A second tab or a second tap cannot count the same answer twice. */
export async function answerHermesFollowUp(shown: Task, rating: ActionFeedback | null): Promise<boolean> {
  const d = db();
  return d.transaction("rw", d.meta, d.tasks, d.docs, d.settings, async () => {
    const ids = await pending();
    if (!ids.includes(shown.id) || !await enabled()) return false;
    const task = await d.tasks.get(shown.id);
    if (!task || !finished(task) || task.docId !== shown.docId || task.text !== shown.text || !allowed(await d.docs.get(task.docId))) return false;
    if (rating) await recordHermesFeedback("action", rating);
    await remove(shown.id, ids);
    return true;
  });
}
