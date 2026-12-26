// GET /api/lookup: words in Wiktionary and topics in Wikipedia. For signed-in people only.
import { requireUser } from "./auth";
import type { Env } from "./index";

export async function handleLookup(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  return new Response(JSON.stringify({ error: "Looking up words isn’t available on this server.", code: "not-set-up" }), { status: 404, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
