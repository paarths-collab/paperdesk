// GET /api/feed?url=…&etag=…&modified=… — the server only fetches a feed (or the page that names one) and hands it
// to the app as text. Nothing is kept here. Every step goes through the same guard as other outside fetches.
import { requireUser, type AuthEnv } from "./auth";
import { FetchError } from "./errors";
import { discard, networkError, readCapped } from "./fetchPage";
import { botCheck, decodeText, follow, jsonAnswer, ownRequest, TURNED_AWAY, userAgent } from "./outside";

export interface FeedEnv extends AuthEnv {
  READER_CONTACT?: string;
}

/** A longer feed is cut after its last whole item. */
export const MAX_FEED_BYTES = 4_000_000;
/** The answer is JSON, and escaping makes text longer: this stays under the host's 4.5 MB. */
const MAX_ANSWER_BYTES = 4_400_000;
const TIMEOUT = 20_000;
const ACCEPT = "application/atom+xml, application/rss+xml, application/feed+json, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5";

export interface FeedAnswer {
  status: number;
  url: string;
  moved: boolean;
  etag: string;
  modified: string;
  /** Seconds the source asks to be left alone for (Cache-Control). */
  maxAge: number;
  /** Seconds to wait, from Retry-After. */
  retryAfter: number;
  type: string;
  text: string;
}

function retrySeconds(value: string | null, now: number): number {
  if (!value) return 0;
  const n = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
}

/** The items of a JSON Feed up to the last one that is whole. */
function cutJson(text: string): string {
  const list = /"items"\s*:\s*\[/.exec(text);
  if (!list) return text;
  let depth = 0, inString = false, whole = list.index + list[0].length;
  for (let i = whole; i < text.length; i++) {
    const c = text[i];
    if (inString) { if (c === "\\") i++; else if (c === '"') inString = false; }
    else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { if (--depth === 0) whole = i + 1; else if (depth < 0) break; }
  }
  return text.slice(0, whole) + "]}";
}

/** Cuts a feed that was too long after its last whole item and closes what was open. */
export function cutAtItem(text: string): string {
  const start = text.slice(0, 4000).trimStart();
  if (start.startsWith("{")) return cutJson(text);
  const root = /<(rss|feed|rdf:RDF|(?:\w+:)?feed)[\s>]/.exec(start)?.[1];
  if (!root) return text; // a page: the start of it is all that is wanted
  let end = -1;
  for (const m of text.matchAll(/<\/(?:\w+:)?(?:item|entry)\s*>/g)) end = m.index + m[0].length;
  const head = end < 0 ? text.search(/<(?:\w+:)?(?:item|entry)[\s>]/) : end;
  if (head < 0) return text;
  return text.slice(0, head) + (root === "rss" ? "</channel></rss>" : `</${root}>`);
}

/** The text, shortened until it also fits once written as JSON. */
export function fitting(text: string, cut: boolean): string {
  let out = cut ? cutAtItem(text) : text, room = text.length;
  while (new TextEncoder().encode(JSON.stringify(out)).byteLength > MAX_ANSWER_BYTES) {
    room = Math.floor(room * 0.9);
    out = cutAtItem(text.slice(0, room));
  }
  return out;
}

export async function handleFeed(request: Request, env: FeedEnv): Promise<Response> {
  await requireUser(request, env);
  ownRequest(request);
  const params = new URL(request.url).searchParams;
  const target = params.get("url")?.trim() ?? "";
  if (!target) throw new FetchError("bad-url", "Say which address to look at.");
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT)]);
  // Sent back exactly as they came (some servers leave the quotation marks off); no line breaks, so no other header.
  const tag = (name: string) => (params.get(name) ?? "").replace(/[^\t\x20-\x7e]/g, "").slice(0, 512);
  const etag = tag("etag"), modified = tag("modified");
  try {
    const { response, url, moved } = await follow(target, signal, () => ({
      "User-Agent": userAgent(env.READER_CONTACT, "feed reader"), Accept: ACCEPT,
      ...(etag ? { "If-None-Match": etag } : {}), ...(modified ? { "If-Modified-Since": modified } : {}),
    }));
    const h = response.headers;
    const type = h.get("content-type")?.trim() ?? "";
    let text = "";
    // Error pages aren't wanted, but a 403 or 503 may be a bot check, which is said as one.
    if (response.status === 200 || response.status === 226 || response.status === 403 || response.status === 503) {
      const bytes = await readCapped(response, MAX_FEED_BYTES + 1, signal, true);
      text = decodeText(bytes.subarray(0, MAX_FEED_BYTES), type);
      if (botCheck(response, text)) throw new FetchError("blocked", TURNED_AWAY);
      text = response.status === 200 || response.status === 226 ? fitting(text, bytes.length > MAX_FEED_BYTES) : "";
    } else {
      if (botCheck(response, "")) throw new FetchError("blocked", TURNED_AWAY);
      discard(response);
    }
    const answer: FeedAnswer = {
      status: response.status === 226 ? 200 : response.status, url: url.href, moved,
      etag: h.get("etag") ?? "", modified: h.get("last-modified") ?? "",
      maxAge: Number(/max-age\s*=\s*(\d+)/i.exec(h.get("cache-control") ?? "")?.[1] ?? 0),
      retryAfter: retrySeconds(h.get("retry-after"), Date.now()), type, text,
    };
    return jsonAnswer(answer);
  } catch (e) {
    throw networkError(e, signal);
  }
}
