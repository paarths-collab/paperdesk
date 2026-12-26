// Asking the Paperdesk server to fetch something from another site: feeds, catalogues and books. A browser isn't
// allowed to read other sites itself.
import { isOnline } from "../online";
import { ReaderError } from "../types";
import { apiFetch } from "../workspace";

export const NO_SERVER = "This needs the Paperdesk server, signed in, and it isn’t reachable here.";
export const OFFLINE = "You’re offline. Try again when you’re connected.";

/** A refusal with the server's own word for it, so a screen can offer another way. */
export class AskError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = "AskError"; }
}

export async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set("x-paperdesk", "1");
    res = await apiFetch(path, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(75_000) });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    if ((e as Error)?.name === "TimeoutError") throw new AskError("timeout", "That took too long. Try again.");
    throw new AskError("no-server", isOnline() ? NO_SERVER : OFFLINE);
  }
  if (res.ok) return res;
  let body: { code?: unknown; error?: unknown } = {};
  try { body = await res.json(); } catch { /* a static host's page */ }
  if (typeof body.error !== "string" || res.status === 401) throw new AskError("no-server", NO_SERVER);
  throw new AskError(typeof body.code === "string" ? body.code : "network", body.error);
}

export async function askJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await ask(path, init);
  try { return (await res.json()) as T; } catch { throw new AskError("no-server", NO_SERVER); }
}

/** A sentence for the person, whatever went wrong. */
export const said = (e: unknown): string => (e instanceof AskError || e instanceof ReaderError ? e.message : (e as Error)?.message || "Something went wrong. Try again.");

export interface FeedAnswer { status: number; url: string; moved: boolean; etag: string; modified: string; maxAge: number; retryAfter: number; type: string; text: string }

export function getFeed(url: string, was: { etag?: string; modified?: string } = {}, signal?: AbortSignal): Promise<FeedAnswer> {
  const q = new URLSearchParams({ url });
  if (was.etag) q.set("etag", was.etag);
  if (was.modified) q.set("modified", was.modified);
  return askJson<FeedAnswer>("/api/feed?" + q, { signal });
}
export type GetFeed = typeof getFeed;
