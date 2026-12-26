// Small things the routes that take from outside share.
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const fail = (error: string, status: number) => json({ error }, status);

/** The body, unless it is larger than allowed: it is counted while it is read, whatever it says about itself. */
export async function readLimited(request: Request, limit: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length")) > limit) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(), pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(pieces);
    if ((size += value.length) > limit) { await reader.cancel().catch(() => {}); return null; }
    pieces.push(value);
  }
}

export async function jsonBody(request: Request, limit = 1_000_000): Promise<Record<string, unknown>> {
  const bytes = await readLimited(request, limit);
  try { const v = JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as unknown; return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}; } catch { return {}; }
}
