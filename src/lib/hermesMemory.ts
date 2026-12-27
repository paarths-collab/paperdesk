// Device-local choices and ratings. Recompute learning patterns from the original
// records so removing a source removes its influence. Never copy its words here.
import { db } from "./db";
import { clearGrants } from "./hermesGrants";
import type { HermesInput } from "./hermesContract";
import { useLive } from "./useLive";

type Preference = HermesInput["preferred"];
type Kind = Exclude<Preference, "auto">;
type Rating = "helpful" | "skip" | "too-long" | "unhelpful";
interface Totals { helpful: number; unhelpful: number }
interface Feedback { kind: Kind; rating: Rating }
export interface HermesMemory {
  enabled: boolean;
  prompts: boolean;
  profile: string;
  preference: Preference;
  feedback: Feedback[];
  totals?: Record<Kind, Totals>;
  learn: boolean;
  shareLearning: boolean;
  since: number;
  difficulty: "simpler" | "deeper" | "auto";
}

const MEMORY = "hermes:memory";
export const HERMES_FOLLOWUPS = "hermes:followups";
export const PROFILE_LIMIT = 600;
const RECENT = 12;
const OFF: HermesMemory = { enabled: false, prompts: false, profile: "", preference: "auto", feedback: [], learn: false, shareLearning: false, since: 0, difficulty: "auto" };

function safeCounts(raw?: Totals): Totals {
  const count = (n?: number) => n && Number.isSafeInteger(n) && n > 0 ? Math.min(1_000_000, n) : 0;
  return { helpful: count(raw?.helpful), unhelpful: count(raw?.unhelpful) };
}

function clean(raw: unknown): HermesMemory {
  const m = (raw ?? {}) as Partial<HermesMemory>;
  const feedback: Feedback[] = [];
  if (Array.isArray(m.feedback)) for (const f of m.feedback.slice(-RECENT)) {
    if ((f?.kind === "card" || f?.kind === "action") && ["helpful", "skip", "too-long", "unhelpful"].includes(f.rating))
      feedback.push({ kind: f.kind, rating: f.rating });
  }
  return {
    enabled: m.enabled === true, prompts: m.enabled === true && m.prompts === true,
    totals: m.enabled === true && m.learn === true ? { card: safeCounts(m.totals?.card), action: safeCounts(m.totals?.action) } : undefined,
    learn: m.enabled === true && m.learn === true,
    shareLearning: m.enabled === true && m.learn === true && m.shareLearning === true,
    since: typeof m.since === "number" && Number.isSafeInteger(m.since) && m.since > 0 ? m.since : 0,
    difficulty: m.difficulty === "simpler" || m.difficulty === "deeper" ? m.difficulty : "auto",
    profile: typeof m.profile === "string" ? m.profile.replaceAll("\0", "").trim().slice(0, PROFILE_LIMIT) : "",
    preference: m.preference === "card" || m.preference === "action" ? m.preference : "auto", feedback,
  };
}

export async function readHermesMemory(): Promise<HermesMemory> {
  return clean((await db().meta.get(MEMORY))?.value);
}

export function useHermesMemory(): HermesMemory {
  return useLive(() => readHermesMemory().catch(() => OFF), [], OFF);
}

/** Read and patch in one local transaction so a rating in another tab can't undo a change of consent. */
async function change(update: (m: HermesMemory) => Partial<HermesMemory> | null): Promise<void> {
  const d = db();
  await d.transaction("rw", d.meta, async () => {
    const old = clean((await d.meta.get(MEMORY))?.value), patch = update(old);
    if (!patch) return;
    if (patch.enabled === false) await d.meta.delete(HERMES_FOLLOWUPS);
    const next = clean({ ...old, ...patch });
    if (!next.enabled || next.profile !== old.profile || next.shareLearning !== old.shareLearning) await clearGrants(d);
    await d.meta.put({ key: MEMORY, value: next });
  });
}

export const saveHermesMemory = (patch: Partial<Omit<HermesMemory, "feedback">>) => change(() => patch);
export const recordHermesFeedback = (kind: Kind, rating: Rating) =>
  change((m) => {
    if (!m.enabled) return null;
    // An explicit verdict can inform future visits. Skips and length corrections
    // affect only the recent window, never a judgement about usefulness.
    const totals = m.totals;
    if (totals && (rating === "helpful" || rating === "unhelpful")) totals[kind][rating]++;
    return { feedback: [...m.feedback, { kind, rating }], totals };
  });
export const clearHermesFeedback = () => change(() => ({ feedback: [], totals: undefined }));
export const resetLearning = () => change(() => ({ since: Date.now(), difficulty: "auto", feedback: [], totals: undefined }));
export async function forgetHermesMemory(): Promise<void> {
  const d = db();
  await d.transaction("rw", d.meta, async () => {
    await clearGrants(d);
    await d.meta.bulkDelete([MEMORY, HERMES_FOLLOWUPS]);
  });
}

export function longTermFormat(m: HermesMemory): Preference {
  if (!m.enabled || !m.learn || !m.totals) return "auto";
  const { card, action } = m.totals;
  const count = (t: Totals) => t.helpful + t.unhelpful;
  // Compare only formats the person actually rated. A small prior prevents
  // one lucky suggestion from winning against many useful ones.
  if (count(card) < 3 || count(action) < 3) return "auto";
  const score = (t: Totals) => (t.helpful + 1) / (count(t) + 2);
  const diff = score(card) - score(action);
  return Math.abs(diff) < 0.15 ? "auto" : diff > 0 ? "card" : "action";
}

/** Explicit choices win. In automatic mode give a skipped suggestion a break,
 * and vary the format after two of a kind if the alternative was welcome. */
export function hermesPreference(m: HermesMemory): Preference {
  if (!m.enabled) return "auto";
  if (m.preference !== "auto") return m.preference;
  const history = m.feedback, last = history.at(-1);
  if (!last) return "auto";
  const other = last.kind === "card" ? "action" : "card";
  const rejected = (f?: Feedback) => f?.rating === "skip" || f?.rating === "unhelpful";
  const avoidOther = rejected(history.slice(-4).findLast((f) => f.kind === other));
  if (rejected(last)) return avoidOther ? "auto" : other;
  if (avoidOther) return last.kind;
  const learned = m.shareLearning ? longTermFormat(m) : "auto";
  if (learned !== "auto") return learned;
  if (history.at(-2)?.kind === last.kind) return other;
  const score = (kind: Kind) => history.reduce((s, f) =>
    s + (f.kind !== kind || f.rating === "too-long" ? 0 : f.rating === "helpful" ? 1 : -1), 0);
  const difference = score("card") - score("action");
  return difference === 0 ? "auto" : difference > 0 ? "card" : "action";
}

/** The same summary is visible in Settings. Do not pass individual events to the model. */
export function hermesFeedbackSummary({ feedback }: HermesMemory): string {
  if (!feedback.length) return "";
  const lines: string[] = [];
  for (const kind of ["card", "action"] as const) {
    const rows = feedback.filter((f) => f.kind === kind);
    if (!rows.length) continue;
    const name = kind === "card" ? "flashcard" : "action";
    for (const rating of ["helpful", "unhelpful", "too-long", "skip"] as const) {
      const count = rows.filter((f) => f.rating === rating).length;
      if (!count) continue;
      const what = `${count} ${name}${count === 1 ? "" : "s"}`;
      lines.push(rating === "skip" ? `I skipped ${what}.` : `I found ${what} ${rating.replace("-", " ")}.`);
    }
    if (rows.at(-1)?.rating === "too-long") lines.push(kind === "card" ? "Keep each side of a flashcard to one short sentence." : "Suggest one small step I can finish in five minutes.");
  }
  return lines.join(" ");
}

export function hermesContext(m: HermesMemory): string {
  if (!m.enabled) return "";
  const level = m.difficulty === "simpler" ? "Explain one idea in plain words with a worked example."
    : m.difficulty === "deeper" ? "Challenge me with a counterexample and a new application." : "";
  return [m.profile, level, hermesFeedbackSummary(m)].filter(Boolean).join("\n").slice(0, 1200);
}
