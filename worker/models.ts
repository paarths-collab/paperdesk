import { maxDailyLimits, textModels } from "../src/lib/aiCatalog";
import { AI_TASKS, type AiTask } from "../src/lib/aiTasks";
import { READING_SPECS } from "./tasks";

export { AI_TASKS, type AiTask };
export type AiModelChoice = "quick" | "deeper";
/** What the person may pick under Advanced. Never "xhigh" or the other most expensive levels. */
export type AiEffortChoice = "auto" | "none" | "low" | "medium" | "high";
export type ApiEffort = "none" | "low" | "medium" | "high";
/** Which daily counter a request uses. */
export type UsageKind = "quick" | "deeper" | "web";

export interface ModelInfo {
  id: string;
  name: string;
}

export const MODELS: Record<AiModelChoice, ModelInfo> = {
  quick: { id: textModels[0].id, name: textModels[0].name },
  deeper: { id: textModels[1].id, name: textModels[1].name },
};

export interface TaskSpec {
  /** Thinking effort and answer cap (thinking included) for Quick and, when allowed, Deeper. */
  quick: { effort: ApiEffort; maxOutputTokens: number };
  deeper?: { effort: ApiEffort; maxOutputTokens: number };
  /** Whether the person's Advanced effort setting applies (else the task's own effort is always used). */
  effortOverride: boolean;
  /** Web search: with at most this many searches. */
  webSearches?: number;
  /** How much quoted material (characters, all context items together) is sent. */
  contextChars: number;
}

export const TASKS: Record<AiTask, TaskSpec> = {
  ask: { quick: { effort: "low", maxOutputTokens: 2000 }, deeper: { effort: "medium", maxOutputTokens: 5000 }, effortOverride: true, contextChars: 60_000 },
  goal: { quick: { effort: "low", maxOutputTokens: 2000 }, deeper: { effort: "medium", maxOutputTokens: 5000 }, effortOverride: true, contextChars: 60_000 },
  "note-action": { quick: { effort: "low", maxOutputTokens: 2000 }, deeper: { effort: "medium", maxOutputTokens: 5000 }, effortOverride: true, contextChars: 40_000 },
  "ask-note": { quick: { effort: "low", maxOutputTokens: 2000 }, deeper: { effort: "medium", maxOutputTokens: 5000 }, effortOverride: true, contextChars: 60_000 },
  classify: { quick: { effort: "none", maxOutputTokens: 600 }, effortOverride: false, contextChars: 12_000 },
  web: { quick: { effort: "low", maxOutputTokens: 2000 }, effortOverride: false, webSearches: 2, contextChars: 20_000 },
  "free-copy": { quick: { effort: "low", maxOutputTokens: 2500 }, effortOverride: false, webSearches: 3, contextChars: 4_000 },
  ...READING_SPECS,
};

/** Searches per web request when an ordinary task (ask, goal…) turns web search on. */
export const WEB_SEARCHES = 2;
/** Tasks where the person can tap "search the web" (classify and notes actions never search). */
const WEB_TASKS: readonly AiTask[] = ["ask", "goal", "ask-note"];

export const DEFAULT_LIMITS: Record<UsageKind, number> = { quick: 80, deeper: 5, web: 4 };

const warned = new Set<string>();
/** Logs a configuration problem once per distinct message (the limits are parsed on every request). */
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}
export function resetLimitWarnings(): void {
  warned.clear();
}

/**
 * AI_LIMITS is "quick,deeper,web" (e.g. "80,5,4"). Unset or blank keeps the defaults. If it is set,
 * every part must be a whole number from 0 to 10000: a missing or invalid part fails closed (limit 0,
 * no paid requests of that kind) and logs a warning, rather than silently using a larger default.
 */
export function parseLimits(value: string | undefined): Record<UsageKind, number> {
  if (value === undefined || !value.trim()) return { ...DEFAULT_LIMITS };
  const out = { ...DEFAULT_LIMITS };
  const parts = value.split(",").map((s) => s.trim());
  (["quick", "deeper", "web"] as const).forEach((k, i) => {
    const n = Number(parts[i]);
    if (parts[i] && Number.isInteger(n) && n >= 0 && n <= maxDailyLimits[k]) out[k] = n;
    else {
      out[k] = 0;
      warnOnce(`AI_LIMITS is invalid for "${k}" (expected "quick,deeper,web" as whole numbers from 0 to 10000). Blocking ${k} AI requests until it is fixed.`);
    }
  });
  return out;
}

export const DEFAULT_VOICE_LIMIT = 20;

/** VOICE_LIMIT: unset or blank keeps the default; an invalid value (not a whole number 0 to 1000) fails closed at 0 with a warning. */
export function parseVoiceLimit(value: string | undefined): number {
  if (value === undefined || !value.trim()) return DEFAULT_VOICE_LIMIT;
  const n = Number(value.trim());
  if (Number.isSafeInteger(n) && n >= 0 && n <= maxDailyLimits.voice) return n;
  warnOnce('VOICE_LIMIT is invalid (expected a whole number from 0 to 1000). Blocking voice transcription until it is fixed.');
  return 0;
}

export interface Plan {
  task: AiTask;
  model: ModelInfo;
  effort: ApiEffort;
  maxOutputTokens: number;
  /** 0 = no web search. */
  webSearches: number;
  usage: UsageKind;
  contextChars: number;
}

/**
 * Turns the app's request into exactly what is sent: web search counts as a web action, Deeper only where the task allows it, effort is always set.
 */
export function planFor(task: AiTask, choice: AiModelChoice, effort: AiEffortChoice, web: boolean): Plan {
  const spec = TASKS[task];
  const searches = spec.webSearches ?? (web && WEB_TASKS.includes(task) ? WEB_SEARCHES : 0);
  const deeper = choice === "deeper" && !!spec.deeper && searches === 0;
  const tier = deeper ? spec.deeper! : spec.quick;
  const chosen = spec.effortOverride && searches === 0 && effort !== "auto" ? effort : tier.effort;
  return {
    task,
    model: deeper ? MODELS.deeper : MODELS.quick,
    effort: chosen,
    maxOutputTokens: tier.maxOutputTokens,
    webSearches: searches,
    usage: searches > 0 ? "web" : deeper ? "deeper" : "quick",
    contextChars: spec.contextChars,
  };
}
