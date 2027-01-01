// Paperdesk on the person's own computer has no database of its own. What lives on the server it syncs with is asked
// for there, with the private key that only the computer's own .env holds; the page never sees that key.
import type { Env } from "./index";

const MAX = 1_000_000;
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function forward(request: Request, env: Env): Promise<Response> {
  const origin = new URL(env.READER_SYNC_ORIGIN!);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)
    return fail("Use your Paperdesk HTTPS origin for sync.", 503);
  const { pathname, search } = new URL(request.url), sends = request.method !== "GET" && request.method !== "HEAD";
  const body = sends ? await request.arrayBuffer() : undefined;
  if (body && body.byteLength > MAX) return fail("That is too large to send.", 413);
  const headers: Record<string, string> = { authorization: "Bearer " + env.READER_ACCESS_KEY!.trim() };
  if (sends) headers["content-type"] = request.headers.get("content-type") ?? "application/json";
  try {
    const response = await fetch(origin.origin + pathname + search, { method: request.method, redirect: "error", headers, body, signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]) });
    const out = new Headers({ "cache-control": "no-store" });
    for (const name of ["content-type", "x-parts", "x-content-type-options"]) { const v = response.headers.get(name); if (v) out.set(name, v); }
    // An older server answers a route it doesn't know with a page or a 404: the same as having no letter box.
    return new Response(response.body, { status: response.status, headers: out });
  } catch { return fail("Couldn't reach your Paperdesk server.", 502); }
}
