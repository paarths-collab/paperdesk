import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { readLocalUsage } from "./localUsage";
import { AiHttpError } from "./aiErrors";
import { createInbox } from "./inbox/store";

const pools = new Map<string, postgres.Sql>();

export function database(connection: string) {
  const pool = pools.get(connection);
  if (pool) return pool;
  const url = new URL(connection);
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.pathname.length < 2)
    throw new Error("Invalid PostgreSQL connection string.");
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  // Only loopback test databases may use plaintext. Keep Neon's channel binding
  // setting, but enforce certificate verification regardless of URL sslmode.
  const binding = url.searchParams.get("channel_binding");
  url.search = "";
  if (binding) url.searchParams.set("channel_binding", binding);
  const sql = postgres(url.href, {
    ssl: local ? false : "verify-full", prepare: false, max: 3, idle_timeout: 40,
    connect_timeout: 12, onnotice: () => {},
  });
  pools.set(connection, sql);
  return sql;
}

export async function closeDatabases() {
  const databases = [...pools.values()];
  pools.clear();
  await Promise.all(databases.map(sql => sql.end({ timeout: 5 })));
}

type StoredItem = { rev: number; collection: string; id: string; v: string; payload: string; checksum: string };

async function openLegacy(dir: string | undefined) {
  if (!dir) return;
  if (!(await stat(dir)).isDirectory()) throw new Error("Missing legacy volume.");
  const file = join(dir, "library.sqlite");
  try { await stat(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const { DatabaseSync } = await import("node:sqlite");
  return new DatabaseSync(file, { readOnly: true });
}

// Serialize first boot across overlapping deployments. Import the old volume
// only when creating the library. A retry must never overwrite newer edits.
export type StartupStage = "configuration" | "connection" | "schema" | "legacy import" | "commit";
export async function initializeDatabase(connection: string, legacyDir?: string, onStage?: (stage: StartupStage) => void) {
  onStage?.("configuration");
  const db = database(connection);
  onStage?.("connection");
  await db.begin(async sql => {
    onStage?.("schema");
    await sql`SELECT pg_advisory_xact_lock(725937811)`;
    await sql`CREATE TABLE IF NOT EXISTS reader_library (
      singleton boolean PRIMARY KEY CHECK (singleton), id text NOT NULL, head bigint NOT NULL CHECK (head >= 0))`;
    await sql`CREATE TABLE IF NOT EXISTS reader_items (
      collection text NOT NULL, id text NOT NULL, rev bigint UNIQUE NOT NULL CHECK (rev > 0),
      v text NOT NULL, payload text NOT NULL, checksum text NOT NULL, PRIMARY KEY (collection,id))`;
    await sql`CREATE TABLE IF NOT EXISTS reader_sessions (
      id text PRIMARY KEY, expires bigint NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS reader_usage (
      day date NOT NULL, kind text NOT NULL, used integer NOT NULL CHECK (used >= 0), PRIMARY KEY (day,kind))`;
    await sql`CREATE TABLE IF NOT EXISTS reader_ai_state (
      singleton boolean PRIMARY KEY CHECK (singleton), data jsonb NOT NULL)`;
    await sql`INSERT INTO reader_ai_state VALUES (true, '{}'::jsonb) ON CONFLICT DO NOTHING`;
    await createInbox(sql);
    const [existing] = await sql`SELECT id, head FROM reader_library WHERE singleton`;
    if (legacyDir) onStage?.("legacy import");
    const legacy = await openLegacy(legacyDir);
    try {
      legacy?.exec("BEGIN");
      const id = legacy?.prepare("SELECT id FROM identity WHERE singleton=1").get()?.id;
      if (legacy && (typeof id !== "string" || !id || (existing && existing.id !== id)))
        throw new Error("Incompatible library identity.");
      if (existing) {
        const oldHead = legacy?.prepare("SELECT max(rev) AS rev FROM items").get()?.rev;
        if (Number(oldHead ?? 0) > Number(existing.head)) throw new Error("Legacy library has newer changes.");
        onStage?.("commit");
        return;
      }
      let head = 0;
      if (legacy) {
        const items = legacy.prepare("SELECT rev,collection,id,v,payload,checksum FROM items ORDER BY rev");
        let batch: StoredItem[] = [], bytes = 0;
        for (const row of items.iterate()) {
          const item = row as StoredItem;
          head = item.rev;
          batch.push(item);
          bytes += item.payload.length;
          if (bytes >= 4_000_000 || batch.length >= 64) {
            await sql`INSERT INTO reader_items ${sql(batch)}`;
            batch = [];
            bytes = 0;
          }
        }
        if (batch.length) await sql`INSERT INTO reader_items ${sql(batch)}`;
      }
      if (legacyDir) {
        const now = Date.now();
        const counts = await readLocalUsage(join(legacyDir, "usage.json"), now);
        const day = new Date(now).toISOString().slice(0, 10);
        for (const [kind, used] of Object.entries(counts)) {
          if (used) await sql`INSERT INTO reader_usage VALUES (${day}, ${kind}, ${used})`;
        }
      }
      await sql`INSERT INTO reader_library VALUES (true, ${typeof id === "string" ? id : randomUUID()}, ${head})`;
    } finally { legacy?.close(); }
    onStage?.("commit");
  });
}

const unavailable = () => new AiHttpError("server", "Paperdesk couldn't verify today's usage. Check the database connection and retry.");
export async function takeDatabaseUsage(connection: string, kind: string, limit: number, now = Date.now()) {
  if (limit <= 0) return -1;
  try {
    const sql = database(connection);
    const day = new Date(now).toISOString().slice(0, 10);
    const [row] = await sql`INSERT INTO reader_usage (day, kind, used) VALUES (${day}, ${kind}, 1)
      ON CONFLICT (day, kind) DO UPDATE SET used = reader_usage.used + 1
      WHERE reader_usage.used < ${limit} RETURNING used`;
    return row ? row.used as number : -1;
  } catch { throw unavailable(); }
}

export async function readDatabaseUsage(connection: string, day: string) {
  try {
    const sql = database(connection);
    const rows = await sql`SELECT kind, used FROM reader_usage WHERE day = ${day}`;
    return Object.fromEntries(rows.map(row => [row.kind, row.used]));
  } catch { throw unavailable(); }
}
