import { decodeHtml } from "./charset";
import { FetchError, MESSAGES } from "./errors";
import { isAllowed, parseRobots, rulesFor, type RobotsRule } from "./robots";
import { checkUrl } from "./urlCheck";
import { publicFetch } from "./publicFetch";

export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PaperdeskApp/0.1 (personal reading app)";

export const MAX_BYTES = 6 * 1024 * 1024;
/** Leave room below Vercel's 4.5 MB response limit, including JSON escaping and metadata. */
export const MAX_RESULT_BYTES = 4 * 1024 * 1024;
export const MAX_REDIRECTS = 5;
export const TIMEOUT_MS = 12_000;
const ROBOTS_TIMEOUT_MS = 4_000;
const ROBOTS_MAX_BYTES = 512 * 1024; // RFC 9309: parse at least 500 KiB

const HEADERS = {
  "User-Agent": USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en",
};
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const BLOCKED = new Set([401, 402, 403, 405, 429]);

export interface FetchPageOptions {
  /** Check robots.txt (default true). */
  obeyRobots?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  /** How long robots.txt may take before it counts as missing (default 4 s). */
  robotsTimeoutMs?: number;
}

export interface FetchedPage {
  html: string;
  url: string;
  contentType: string;
}

/** Servers that put raw UTF-8 in Location arrive as Latin-1 characters; read them back as UTF-8. */
export function utf8Header(value: string): string {
  if (!/[\x80-\xff]/.test(value) || /[^\x00-\xff]/.test(value)) return value;
  try {
    const bytes = Uint8Array.from(value, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return value;
  }
}

export function discard(res: Response): void {
  res.body?.cancel().catch(() => {});
}

/**
 * GET a URL, following up to MAX_REDIRECTS redirects by hand and checking every hop like the first
 * link. `beforeEach` runs before each request (robots.txt). Returns the last response and its URL.
 */
export async function followRedirects(
  start: string,
  signal: AbortSignal,
  beforeEach?: (url: URL) => Promise<void>,
  headers: Record<string, string> | ((url: URL) => Record<string, string>) = HEADERS,
): Promise<{ response: Response; url: URL }> {
  let url = checkUrl(start, false);
  for (let hop = 0; ; hop++) {
    if (beforeEach) await beforeEach(url);
    const response = await publicFetch(url.href, { method: "GET", headers: typeof headers === "function" ? headers(url) : headers, signal });
    const location = response.headers.get("location")?.trim();
    if (!REDIRECTS.has(response.status) || !location) return { response, url };
    discard(response);
    if (hop >= MAX_REDIRECTS) throw new FetchError("network", MESSAGES.tooManyRedirects);
    let next: URL;
    try {
      next = new URL(utf8Header(location), url);
    } catch {
      throw new FetchError("bad-url", MESSAGES.redirectBad);
    }
    url = checkUrl(next.href, true);
  }
}

/** Read a body, stopping at `max` bytes: throw too-big, or (truncate) keep what fits. */
export async function readCapped(res: Response, max: number, signal: AbortSignal, truncate = false): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (!truncate && Number.isFinite(declared) && declared > max) {
    discard(res);
    throw new FetchError("too-big", MESSAGES.tooBig);
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  aborted.catch(() => {});
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      if (total + value.byteLength > max) {
        if (!truncate) throw new FetchError("too-big", MESSAGES.tooBig);
        chunks.push(value.subarray(0, max - total));
        total = max;
        reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw e;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** The rules robots.txt gives our agent for an origin; [] (allow) when it's missing or unreadable. */
async function loadRobots(origin: string, signal: AbortSignal, timeoutMs: number): Promise<RobotsRule[]> {
  const robotsSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  try {
    const { response } = await followRedirects(`${origin}/robots.txt`, robotsSignal);
    if (!response.ok) {
      discard(response); // 4xx: no rules. 5xx: RFC 9309 says disallow, but we choose to allow.
      return [];
    }
    const bytes = await readCapped(response, ROBOTS_MAX_BYTES, robotsSignal, true);
    return rulesFor(parseRobots(new TextDecoder("utf-8").decode(bytes)));
  } catch {
    return [];
  }
}

function statusMessage(status: number): string {
  if (status === 404 || status === 410) return `The site says that page doesn't exist (error ${status}).`;
  if (status === 530) return "Couldn't find that site. Check the link.";
  if (status >= 500) return `The site had a problem (error ${status}). Try again later.`;
  if (status >= 300 && status < 400) return `The site sent a redirect without saying where to (error ${status}).`;
  return `The site answered with error ${status}.`;
}

function notHtml(contentType: string): FetchError {
  const type = contentType || "unknown type";
  const hint = /pdf|epub|wordprocessingml|markdown|text\/plain/i.test(contentType) ? " Download it, then use Upload a file." : " Try Paste instead.";
  return new FetchError("not-html", `That link isn't a web page (${type}).${hint}`);
}

// Servers sometimes label a download as text/html. The first bytes say what it really is.
function binaryKind(bytes: Uint8Array): "pdf" | "file" | null {
  const head = bytes.subarray(0, 1024);
  const starts = (...sig: number[]) => sig.every((b, i) => head[i] === b);
  let i = 0;
  while (i < head.length && i < 16 && (head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d || head[i] === 0xef || head[i] === 0xbb || head[i] === 0xbf)) i++;
  if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return "pdf"; // %PDF-
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x89, 0x50, 0x4e, 0x47) || starts(0x47, 0x49, 0x46, 0x38) || starts(0xff, 0xd8, 0xff) || starts(0x1f, 0x8b)) return "file"; // zip, png, gif, jpeg, gzip
  // Text never contains NUL bytes (UTF-16 pages are decoded elsewhere and start with a BOM).
  if (!(starts(0xff, 0xfe) || starts(0xfe, 0xff)) && head.includes(0)) return "file";
  return null;
}

const looksLikeHtml = (text: string) => /<(!doctype\s+html|html[\s>]|head[\s>]|body[\s>])/i.test(text.slice(0, 2048));

export function networkError(e: unknown, signal: AbortSignal): FetchError {
  if (e instanceof FetchError) return e;
  const name = (e as { name?: string } | null)?.name;
  if (signal.aborted || name === "TimeoutError" || name === "AbortError") return new FetchError("timeout", MESSAGES.timeout);
  const message = String((e as { message?: string } | null)?.message ?? "");
  if (/certificate|ssl|tls/i.test(message)) return new FetchError("network", MESSAGES.tls);
  return new FetchError("network", MESSAGES.network);
}

/** Fetch a public web page for the reader. Throws FetchError with a plain-English message. */
export async function fetchPage(input: string, opts: FetchPageOptions = {}): Promise<FetchedPage> {
  const { obeyRobots = true, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES, robotsTimeoutMs = ROBOTS_TIMEOUT_MS } = opts;
  const signal = AbortSignal.timeout(timeoutMs);
  const robotsCache = new Map<string, Promise<RobotsRule[]>>();
  const checkRobots = async (url: URL) => {
    let rules = robotsCache.get(url.origin);
    if (!rules) {
      rules = loadRobots(url.origin, signal, robotsTimeoutMs);
      robotsCache.set(url.origin, rules);
    }
    if (!isAllowed(await rules, url.pathname + url.search)) throw new FetchError("robots", MESSAGES.robots);
  };

  try {
    const { response, url } = await followRedirects(input, signal, obeyRobots ? checkRobots : undefined);
    const mitigated = (response.headers.get("cf-mitigated") ?? "").toLowerCase();
    if (response.status === 429 && response.headers.has("retry-after")) {
      const after = response.headers.get("retry-after")!, wait = Number(after) || (Date.parse(after) - Date.now()) / 1000;
      discard(response);
      // The app reads the minutes out of these words, to leave the site alone that long.
      throw new FetchError("blocked", `That site asks for a pause of about ${Math.min(60, Math.max(1, Math.ceil(wait / 60) || 1))} minutes before it is asked again.`);
    }
    if (BLOCKED.has(response.status) || mitigated.includes("challenge")) {
      discard(response); // never keep a block page
      throw new FetchError("blocked", MESSAGES.blocked);
    }
    if (!response.ok) {
      discard(response);
      throw new FetchError("network", statusMessage(response.status));
    }
    const contentType = response.headers.get("content-type")?.trim() ?? "";
    const mime = contentType.split(";")[0].trim().toLowerCase();
    const isHtml = mime.includes("html");
    const maybeHtml = mime === "" || mime.endsWith("/xml") || mime.endsWith("+xml");
    if (!isHtml && !maybeHtml) {
      discard(response);
      throw notHtml(contentType);
    }
    const bytes = await readCapped(response, maxBytes, signal);
    const binary = binaryKind(bytes);
    if (binary === "pdf") throw new FetchError("not-html", "That link is a PDF file, not a web page. Download it, then use Upload a file.");
    if (binary) throw new FetchError("not-html", "That link is a file, not a web page. If it is a book or a document, download it, then use Upload a file.");
    const html = decodeHtml(bytes, contentType);
    if (!isHtml && !looksLikeHtml(html.trimStart())) throw notHtml(contentType);
    if (new TextEncoder().encode(JSON.stringify(html)).byteLength > MAX_RESULT_BYTES) {
      throw new FetchError("too-big", "That page is too large to import. Use Capture from my browser or Paste.");
    }
    return { html, url: url.href, contentType: contentType || "text/html" };
  } catch (e) {
    throw networkError(e, signal);
  }
}
