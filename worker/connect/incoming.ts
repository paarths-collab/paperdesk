// POST /api/in: something sent to Paperdesk from another app (Shortcuts, Zapier, n8n, curl). It goes into the letter
// box as it is; the app cleans and saves it when it takes it in.
import type { Env } from "../index";
import { fail, json, readLimited } from "../inbox/request";
import { dropLetter, sha256, type Door } from "../inbox/store";
import { database } from "../postgres";
import { keyDoor } from "./keys";

export const MAX_BODY = 1_000_000, PER_HOUR = 60;
const DAY = 86_400_000, HOUR = 3_600_000;
const FIELDS = ["url", "title", "text", "html", "markdown", "quote", "note", "folder", "read"] as const;
export type Sent = Partial<Record<(typeof FIELDS)[number], string>> & { tags?: string[] };

export function tidy(input: Record<string, unknown>): Sent | null {
  const out: Sent = {};
  for (const f of FIELDS) if (typeof input[f] === "string" && (input[f] as string).trim()) out[f] = (input[f] as string).replace(/\0/g, "").trim();
  const tags = (Array.isArray(input.tags) ? input.tags : typeof input.tags === "string" ? input.tags.split(",") : [])
    .flatMap((t) => (typeof t === "string" && t.trim() ? [t.trim().replace(/^#/, "").slice(0, 60)] : [])).slice(0, 20);
  if (tags.length) out.tags = tags;
  if (out.url && !/^https?:\/\/\S+$/i.test(out.url)) return null;
  return out.url || out.text || out.html || out.markdown || out.quote ? out : null;
}

const asText = (value: string): Record<string, unknown> => (/^https?:\/\/\S+$/i.test(value.trim()) ? { url: value.trim() } : { text: value });

/** JSON, a form (plain or with parts) or plain text. */
async function fields(type: string, bytes: Uint8Array): Promise<Record<string, unknown> | null> {
  const text = new TextDecoder().decode(bytes);
  if (type.includes("json")) { try { const v = JSON.parse(text) as unknown; return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null; } catch { return null; } }
  if (type.includes("x-www-form-urlencoded")) {
    // `curl -d "https://…"` calls itself a form too.
    const form = Object.fromEntries(new URLSearchParams(text));
    return FIELDS.some((f) => f in form) ? form : asText(text);
  }
  if (type.includes("multipart/form-data")) {
    try { return Object.fromEntries([...(await new Response(bytes as BodyInit, { headers: { "content-type": type } }).formData())].filter(([, v]) => typeof v === "string")); } catch { return null; }
  }
  return asText(text);
}

/**
 * Puts one thing into the box. The same thing through the same door within a day counts once: `id` is then that of
 * the first. Also used for what Telegram and Discord bring.
 */
export async function accept(connection: string, door: Door, key: string, meta: Record<string, unknown>, body: Uint8Array, now = Date.now()): Promise<{ state: "kept" | "repeat" | "too-many" | "too-large" | "full"; id?: string }> {
  const sql = database(connection), day = Math.floor(now / DAY);
  const seen = [day, day - 1].map((d) => sha256(`${door.id}\nk:${key}:${d}`));
  const [before] = await sql`SELECT id FROM reader_inbox WHERE seen IN ${sql(seen)} AND received > ${now - DAY}`;
  if (before) return { state: "repeat", id: before.id };
  const [hour] = await sql`SELECT count(*)::int AS n FROM reader_inbox WHERE door = ${door.id} AND received > ${now - HOUR}`;
  if (hour.n >= PER_HOUR) return { state: "too-many" };
  const dropped = await dropLetter(connection, { kind: "in", door: door.id, sender: door.label, key: `${key}:${day}`, meta: { from: door.label, ...meta }, body }, now);
  return dropped.state === "kept" ? dropped : { state: dropped.state };
}

export async function handleIn(request: Request, env: Env, now = Date.now()): Promise<Response> {
  if (request.method !== "POST") return fail("Send it with POST.", 405);
  const connection = env.NEON_DATABASE_URL;
  if (!connection) return fail("Not found.", 404);
  const unknown = () => fail("That key isn't known. Make one in Paperdesk: Settings, Connect other apps.", 401);
  try {
    // A key in the header is checked before anything of the body is read; only a form or JSON may carry it inside.
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    const named = bearer === undefined ? null : await keyDoor(connection, bearer);
    if (bearer !== undefined && !named) return unknown();
    const bytes = await readLimited(request, MAX_BODY);
    if (!bytes) return fail("That is more than 1 MB.", 413);
    const type = (request.headers.get("content-type") ?? "text/plain").toLowerCase();
    const input = await fields(type.startsWith("multipart") ? request.headers.get("content-type")! : type, bytes);
    const door = named ?? (await keyDoor(connection, typeof input?.key === "string" ? input.key : ""));
    if (!door) return unknown();
    const sent = input && tidy(input);
    if (!sent) return fail("Send a url, text, html, markdown or a quote.", 400);
    const body = new TextEncoder().encode(JSON.stringify(sent));
    const idem = request.headers.get("idempotency-key")?.trim().slice(0, 200);
    const result = await accept(connection, door, idem ? "i:" + idem : "c:" + sha256(body), sent.read === "listen" ? { listen: true } : {}, body, now);
    if (result.id) return json({ id: result.id }, 202);
    return result.state === "repeat" ? json({ id: "" }, 202) : result.state === "too-many" ? fail("That is a lot at once. Try again in an hour.", 429) : fail("Paperdesk’s letter box is full. Open Paperdesk so it can take things in.", 507);
  } catch {
    console.error("connect: something sent couldn't be taken in");
    return fail("Try again later.", 503);
  }
}
