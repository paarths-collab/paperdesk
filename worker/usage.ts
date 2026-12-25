import { AiHttpError } from "./aiErrors";
import { parseVoiceLimit, type UsageKind } from "./models";
import type { AuthEnv } from "./auth";
import { readLocalUsage, takeLocalUsage } from "./localUsage";
import { voiceUsedInMemory } from "./transcribe";
import { readDatabaseUsage, takeDatabaseUsage } from "./postgres";

export interface Count {
  used: number;
  limit: number;
}
export interface UsageReport {
  quick: Count;
  deeper: Count;
  web: Count;
  /** Voice transcriptions. Extra to the text-AI counters; clients that don't know it can ignore it. */
  voice: Count;
  day: string;
}

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export interface UsageEnv extends AuthEnv {
  VOICE_LIMIT?: string;
}

const KINDS: UsageKind[] = ["quick", "deeper", "web"];

// ── Local mode ────────────────────────────────────────────────────────
const memory = new Map<string, Record<UsageKind, number>>(); // "user|day" -> counts

export function resetUsageMemory(): void {
  memory.clear();
}

function memRow(user: string, day: string): Record<UsageKind, number> {
  const key = `${user}|${day}`;
  let row = memory.get(key);
  if (!row) {
    for (const k of memory.keys()) if (!k.endsWith(`|${day}`)) memory.delete(k); // old days
    row = { quick: 0, deeper: 0, web: 0 };
    memory.set(key, row);
  }
  return row;
}

// ── Durable local usage ───────────────────────────────────────────────

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export interface Who {
  /** Stable name for the one person this private Paperdesk serves. */
  id: string;
}

/**
 * Counts one use of `kind` if it is still under `limit` today. Returns the count after taking it;
 * throws AiHttpError("limit") when today's allowance is used up.
 */
export async function takeUsage(env: UsageEnv, who: Who, kind: UsageKind, limit: number, now = Date.now()): Promise<number> {
  const label = kind === "web" ? "web searches" : kind === "deeper" ? "Deeper answers" : "Quick AI answers";
  const full = () => new AiHttpError("limit", `You've used today's ${limit} ${label}. The allowance resets at midnight UTC.`);
  if (limit <= 0) throw new AiHttpError("limit", `Daily limit for ${label} is zero. Change it in Settings → AI and privacy.`);
  if (env.NEON_DATABASE_URL || env.READER_USAGE_FILE) {
    const used = env.NEON_DATABASE_URL
      ? await takeDatabaseUsage(env.NEON_DATABASE_URL, kind, limit, now)
      : await takeLocalUsage(env.READER_USAGE_FILE!, kind, limit, now);
    if (used < 0) throw full();
    return used;
  }
  if (env.REQUIRE_AUTH === "true" || env.LOCAL_ONLY === "true") throw new AiHttpError("server", "Local AI usage storage is unavailable. Restart Paperdesk with npm start.");
  const row = memRow(who.id, utcDay(now));
  if (row[kind] >= limit) throw full();
  row[kind] += 1;
  return row[kind];
}

export async function readUsage(env: UsageEnv, who: Who, limits: Record<UsageKind, number> & { voice?: number }, now = Date.now()): Promise<UsageReport> {
  if (!env.NEON_DATABASE_URL && !env.READER_USAGE_FILE && (env.REQUIRE_AUTH === "true" || env.LOCAL_ONLY === "true")) throw new AiHttpError("server", "Local AI usage storage is unavailable. Restart Paperdesk with npm start.");
  const day = utcDay(now);
  let used: Record<UsageKind, number> = { quick: 0, deeper: 0, web: 0 };
  let voice = 0;
  if (env.NEON_DATABASE_URL || env.READER_USAGE_FILE) {
    const row = env.NEON_DATABASE_URL
      ? await readDatabaseUsage(env.NEON_DATABASE_URL, day)
      : await readLocalUsage(env.READER_USAGE_FILE!, now);
    if (row && typeof row === "object") {
      used = { quick: num(row.quick), deeper: num(row.deeper), web: num(row.web) };
      voice = num(row.voice);
    }
  } else {
    const row = memory.get(`${who.id}|${day}`);
    if (row) used = { ...row };
    voice = voiceUsedInMemory(now);
  }
  const report = { day } as UsageReport;
  for (const k of KINDS) report[k] = { used: used[k], limit: limits[k] };
  report.voice = { used: voice, limit: limits.voice ?? parseVoiceLimit(env.VOICE_LIMIT) };
  return report;
}
