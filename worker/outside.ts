// What the feed and book routes share: who we say we are, a queue per source so that nobody is asked faster than
// they allow, redirects followed one checked step at a time, and text read into UTF-8.
import { FetchError, MESSAGES } from "./errors";
import { discard, utf8Header, MAX_REDIRECTS } from "./fetchPage";
import { publicFetch } from "./publicFetch";
import { checkUrl } from "./urlCheck";

const APP = "Paperdesk/0.1";
/** An honest name, with the owner's contact address when there is one. */
export const userAgent = (contact: string | undefined, what: string): string => `${APP} (${what}${contact?.trim() ? `; +${contact.trim()}` : ""})`;

const under = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

/** Sources that ask to be told how to reach whoever is calling: without READER_CONTACT we don't call them. */
const ASK_CONTACT = ["gutenberg.org", "openlibrary.org", "wmcloud.org"];
export const needsContact = (host: string): boolean => ASK_CONTACT.some((d) => under(host, d));

/** The shortest time between two requests to a source (milliseconds). arXiv asks for one every three seconds. */
const PACE: [string, number][] = [["arxiv.org", 3000], ["gutenberg.org", 1500], ["openlibrary.org", 1000], ["standardebooks.org", 1000], ["archive.org", 1000]];
const MOST_WAITING = 20;
let lanes = new Map<string, { tail: Promise<unknown>; waiting: number; last: number }>();
let scale = 1;
/** For tests: forget the queues, and shorten the pauses. */
export const resetPace = (speed = 1) => { lanes = new Map(); scale = speed; };

/** Runs `work` in its source's queue: one at a time for everybody, with the source's pause between starts. */
export async function paced<T>(url: URL, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const source = PACE.find(([d]) => under(url.hostname, d));
  if (!source) return work();
  const [name, gap] = source;
  const lane = lanes.get(name) ?? { tail: Promise.resolve(), waiting: 0, last: 0 };
  lanes.set(name, lane);
  if (lane.waiting >= MOST_WAITING) throw new FetchError("blocked", "Too many people are asking that source at once. Try again in a minute.", 429);
  lane.waiting++;
  const turn = lane.tail.then(async () => {
    signal.throwIfAborted();
    const wait = lane.last + gap * scale - Date.now();
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    signal.throwIfAborted();
    lane.last = Date.now();
    return work();
  });
  lane.tail = turn.catch(() => {});
  try { return await turn; } finally { lane.waiting--; }
}

/** Is this address one the owner listed in CATALOGUE_PRIVATE_HOSTS ("host" or "host:port", separated by commas)? */
export function listedHost(url: URL, list: string | undefined): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const entries = (list ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return entries.includes(url.host.toLowerCase()) || entries.includes(url.hostname.toLowerCase());
}

export interface Followed {
  response: Response;
  url: URL;
  /** Every step that was taken was a permanent one (301 or 308). */
  moved: boolean;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * GET an address, following redirects by hand and checking each step like the first. `headers` is asked for every
 * step, so that a password is only ever sent where it belongs. `privateHosts` lets the owner's listed home
 * servers through, and only when the first address is itself one of them.
 */
export async function follow(start: string, signal: AbortSignal, headers: (url: URL) => Record<string, string>, privateHosts?: string): Promise<Followed> {
  let first: URL | null = null;
  try { first = new URL(start.trim()); } catch { /* checkUrl says what is wrong */ }
  const home = !!first && !first.username && !first.password && listedHost(first, privateHosts);
  const check = (raw: string, redirected: boolean): URL => {
    if (home) {
      const u = new URL(raw);
      if (listedHost(u, privateHosts) && !u.username && !u.password) return u;
    }
    return checkUrl(raw, redirected);
  };
  let url = check(start.trim(), false), moved = true, hops = 0;
  for (;;) {
    const current = url;
    const response = await paced(current, signal, () => {
      const init: RequestInit = { method: "GET", headers: headers(current), signal, redirect: "manual" };
      // A listed home server is dialled as it is: publicFetch exists to refuse exactly those addresses.
      return home && listedHost(current, privateHosts) ? fetch(current.href, init) : publicFetch(current.href, init);
    });
    const location = response.headers.get("location")?.trim();
    if (!REDIRECTS.has(response.status) || !location) return { response, url, moved: moved && hops > 0 };
    discard(response);
    if (hops++ >= MAX_REDIRECTS) throw new FetchError("network", MESSAGES.tooManyRedirects);
    moved &&= response.status === 301 || response.status === 308;
    let next: URL;
    try { next = new URL(utf8Header(location), url); } catch { throw new FetchError("bad-url", MESSAGES.redirectBad); }
    url = check(next.href, true);
  }
}

/** A charset the runtime knows, or null. */
function decoderFor(label: string): TextDecoder | null {
  try { return new TextDecoder(label.trim().toLowerCase()); } catch { return null; }
}

/** Byte-order mark, then valid UTF-8, then what the server or the file declares, then windows-1252. */
export function decodeText(bytes: Uint8Array, contentType: string): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0)) return new TextDecoder("utf-16le").decode(bytes);
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c)) return new TextDecoder("utf-16be").decode(bytes);
  try {
    // A file cut short may end in half a letter: that is still UTF-8.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
  } catch { /* something else */ }
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  const declared = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1]
    ?? /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1]
    ?? /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1];
  return ((declared && !/^utf-?8$/i.test(declared) && decoderFor(declared)) || new TextDecoder("windows-1252")).decode(bytes);
}

/** A bot check in place of what was asked for. It is reported, never worked around. */
export function botCheck(response: Response, text: string): boolean {
  if ((response.headers.get("cf-mitigated") ?? "").toLowerCase().includes("challenge")) return true;
  const start = text.slice(0, 20_000).trimStart();
  return /^<(!doctype\s+html|html)/i.test(start) && /cf-challenge|challenge-platform|__cf_chl|captcha|<title>\s*(just a moment|one moment, please|attention required|access denied|are you a robot)|checking your browser|verify (that )?you are (a )?human/i.test(start);
}
export const TURNED_AWAY = "This site turned the automatic request away.";

export const jsonAnswer = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** Like the picture route: only the app itself can ask (a link or a form on another site can't send the header). */
export function ownRequest(request: Request): void {
  if (request.headers.get("x-paperdesk") !== "1") throw new FetchError("unauthorized", "Only Paperdesk itself can ask this.", 403);
}
