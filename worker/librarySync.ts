import { createHash } from "node:crypto";
import { database } from "./postgres";
import { gunzipSync } from "node:zlib";
import { MAX_ROW_BYTES } from "../src/lib/wire";
import { COLLECTIONS, MAX_BATCH, MAX_PAYLOAD, tablesIn, validItem, validNumber, type Change, type Page, type SyncRequest, type Write } from "../src/lib/syncProtocol";
import type { Env } from "./index";
import { requireUser } from "./auth";

const MAX_BODY = MAX_PAYLOAD + 24_000;
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
const fail = (error: string, status: number) => reply({ error }, status);
const mismatch = () => fail("This device is linked to a different or older library. Check the server database before syncing.", 409);

async function readBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > MAX_BODY) { void reader.cancel().catch(() => {}); return null; }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

function validWrite(w: Write) {
  if (!validItem(w) || !validNumber(w.base)) return false;
  try {
    const bytes = gunzipSync(Buffer.from(w.payload, "base64"), { maxOutputLength: MAX_ROW_BYTES });
    if (createHash("sha256").update(bytes).digest("hex") !== w.checksum) return false;
    const row = JSON.parse(bytes.toString("utf8"));
    return (w.table === "positions" ? row.docId : row.id) === w.id && validNumber(row.updatedAt);
  } catch { return false; }
}

// Lock the singleton until commit so another writer can never publish a later
// revision first. This keeps the cursor safe even with overlapping deployments.
async function exchange(connection: string, input: SyncRequest): Promise<Response> {
  const db = database(connection);
  return db.begin(async sql => {
    const [state] = input.action === "push"
      ? await sql`SELECT id, head FROM reader_library WHERE singleton FOR UPDATE`
      : await sql`SELECT id, head FROM reader_library WHERE singleton FOR SHARE`;
    const library = state.id;
    let head = Number(state.head);
    if (input.library !== library && !(input.action === "pull" && input.library === "" && input.after === 0)) return mismatch();
    if (input.action === "pull") {
      if (input.after > head) return mismatch();
      const answer = (changes: Change[], more: boolean) => reply({ library, changes, more, collections: [...COLLECTIONS] } satisfies Page);
      // A device that doesn't list its tables runs an older version, which stops at a table it doesn't know.
      const wanted = tablesIn(input.collections);
      if (input.after === head || !wanted.length) return answer([], false);
      // Size the page before fetching large payloads across the network.
      const sizes = await sql`SELECT rev, octet_length(payload) AS bytes FROM reader_items
        WHERE rev > ${input.after} AND collection IN ${sql(wanted)} ORDER BY rev LIMIT ${MAX_BATCH + 1}`;
      const page: number[] = [];
      let size = 0;
      for (const row of sizes) {
        size += row.bytes + 3500;
        if (page.length && (size > MAX_PAYLOAD || page.length === MAX_BATCH)) break;
        page.push(Number(row.rev));
      }
      if (!page.length) return answer([], false);
      const changes = await sql<Change[]>`SELECT rev::float8 AS rev, collection AS "table", id, v, payload, checksum
        FROM reader_items WHERE rev IN ${sql(page)} ORDER BY rev`;
      return answer(changes, sizes.length > page.length);
    }
    const rows = await sql`SELECT collection, id, rev, checksum FROM reader_items
      WHERE id IN ${sql(input.writes.map(w => w.id))}`;
    const current = new Map(rows.map(row => [row.collection + ":" + row.id, row]));
    const pending = [];
    const revisions: number[] = [];
    for (const w of input.writes) {
      const prior = current.get(w.table + ":" + w.id);
      if (prior?.checksum === w.checksum) revisions.push(Number(prior.rev)); // lost acknowledgement
      else if (Number(prior?.rev ?? 0) !== w.base) revisions.push(0); // pull the concurrent edit
      else {
        revisions.push(++head);
        pending.push({ collection: w.table, id: w.id, rev: head, v: w.v, payload: w.payload, checksum: w.checksum });
      }
    }
    if (pending.length) {
      await sql`INSERT INTO reader_items ${sql(pending)} ON CONFLICT (collection,id) DO UPDATE SET
        rev=excluded.rev, v=excluded.v, payload=excluded.payload, checksum=excluded.checksum`;
      await sql`UPDATE reader_library SET head=${head} WHERE singleton`;
    }
    return reply({ library, revisions });
  });
}

export async function handleSync(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const local = env.LOCAL_ONLY === "true";
  if (!env.READER_ACCESS_KEY?.trim() || (local ? !env.READER_SYNC_ORIGIN : !env.NEON_DATABASE_URL)) {
    return fail("Connect Paperdesk to your private sync server first.", 503);
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail("Expected JSON.", 415);
  const raw = await readBody(request);
  if (!raw) return fail("Missing or oversized sync request.", 413);
  try {
    if (local) {
      // Only an operator-configured HTTPS origin can receive the private key.
      const origin = new URL(env.READER_SYNC_ORIGIN!);
      if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)
        return fail("Use your Paperdesk HTTPS origin for sync.", 503);
      const response = await fetch(origin.origin + "/api/sync", {
        method: "POST", redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
        headers: { authorization: "Bearer " + env.READER_ACCESS_KEY.trim(), "content-type": "application/json" },
        body: raw.toString("utf8"),
      });
      if (!response.headers.get("content-type")?.includes("application/json")) return fail("Check your sync server address.", 502);
      return new Response(response.body, { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    let data: SyncRequest;
    try { data = JSON.parse(raw.toString("utf8")); } catch { return fail("Invalid request.", 400); }
    if (typeof data?.library !== "string" || (data.action === "pull" ? !validNumber(data.after) || (data.collections !== undefined && !Array.isArray(data.collections))
      : data.action !== "push" || !Array.isArray(data.writes) || !data.writes.length ||
        data.writes.length > MAX_BATCH || !data.writes.every(validWrite))) return fail("Invalid sync changes.", 400);
    if (data.action === "push" && new Set(data.writes.map(w => w.table + ":" + w.id)).size !== data.writes.length)
      return fail("Duplicate item in sync changes.", 400);
    return await exchange(env.NEON_DATABASE_URL!, data);
  } catch {
    return fail("Sync storage is unavailable. Your changes are still on this device.", 503);
  }
}
