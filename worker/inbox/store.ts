// The letter box: what was sent to this Paperdesk from outside (a newsletter, a link from Shortcuts) waits here
// until one of the person's devices takes it in. The server never opens a letter: it checks who may send, keeps
// the bytes for a while and forgets them. Newsletters (worker/mail) and other apps (worker/connect) both use it.
import { createHash, randomBytes } from "node:crypto";
import type postgres from "postgres";
import { database } from "../postgres";

export type LetterKind = "mail" | "in";
/** What a letter came in through: an e-mail address of its own, or a personal key. "feed" and "hook" lead outwards. */
export type DoorKind = "mail" | "key" | "feed" | "hook";
export interface Door { id: string; kind: DoorKind; label: string; data: Record<string, unknown>; created: number; used: number; closed: number }
export interface Letter {
  id: string; kind: LetterKind; door: string;
  /** Who sent it, as far as it could be checked ("" = unknown). */
  sender: string;
  received: number; size: number; meta: Record<string, unknown>;
}

const DAY = 86_400_000;
/** A letter nobody took in is deleted after this time; that it came at all is remembered a little longer, against repeats. */
export const KEEP_DAYS = 30, REMEMBER_DAYS = 60;
export const MAX_LETTER = 10_000_000;
/** What may lie in the box altogether, and arrive through one door in a day. */
export const MAX_WAITING = 200_000_000, MAX_A_DAY = 200;
/** Of that, what may wait from one address or key, and what newsletters always leave free for the keys: an address
 *  that gets around mustn't fill the box for everything else. */
export const MAX_A_DOOR = 50_000_000, KEY_ROOM = 40_000_000;
/** Bytes handed out in one answer: the page's host passes on at most 4.5 MB. */
export const PART = 4_000_000;

export async function createInbox(sql: postgres.Sql | postgres.TransactionSql) {
  await sql`CREATE TABLE IF NOT EXISTS reader_doors (
    id text PRIMARY KEY, kind text NOT NULL, lookup text UNIQUE NOT NULL, label text NOT NULL, data jsonb NOT NULL,
    created bigint NOT NULL, used bigint NOT NULL DEFAULT 0, closed bigint NOT NULL DEFAULT 0)`;
  await sql`CREATE TABLE IF NOT EXISTS reader_inbox (
    id text PRIMARY KEY, kind text NOT NULL, door text NOT NULL, sender text NOT NULL, seen text UNIQUE NOT NULL,
    received bigint NOT NULL, size integer NOT NULL CHECK (size >= 0), meta jsonb NOT NULL, body bytea, taken bigint NOT NULL DEFAULT 0)`;
  await sql`CREATE INDEX IF NOT EXISTS reader_inbox_received ON reader_inbox (received)`;
}

export const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const newId = () => randomBytes(12).toString("base64url");
const doorOf = (r: postgres.Row): Door => ({ id: r.id, kind: r.kind, label: r.label, data: r.data, created: Number(r.created), used: Number(r.used), closed: Number(r.closed) });

// ── Doors ──

/** A new door. `lookup` is what a request is recognised by: never a secret itself, only its sha256. */
export async function openDoor(connection: string, door: { kind: DoorKind; lookup: string; label: string; data?: Record<string, unknown> }, now = Date.now()): Promise<Door> {
  const sql = database(connection);
  const [row] = await sql`INSERT INTO reader_doors (id, kind, lookup, label, data, created)
    VALUES (${newId()}, ${door.kind}, ${door.kind + ":" + door.lookup}, ${door.label.slice(0, 120)}, ${sql.json((door.data ?? {}) as postgres.JSONValue)}, ${now}) RETURNING *`;
  return doorOf(row);
}
export async function doors(connection: string, kind?: DoorKind): Promise<Door[]> {
  const sql = database(connection);
  return (await sql`SELECT * FROM reader_doors WHERE ${kind ? sql`kind = ${kind}` : sql`true`} ORDER BY created, id`).map(doorOf);
}
/** The door a request came to, or null when there is none or it was closed. */
export async function findDoor(connection: string, kind: DoorKind, lookup: string): Promise<Door | null> {
  const [row] = await database(connection)`SELECT * FROM reader_doors WHERE lookup = ${kind + ":" + lookup} AND closed = 0`;
  return row ? doorOf(row) : null;
}
/** Changes a door's label or settings, or closes it for good (`closed`: a time). A closed door's secret stays unusable. */
export async function changeDoor(connection: string, id: string, patch: { label?: string; data?: Record<string, unknown>; closed?: number }): Promise<Door | null> {
  const sql = database(connection);
  const [row] = await sql`UPDATE reader_doors SET
    label = ${patch.label === undefined ? sql`label` : patch.label.slice(0, 120)},
    data = ${patch.data === undefined ? sql`data` : sql.json(patch.data as postgres.JSONValue)},
    closed = ${patch.closed === undefined ? sql`closed` : sql`CASE WHEN closed = 0 THEN ${patch.closed}::bigint ELSE closed END`}
    WHERE id = ${id} RETURNING *`;
  return row ? doorOf(row) : null;
}
/** Forgets a door and everything that came through it. */
export async function removeDoor(connection: string, id: string): Promise<void> {
  await database(connection).begin(async (sql) => {
    await sql`DELETE FROM reader_inbox WHERE door = ${id}`;
    await sql`DELETE FROM reader_doors WHERE id = ${id}`;
  });
}

// ── Letters ──

export interface NewLetter {
  kind: LetterKind; door: string; sender?: string;
  /** What makes it this letter and no other (a message id, an idempotency key; else the bytes): repeats are dropped. */
  key?: string;
  meta?: Record<string, unknown>; body: Uint8Array;
}
export type Dropped = { state: "kept"; id: string } | { state: "repeat" | "too-many" | "too-large" | "full" };

/** Puts a letter into the box. Whoever calls this has already checked that the sender may. */
export async function dropLetter(connection: string, letter: NewLetter, now = Date.now()): Promise<Dropped> {
  if (letter.body.byteLength > MAX_LETTER) return { state: "too-large" };
  const seen = sha256(letter.door + "\n" + (letter.key ? "k:" + letter.key : "b:" + sha256(letter.body)));
  return database(connection).begin(async (sql): Promise<Dropped> => {
    // One at a time, so that two at once can't both pass the limits.
    await sql`SELECT pg_advisory_xact_lock(725937812)`;
    await sweep(sql, now);
    const [same] = await sql`SELECT 1 FROM reader_inbox WHERE seen = ${seen}`;
    if (same) return { state: "repeat" };
    const [today] = await sql`SELECT count(*)::int AS n FROM reader_inbox WHERE door = ${letter.door} AND received > ${now - DAY}`;
    if (today.n >= MAX_A_DAY) return { state: "too-many" };
    const [waiting] = await sql`SELECT coalesce(sum(size), 0)::float8 AS bytes,
      coalesce(sum(size) FILTER (WHERE door = ${letter.door}), 0)::float8 AS door, coalesce(sum(size) FILTER (WHERE kind = 'mail'), 0)::float8 AS mail
      FROM reader_inbox WHERE taken = 0`;
    const size = letter.body.byteLength;
    if (waiting.door + size > MAX_A_DOOR) return { state: letter.kind === "mail" ? "too-many" : "full" };
    if (waiting.bytes + size > MAX_WAITING || (letter.kind === "mail" && waiting.mail + size > MAX_WAITING - KEY_ROOM)) return { state: "full" };
    const id = newId();
    await sql`INSERT INTO reader_inbox (id, kind, door, sender, seen, received, size, meta, body) VALUES
      (${id}, ${letter.kind}, ${letter.door}, ${(letter.sender ?? "").slice(0, 500)}, ${seen}, ${now}, ${letter.body.byteLength}, ${sql.json((letter.meta ?? {}) as postgres.JSONValue)}, ${Buffer.from(letter.body)})`;
    await sql`UPDATE reader_doors SET used = ${now} WHERE id = ${letter.door}`;
    return { state: "kept", id };
  });
}

async function sweep(sql: postgres.TransactionSql, now: number) {
  await sql`UPDATE reader_inbox SET body = NULL, meta = '{}'::jsonb, sender = '', taken = ${now} WHERE taken = 0 AND received < ${now - KEEP_DAYS * DAY}`;
  await sql`DELETE FROM reader_inbox WHERE received < ${now - REMEMBER_DAYS * DAY}`;
}

/** The letters nobody has taken in yet, oldest first. */
export async function waitingLetters(connection: string, limit = 100, now = Date.now()): Promise<Letter[]> {
  const rows = await database(connection)`SELECT id, kind, door, sender, received, size, meta FROM reader_inbox
    WHERE taken = 0 AND received >= ${now - KEEP_DAYS * DAY} ORDER BY received, id LIMIT ${limit}`;
  return rows.map((r) => ({ id: r.id, kind: r.kind, door: r.door, sender: r.sender, received: Number(r.received), size: r.size, meta: r.meta }));
}

/** One part of a letter's bytes and how many parts there are; null when it isn't there (any more). */
export async function letterPart(connection: string, id: string, part: number): Promise<{ bytes: Uint8Array; parts: number } | null> {
  if (!Number.isInteger(part) || part < 0) return null;
  const [row] = await database(connection)`SELECT size, substring(body FROM ${part * PART + 1}::int FOR ${PART}::int) AS bytes
    FROM reader_inbox WHERE id = ${id} AND taken = 0 AND body IS NOT NULL`;
  if (!row) return null;
  const parts = Math.max(1, Math.ceil(row.size / PART));
  return part < parts ? { bytes: row.bytes, parts } : null;
}

/** Forgets the contents of letters a device has taken in. That they came is remembered, so that a repeat isn't kept again. */
export async function lettersTaken(connection: string, ids: string[], now = Date.now()): Promise<number> {
  if (!ids.length) return 0;
  const sql = database(connection);
  const rows = await sql`UPDATE reader_inbox SET body = NULL, meta = '{}'::jsonb, sender = '', taken = ${now} WHERE id IN ${sql(ids)} AND taken = 0 RETURNING id`;
  return rows.length;
}
