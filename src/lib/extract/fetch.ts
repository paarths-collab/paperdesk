// Fetching a page through the Paperdesk server (/api/fetch, contract section A).
import { isOnline } from "../online";
import { apiFetch } from "../workspace";
import { ReaderError, type ReaderErrorCode } from "../types";
import { parseWebUrl } from "./url";

const CODES: ReaderErrorCode[] = ["blocked", "robots", "not-public", "not-html", "too-big", "timeout", "network", "no-article", "no-server", "quota", "bad-url"];
const NO_SERVER = "Adding by link needs the Paperdesk server, and it isn’t reachable. Paste the article instead.";
const OFFLINE = "You’re offline, so Paperdesk can’t open that link now. Try again when you’re connected, or paste the article instead.";

/** The server gives up on a page after 16 s. Past this, it is the server that doesn't answer. */
const PATIENCE_MS = 30_000;

const isAbort = (e: unknown) => !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";

/**
 * Downloads a page through /api/fetch. Network failure, a 404 or a reply that isn't the server's JSON
 * (a static host's page) mean ReaderError("no-server"); the server's own errors keep their code and words.
 */
export async function fetchPage(url: string, opts: { signal?: AbortSignal } = {}): Promise<{ html: string; url: string }> {
  const target = parseWebUrl(url).href;
  // Our own stop, so that running out of time isn't taken for the person's "never mind".
  const stop = new AbortController(), giveUp = () => stop.abort(opts.signal?.reason);
  let late = false;
  const timer = setTimeout(() => { late = true; stop.abort(); }, PATIENCE_MS);
  opts.signal?.addEventListener("abort", giveUp);
  let res: Response, j: unknown = null;
  try {
    try {
      res = await apiFetch("/api/fetch?url=" + encodeURIComponent(target), { headers: { Accept: "application/json" }, signal: stop.signal });
    } catch (e) {
      if (isAbort(e) && !late) throw e;
      throw new ReaderError("no-server", isOnline() ? NO_SERVER : OFFLINE);
    }
    if (res.status === 404) throw new ReaderError("no-server", NO_SERVER);
    try { j = await res.json(); } catch (e) {
      if (isAbort(e) && !late) throw e;
      j = null;
    }
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", giveUp);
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
