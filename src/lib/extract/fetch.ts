// Fetching a page through the Paperdesk server (/api/fetch, contract section A).
import { isOnline } from "../online";
import { apiFetch } from "../workspace";
import { ReaderError, type ReaderErrorCode } from "../types";
import { parseWebUrl } from "./url";

const CODES: ReaderErrorCode[] = ["blocked", "robots", "not-public", "not-html", "too-big", "timeout", "network", "no-article", "no-server", "quota", "bad-url"];
const NO_SERVER = "Adding by link needs the Paperdesk server, and it isn’t reachable. Paste the article instead.";
const OFFLINE = "You’re offline, so Paperdesk can’t open that link now. Try again when you’re connected, or paste the article instead.";

const isAbort = (e: unknown) => !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";

/**
 * Downloads a page through /api/fetch. Network failure, a 404 or a reply that isn't the server's JSON
 * (a static host's page) mean ReaderError("no-server"); the server's own errors keep their code and words.
 */
export async function fetchPage(url: string, opts: { signal?: AbortSignal } = {}): Promise<{ html: string; url: string }> {
  const target = parseWebUrl(url).href;
  let res: Response;
  try {
    res = await apiFetch("/api/fetch?url=" + encodeURIComponent(target), { headers: { Accept: "application/json" }, signal: opts.signal });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ReaderError("no-server", isOnline() ? NO_SERVER : OFFLINE);
  }
  if (res.status === 404) throw new ReaderError("no-server", NO_SERVER);
  let j: unknown = null;
  try { j = await res.json(); } catch (e) {
    if (isAbort(e)) throw e;
    j = null;
  }
  if (!j || typeof j !== "object") throw new ReaderError("no-server", NO_SERVER);
  const body = j as { html?: unknown; url?: unknown; error?: unknown; code?: unknown };
  if (typeof body.error === "string" || !res.ok) {
    if (typeof body.error !== "string" && typeof body.html !== "string") throw new ReaderError("no-server", NO_SERVER);
    const code = CODES.includes(body.code as ReaderErrorCode) ? (body.code as ReaderErrorCode) : res.status === 504 ? "timeout" : "network";
    throw new ReaderError(code, typeof body.error === "string" && body.error ? body.error : "Couldn’t fetch that link.");
  }
  if (typeof body.html !== "string") throw new ReaderError("no-server", NO_SERVER);
  return { html: body.html, url: typeof body.url === "string" && body.url ? body.url : target };
}
