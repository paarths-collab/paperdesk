// What the person's own devices ask of the letter box: what is there, its bytes, and "I have it now".
//   GET  /api/inbox                  → { available, doors, letters }
//   GET  /api/inbox/{id}?part=0      → the bytes (x-parts: how many parts there are)
//   POST /api/inbox/taken { ids }    → { taken }
import { AiHttpError } from "../aiErrors";
import { requireUser } from "../auth";
import { forward } from "../forward";
import type { Env } from "../index";
import { doors, letterPart, lettersTaken, waitingLetters } from "./store";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function handleInbox(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const url = new URL(request.url), rest = url.pathname.slice("/api/inbox".length).replace(/^\//, "");
  const get = request.method === "GET";
  if (!get && !(request.method === "POST" && rest === "taken")) return json({ error: "That method isn't supported here." }, 405);
  if (env.LOCAL_ONLY === "true") {
    // Paperdesk on the person's own computer: the box is on the server it syncs with, when there is one.
    if (env.READER_SYNC_ORIGIN && env.READER_ACCESS_KEY) return forward(request, env);
    return rest ? json({ error: "There is no letter box here." }, 404) : json({ available: false, doors: 0, letters: [] });
  }
  if (!env.NEON_DATABASE_URL) return rest ? json({ error: "There is no letter box here." }, 404) : json({ available: false, doors: 0, letters: [] });
  if (!get) {
    const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
    if (!Array.isArray(body?.ids) || body.ids.length > 100 || !body.ids.every((x) => typeof x === "string" && /^[\w-]{8,40}$/.test(x))) throw new AiHttpError("bad-request", "Send the ids of the letters.");
    return json({ taken: await lettersTaken(env.NEON_DATABASE_URL, body.ids as string[]) });
  }
  if (!rest) {
    const open = (await doors(env.NEON_DATABASE_URL)).filter((d) => !d.closed);
    return json({ available: true, doors: open.length, letters: await waitingLetters(env.NEON_DATABASE_URL) });
  }
  const found = /^[\w-]{8,40}$/.test(rest) ? await letterPart(env.NEON_DATABASE_URL, rest, Number(url.searchParams.get("part") ?? 0)) : null;
  if (!found) return json({ error: "This has already been taken in on another device." }, 404);
  return new Response(found.bytes as BodyInit, { headers: { "content-type": "application/octet-stream", "x-parts": String(found.parts), "x-content-type-options": "nosniff", "cache-control": "no-store" } });
}
