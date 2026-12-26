// Newsletters by email.
//   POST /api/mail/in            from the mail service, proven by its signature; the letter goes into the letter box
//   GET/POST/DELETE /api/mail/addresses   signed in
//   POST /api/mail/unsubscribe   signed in: the one request RFC 8058 allows, only when the person presses
// Nothing is parsed or shown here, and no address, subject or body goes into a log.
import { requireUser } from "../auth";
import { forward } from "../forward";
import type { Env } from "../index";
import { fail, json, jsonBody, readLimited } from "../inbox/request";
import { dropLetter, MAX_LETTER, sha256 } from "../inbox/store";
import { publicFetch } from "../publicFetch";
import { ADAPTERS, headerLines, type Incoming } from "./adapters";
import { deleteAddress, doorFor, listAddresses, makeAddress, switchAddress } from "./store";

const ready = (env: Env) => !!(env.NEON_DATABASE_URL && env.MAIL_DOMAIN && env.MAIL_INBOUND_SECRET && ADAPTERS[env.MAIL_PROVIDER || "cloudflare"]);

/** Who sent it, for the person's list of who may: the list it says it is, and the domain of From. Never the shown name. */
function senderOf(raw: Uint8Array): { sender: string; key: string } {
  const lines = headerLines(raw), of = (name: string) => lines.find(([k]) => k === name)?.[1] ?? "";
  const list = (/<([^<>]+)>/.exec(of("list-id"))?.[1] ?? "").replace(/\s+/g, "").toLowerCase();
  const from = of("from"), domain = (/@([^\s<>"@,;]+)>?\s*$/.exec(from)?.[1] ?? "").toLowerCase();
  // Message-ID can be missing or used again; without it the words themselves tell. Headers added on the way change between tries.
  const head = new TextDecoder("latin1").decode(raw.subarray(0, 100_000)), end = /\r?\n\r?\n/.exec(head);
  const key = of("message-id") ? `${of("message-id")}\n${of("subject")}` : `${from}\n${of("subject")}\n${of("date")}\n${sha256(raw.subarray(end ? end.index + end[0].length : 0))}`;
  return { sender: [list, domain].filter(Boolean).join(" "), key: sha256(key) };
}

export async function handleMailIn(request: Request, env: Env, now = Date.now()): Promise<Response> {
  if (request.method !== "POST") return fail("That method isn't supported here.", 405);
  if (!ready(env)) return fail("Not found.", 404);
  const adapter = ADAPTERS[env.MAIL_PROVIDER || "cloudflare"], connection = env.NEON_DATABASE_URL!;
  try {
    if (adapter.may && !adapter.may(request.headers, env)) return fail("Not allowed.", 401);
    const body = await readLimited(request, adapter.limit);
    if (!body) return fail("Too large.", 413);
    const read = await adapter.read(request.headers, body, env, now);
    if (read === "refused") return fail("Not allowed.", 401);
    if (read === "ignored") return json({ ok: true });
    return await take(connection, env.MAIL_DOMAIN!, read, now);
  } catch (e) {
    if ((e as { status?: number }).status === 413) return fail("Too large.", 413);
    console.error("mail: a letter couldn't be taken in");
    return fail("Try again later.", 503);
  }
}

async function take(connection: string, domain: string, mail: Incoming, now: number): Promise<Response> {
  if (mail.raw.byteLength > MAX_LETTER) return fail("Too large.", 413);
  const door = await doorFor(connection, domain, mail.to);
  if (!door) return fail("No such address.", 404);
  const { sender, key } = senderOf(mail.raw);
  const dropped = await dropLetter(connection, { kind: "mail", door: door.id, sender, key, meta: mail.checked === undefined ? {} : { checked: mail.checked }, body: mail.raw }, now);
  if (dropped.state === "kept" || dropped.state === "repeat") return json({ ok: true });
  return dropped.state === "too-large" ? fail("Too large.", 413) : fail("This address has had too much for now.", 429);
}

async function unsubscribe(url: unknown): Promise<Response> {
  if (typeof url !== "string" || url.length > 4000 || !/^https:\/\//i.test(url)) return fail("That isn't an address Paperdesk can ask.", 400);
  try {
    const response = await publicFetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click", signal: AbortSignal.timeout(10_000) });
    await response.body?.cancel().catch(() => {});
    if (response.status < 400) return json({ sent: true });
  } catch { /* said below */ }
  return fail("The sender didn’t take it. Use “Block here”, or look for the link in the letter.", 502);
}

export async function handleMail(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const url = new URL(request.url), path = url.pathname.slice("/api/mail/".length), method = request.method;
  if (env.LOCAL_ONLY === "true") {
    if (env.READER_SYNC_ORIGIN && env.READER_ACCESS_KEY) return forward(request, env);
    return path === "addresses" && method === "GET" ? json({ available: false, addresses: [] }) : fail("There is no letter box here.", 404);
  }
  if (path === "unsubscribe" && method === "POST") return unsubscribe((await jsonBody(request)).url);
  if (path !== "addresses") return fail("There's no such API route.", 404);
  const connection = env.NEON_DATABASE_URL, domain = env.MAIL_DOMAIN?.trim().toLowerCase();
  if (!connection || !domain || !ready(env)) return method === "GET" ? json({ available: false, addresses: [] }) : fail("Newsletters by email aren't set up on this server.", 404);
  if (method === "GET") return json({ available: true, addresses: await listAddresses(connection, domain) });
  if (method === "DELETE") return (await deleteAddress(connection, url.searchParams.get("id") ?? "")) ? json({ deleted: true }) : fail("That address is gone already.", 404);
  if (method !== "POST") return fail("That method isn't supported here.", 405);
  const body = await jsonBody(request);
  if (typeof body.id === "string") {
    const address = await switchAddress(connection, domain, body.id, body.off === true);
    return address ? json({ address }) : fail("That address is gone.", 404);
  }
  const address = await makeAddress(connection, domain, typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "Newsletters");
  return address ? json({ address }) : fail("That is as many addresses as there can be. Delete one first.", 409);
}
