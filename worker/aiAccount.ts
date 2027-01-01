import { readFile } from "node:fs/promises";
import {
  defaultPreferences, limitKinds, maxDailyLimits, type DailyLimits, textModels, textRoles, voiceModels,
  type AiOverview, type AiPreferences, type ModelSpend,
} from "../src/lib/aiCatalog";
import type { Env } from "./index";
import { parseLimits, parseVoiceLimit, type Plan } from "./models";
import { AiHttpError } from "./aiErrors";
import { serviceInfo, textReady, speechReady, usesOther } from "./aiService";
import { updateLocalFile } from "./localUsage";
import { database } from "./postgres";

type State = { limits?: DailyLimits; credit?: AiOverview["credit"]; preferences?: AiPreferences; month?: string; spend?: ModelSpend[] };
const memory = new WeakMap<Env, State>(); // Storage-free test adapters only.
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export function validPreferences(v: unknown): v is AiPreferences {
  return object(v) && Object.keys(v).length === Object.keys(defaultPreferences).length
    && textRoles.every(role => textModels.some(m => m.id === v[role]))
    && (v.voice === "default" || voiceModels.some(m => m.id === v.voice))
    && (v.budgetCents === null || (count(v.budgetCents) && v.budgetCents <= 100_000_000));
}

function validLimitChanges(value: unknown): value is Partial<DailyLimits> {
  return object(value) && Object.keys(value).length > 0 && Object.entries(value).every(([key, n]) =>
    limitKinds.some(kind => kind === key && count(n) && n <= maxDailyLimits[kind]));
}

// Honor existing server settings until the owner saves limits for this workspace.
function effectiveLimits(env: Env, data: State): DailyLimits {
  return data.limits ?? { ...parseLimits(env.AI_LIMITS), voice: parseVoiceLimit(env.VOICE_LIMIT) };
}

export async function configuredLimits(env: Env): Promise<DailyLimits> {
  return effectiveLimits(env, await state(env));
}

function checked(value: unknown): State {
  if (!object(value) || (value.credit != null && (!object(value.credit) || typeof value.credit.updated !== "string"
    || !Number.isSafeInteger(value.credit.nanos) || !count(value.credit.unpriced)))
    || (value.limits !== undefined && (!validLimitChanges(value.limits) || Object.keys(value.limits).length !== limitKinds.length))
    || (value.preferences !== undefined && !validPreferences(value.preferences))
    || (value.spend !== undefined && (typeof value.month !== "string" || !/^\d{4}-\d{2}$/.test(value.month)
      || !Array.isArray(value.spend) || !value.spend.every(r => object(r) && typeof r.model === "string"
        && count(r.nanos) && count(r.calls) && count(r.unpriced) && r.unpriced <= r.calls)))) {
    throw new Error("Invalid AI settings storage");
  }
  return value;
}

// Keep a single small document per private server. Lock only for writes, never while
// waiting for OpenAI. Overlapping device saves and completions must preserve each other.
async function state(env: Env, change?: (data: State) => void): Promise<State> {
  try {
    if (env.NEON_DATABASE_URL) {
      const db = database(env.NEON_DATABASE_URL);
      if (!change) return checked((await db`SELECT data FROM reader_ai_state WHERE singleton`)[0]?.data);
      return await db.begin(async sql => {
        const value = checked((await sql`SELECT data FROM reader_ai_state WHERE singleton FOR UPDATE`)[0]?.data);
        change(value);
        await sql`UPDATE reader_ai_state SET data = ${sql.json(value)} WHERE singleton`;
        return value;
      });
    }
    if (env.READER_USAGE_FILE) {
      const path = env.READER_USAGE_FILE + ".ai.json";
      const read = async (): Promise<State> => {
        try { return checked(JSON.parse(await readFile(path, "utf8"))); }
        catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return {}; throw e; }
      };
      if (!change) return await read();
      return await updateLocalFile(path, async () => {
        const data = await read();
        change(data);
        return { result: data, data };
      });
    }
    const value = memory.get(env) ?? {};
    if (change) { change(value); memory.set(env, value); }
    return value;
  } catch (error) {
    if (error instanceof AiHttpError) throw error;
    throw new AiHttpError("server", "Paperdesk couldn't access its AI settings and spending records. Check the server storage.");
  }
}

const utcMonth = () => new Date().toISOString().slice(0, 7);
const voiceDefault = (env: Env) => env.OPENAI_TRANSCRIPTION_MODEL?.trim() || voiceModels[0].id;

export async function overview(env: Env, update?: Record<string, unknown>): Promise<AiOverview> {
  const data = await state(env, update ? s => {
    if (Object.keys(update).length === 1 && "limits" in update) {
      if (!validLimitChanges(update.limits)) throw new AiHttpError("bad-request", "Use whole numbers within the daily limits shown in Settings.");
      // Merge only changed fields under the existing write lock so another device's edits survive.
      s.limits = { ...effectiveLimits(env, s), ...update.limits };
    } else if (validPreferences(update)) s.preferences = update;
    else if (Object.keys(update).length === 1 && (update.creditCents === null ||
      (count(update.creditCents) && update.creditCents <= 100_000_000))) {
      s.credit = update.creditCents === null ? null : {
        updated: new Date().toISOString(), nanos: update.creditCents * 10_000_000, unpriced: 0,
      };
    } else throw new AiHttpError("bad-request", "Choose supported models and valid amounts.");
  } : undefined);
  const month = utcMonth();
  const defaultVoice = voiceModels.find(m => m.id === voiceDefault(env))?.name ?? "Custom model";
  const service = serviceInfo(env), other = usesOther(env);
  // Another service has no prices: OpenAI's spending isn't shown beside it.
  return { limits: effectiveLimits(env, data), credit: other ? null : data.credit ?? null, preferences: data.preferences ?? defaultPreferences, configured: textReady(env),
    defaultVoice, month, spend: !other && data.month === month ? data.spend ?? [] : [], ...(service ? { service } : {}), ...(speechReady(env) ? { speech: true } : {}) };
}

export async function configuredPlan(env: Env, plan: Plan, override?: string): Promise<Plan & { dailyLimit: number }> {
  const data = await state(env);
  // Another service answers with the models its owner named (aiOther.ts): the choice made for OpenAI says nothing there.
  if (usesOther(env)) return { ...plan, dailyLimit: effectiveLimits(env, data)[plan.usage] };
  const prefs = data.preferences ?? defaultPreferences;
  const id = override ?? prefs[plan.task === "classify" ? "classify" : plan.usage];
  const model = textModels.find(m => m.id === id);
  if (!model) throw new AiHttpError("bad-request", "Choose a supported OpenAI model.");
  return { ...plan, dailyLimit: effectiveLimits(env, data)[plan.usage], model: { id, name: model.name },
    effort: !model.allowNone && plan.effort === "none" ? "low" : plan.effort };
}

export async function configuredVoice(env: Env) {
  const data = await state(env);
  const voice = data.preferences?.voice ?? "default";
  return { model: voice === "default" ? voiceDefault(env) : voice, dailyLimit: effectiveLimits(env, data).voice };
}

// USD billionths preserve sub-cent charges. A missing receipt is unknown, never a zero-cost call.
export function estimateNanos(model: string, response: unknown): number | null {
  if (!object(response) || !object(response.usage)) return null;
  const u = response.usage;
  const voice = voiceModels.find(m => m.id === model);
  if (voice && "minute" in voice) {
    const seconds = u.seconds;
    return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
      ? Math.round(seconds * voice.minute * 1e9 / 60) : null;
  }
  if (!count(u.input_tokens) || !count(u.output_tokens)) return null;
  const details = object(u.input_token_details) ? u.input_token_details : {};
  if (voice) {
    const audio = details.audio_tokens;
    if (!count(audio) || audio > u.input_tokens) return null;
    return Math.round(1000 * (audio * voice.audio + (u.input_tokens - audio) * voice.input + u.output_tokens * voice.output));
  }
  const rate = textModels.find(m => m.id === model);
  const input = object(u.input_tokens_details) ? u.input_tokens_details : {};
  const cached = input.cached_tokens ?? 0;
  const written = input.cache_write_tokens ?? 0;
  if (!rate || !count(cached) || !count(written) || cached + written > u.input_tokens) return null;
  const searches = Array.isArray(response.output) ? response.output.filter(o => o?.type === "web_search_call").length : 0;
  // Standard 30-minute writes cost 1.25x ordinary input.
  const inputCost = (u.input_tokens - cached - written) * rate.input + written * rate.input * 1.25 + cached * rate.cached;
  return Math.round(1000 * (inputCost + u.output_tokens * rate.output)) + searches * 10_000_000;
}

export async function recordSpend(env: Env, id: string, response: unknown) {
  await addSpend(env, [...textModels, ...voiceModels].some(m => m.id === id) ? id : "Custom voice", estimateNanos(id, response));
}

/** One call to OpenAI, and what it cost (null: that isn't known). */
export async function addSpend(env: Env, model: string, nanos: number | null) {
  try {
    await state(env, data => {
      const month = utcMonth();
      if (data.month !== month) { data.month = month; data.spend = []; }
      const spend = data.spend ??= [];
      let row = spend.find(r => r.model === model);
      if (!row) { row = { model, calls: 0, unpriced: 0, nanos: 0 }; spend.push(row); }
      row.calls++;
      if (nanos === null || !count(nanos)) {
        row.unpriced++;
        if (data.credit) data.credit.unpriced++;
      } else {
        row.nanos += nanos;
        if (data.credit) data.credit.nanos -= nanos;
      }
    });
  } catch {
    // Never discard a paid answer or transcript on an accounting error.
    console.warn("Paperdesk could not save an OpenAI cost estimate.");
  }
}
