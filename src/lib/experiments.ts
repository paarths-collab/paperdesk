// Private to this library on this device. No sync queue, task edits or duplicated task text.
// The experiment and the task have separate logs. Trying an idea needn't complete an action.
import { db, type ReaderDB } from "./db";
import { dayKey, dayStart, daysLater } from "./recall";

export interface Experiment {
  id: string;
  docId: string;
  taskId: string;
  start: number;
  due: number;
  days: 7 | 30;
  measure: string;
  direction: "higher" | "lower";
  before: number;
  log: string[];
  after?: number;
  recorded?: number;
  decision?: "keep" | "adjust" | "stop";
}

const PREFIX = "learning:experiment:";
export const experimentPrefix = (docId: string) => PREFIX + encodeURIComponent(docId) + ":";
const keyFor = (e: Experiment) => experimentPrefix(e.docId) + e.id;
type Plan = Pick<Experiment, "docId" | "taskId" | "days" | "measure" | "before" | "direction">;

function read(row?: { key: string; value: unknown }): Experiment | undefined {
  const e = row?.value as Experiment | undefined;
  if (!e || typeof e.docId !== "string" || typeof e.id !== "string" || typeof e.taskId !== "string" ||
    !e.docId || !e.taskId || !e.id || row?.key !== keyFor(e) || !Number.isFinite(e.start) || !Number.isFinite(e.due) ||
    (e.days !== 7 && e.days !== 30) || !Number.isFinite(e.before) || (e.after !== undefined && !Number.isFinite(e.after)) ||
    typeof e.measure !== "string" || !Array.isArray(e.log) || (e.direction !== "higher" && e.direction !== "lower")) return;
  return e;
}

async function list(d: ReaderDB, prefix: string): Promise<Experiment[]> {
  const rows = await d.meta.where("key").startsWith(prefix).toArray();
  return rows.map(read).filter((e): e is Experiment => !!e).sort((a, b) => a.due - b.due);
}

export const itemExperiments = (docId: string) => list(db(), experimentPrefix(docId));
/** Single local scan for Insights. Its caller filters against the live library and tasks. */
export const allExperiments = () => list(db(), PREFIX);

/** Open results due by the given time, including overdue ones. Hide tasks and items in Trash. */
export async function dueExperiments(now = Date.now()): Promise<Experiment[]> {
  const d = db();
  const open = (await list(d, PREFIX)).filter((e) => e.after === undefined && e.due <= now);
  if (!open.length) return [];
  const [tasks, docs] = await Promise.all([d.tasks.bulkGet(open.map((e) => e.taskId)), d.docs.bulkGet(open.map((e) => e.docId))]);
  return open.filter((e, i) => docs[i] && !docs[i]?.deleted && tasks[i]?.docId === e.docId && !tasks[i]?.deleted);
}

async function checkTask(d: ReaderDB, p: Plan) {
  const [task, doc] = await Promise.all([d.tasks.get(p.taskId), d.docs.get(p.docId)]);
  if (!doc || doc.deleted || !task || task.deleted || task.docId !== p.docId) throw new Error("Choose an action from this item.");
}

export async function startExperiment(p: Plan, now = Date.now()): Promise<Experiment> {
  const measure = p.measure.trim();
  if (!measure || measure.length > 100 || !Number.isFinite(p.before) || (p.days !== 7 && p.days !== 30) ||
    (p.direction !== "higher" && p.direction !== "lower")) throw new Error("Enter a measure and a starting value.");
  const d = db();
  return d.transaction("rw", [d.meta, d.docs, d.tasks], async () => {
    await checkTask(d, p);
    const existing = await list(d, experimentPrefix(p.docId));
    if (existing.some((e) => e.taskId === p.taskId && e.after === undefined)) throw new Error("This action already has an experiment.");
    const value: Experiment = {
      id: crypto.randomUUID(), docId: p.docId, taskId: p.taskId, days: p.days,
      measure, direction: p.direction, before: p.before, start: now, due: daysLater(now, p.days), log: [],
    };
    await d.meta.add({ key: keyFor(value), value });
    return value;
  });
}

// Read the current record in the same transaction so two tabs can't lose each other's entries.
function change(e: Experiment, update: (current: Experiment) => Experiment) {
  const d = db(), key = keyFor(e);
  return d.transaction("rw", [d.meta, d.docs, d.tasks], async () => {
    const current = read(await d.meta.get(key));
    if (!current || current.after !== undefined) throw new Error("This experiment is no longer open.");
    await checkTask(d, current);
    const value = update(current);
    await d.meta.put({ key, value });
    return value;
  });
}

export const setExperimentDay = (e: Experiment, at: number, tried: boolean, now = Date.now()) =>
  change(e, (current) => {
    if (!Number.isFinite(at) || dayStart(at) < dayStart(current.start) || dayStart(at) > dayStart(now) || dayStart(at) >= current.due)
      throw new Error("Choose a day of this experiment up to today.");
    const log = new Set(current.log);
    if (tried) log.add(dayKey(at)); else log.delete(dayKey(at));
    return { ...current, log: [...log].sort() };
  });

export const recordResult = (e: Experiment, after: number, decision: NonNullable<Experiment["decision"]>, now = Date.now()) =>
  change(e, (current) => {
    if (now < current.due) throw new Error("This experiment is still running.");
    if (!Number.isFinite(after) || !["keep", "adjust", "stop"].includes(decision)) throw new Error("Enter a result and choose what to do next.");
    return { ...current, after, recorded: now, decision };
  });

export const removeExperiment = (e: Experiment) => db().meta.delete(keyFor(e));
