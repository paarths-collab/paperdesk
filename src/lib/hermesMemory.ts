// Private to this reader's local library. Only an explicitly written profile and
// recent ratings belong here. Never keep a passage, a goal or a model response.
import { db } from "./db";
import type { HermesInput } from "./hermesContract";
import { useLive } from "./useLive";

type Preference = HermesInput["preferred"];
type Kind = Exclude<Preference, "auto">;
type Rating = "helpful" | "skip" | "too-long" | "unhelpful";
interface Feedback { kind: Kind; rating: Rating }
export interface HermesMemory {
  enabled: boolean;
  prompts: boolean;
  profile: string;
  preference: Preference;
  feedback: Feedback[];
}

const MEMORY = "hermes:memory";
export const HERMES_FOLLOWUPS = "hermes:followups";
export const PROFILE_LIMIT = 600;
const RECENT = 12;
const OFF: HermesMemory = { enabled: false, prompts: false, profile: "", preference: "auto", feedback: [] };

function clean(raw: unknown): HermesMemory {
  const m = (raw ?? {}) as Partial<HermesMemory>;
  const feedback: Feedback[] = [];
  if (Array.isArray(m.feedback)) for (const f of m.feedback.slice(-RECENT)) {
    if ((f?.kind === "card" || f?.kind === "action") && ["helpful", "skip", "too-long", "unhelpful"].includes(f.rating))
      feedback.push({ kind: f.kind, rating: f.rating });
  }
  return {
    enabled: m.enabled === true, prompts: m.enabled === true && m.prompts === true,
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
    await d.meta.put({ key: MEMORY, value: clean({ ...old, ...patch }) });
  });
}

export const saveHermesMemory = (patch: Partial<Omit<HermesMemory, "feedback">>) => change(() => patch);
export const recordHermesFeedback = (kind: Kind, rating: Rating) =>
  change((m) => m.enabled ? { feedback: [...m.feedback, { kind, rating }] } : null);
export const clearHermesFeedback = () => change(() => ({ feedback: [] }));
export const forgetHermesMemory = async (): Promise<void> => { await db().meta.bulkDelete([MEMORY, HERMES_FOLLOWUPS]); };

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
  return [m.profile, hermesFeedbackSummary(m)].filter(Boolean).join("\n").slice(0, 1200);
}
