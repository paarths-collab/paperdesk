/*
 * Files from other sites (a book from a catalogue, a file behind a share link) come through the server, because a
 * page may not read them itself. They are handed on in parts, since the hosting refuses answers over 4.5 MB: the app
 * asks for the next part until there is none (src/lib/getFile.ts).
 *
 * A site that can send a piece of a file is asked for just that piece. From the others the whole file is fetched once
 * and kept in the server's memory for a few minutes. Nothing is ever written down.
 *
 * Every address, also each one a site sends on to, is checked like the address of a page (urlCheck, publicFetch). The
 * answer can't be shown or run as a page: it is a download of unknown kind, and what the site said about the file is
 * in headers of its own. Whoever calls this has to check first who is asking.
 */
import { createHash } from "node:crypto";
import { FetchError } from "./errors";
import { discard, followRedirects, networkError, readCapped, USER_AGENT } from "./fetchPage";

export const FILE_PART = 4_000_000;
/** The largest file that is handed on at all, and the largest from a site that can't send pieces (it has to be held). */
export const MAX_FILE = 60_000_000, MAX_HELD = 40_000_000;
const HELD_FILES = 2, HELD_FOR = 5 * 60_000, AT_ONCE = 3;
/** How long a site may take to begin, and to send what was asked for. */
const TO_BEGIN = 20_000, TO_SEND = 90_000;

export interface RelayOptions {
  /** The app's own request: when the person presses Stop, the work here stops too. */
  signal: AbortSignal;
  /** Where this part begins, and what the first part said in x-file-tag. */
  from?: number;
  tag?: string;
  /** Only these addresses, asked at every step. */
  allow?: (url: URL) => boolean;
  /** For the first site only (a password, a key), never for one it sends on to. */
  headers?: Record<string, string>;
  max?: number;
  /** What to say when a web page comes instead of a file. */
  page?: string;
}

interface Held { bytes: Uint8Array; type: string; name: string; url: string; tag: string; at: number; timer: ReturnType<typeof setTimeout> }
const held = new Map<string, Held>();
let busy = 0;

const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("base64url").slice(0, 20);
const forget = (key: string) => { clearTimeout(held.get(key)?.timer); held.delete(key); };
/** For tests: nothing kept, nothing under way. */
export function forgetFiles(): void { for (const key of held.keys()) forget(key); busy = 0; }

function hold(key: string, file: Omit<Held, "at" | "timer">): Held {
  forget(key);
  for (const [old] of [...held].sort((a, b) => a[1].at - b[1].at).slice(0, Math.max(0, held.size - HELD_FILES + 1))) forget(old);
  const timer = setTimeout(() => held.delete(key), HELD_FOR);
  timer.unref?.(); // Never keeps the server from stopping.
  const kept = { ...file, at: Date.now(), timer };
  held.set(key, kept);
  return kept;
}

/** The file's name as the site gives it, or the end of its address. Never a path, never longer than a name should be. */
export function fileName(disposition: string | null, url: URL): string {
  let name = "";
  const star = /filename\*\s*=\s*(?:utf-8|iso-8859-1)?'[^']*'([^;]+)/i.exec(disposition ?? ""), plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition ?? "");
  if (star) try { name = decodeURIComponent(star[1].trim()); } catch { /* not what it says it is */ }
  if (!name && plain) {
    name = (plain[1]?.replace(/\\(.)/g, "$1") ?? plain[2]).trim();
    // Many servers put UTF-8 there as it is, which arrives as one character per byte.
    if (/[\x80-\xff]/.test(name) && !/[^\x00-\xff]/.test(name)) try { name = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(name, (c) => c.charCodeAt(0))); } catch { /* then it was Latin after all */ }
  }
  if (!name) { const last = url.pathname.split("/").filter(Boolean).at(-1) ?? ""; try { name = decodeURIComponent(last); } catch { name = last; } }
  name = name.split(/[/\\]/).at(-1)!.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (name.length <= 150) return name || "file";
  const dot = name.lastIndexOf("."), ending = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
  return name.slice(0, 150 - ending.length) + ending;
}

/** A page where a file was asked for: a sign-in form, "file not found" with a friendly face, a bot check. */
function isPage(type: string, bytes: Uint8Array): boolean {
  if (type === "text/html" || type === "application/xhtml+xml") return true;
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 300)).replace(/^\u00ef\u00bb\u00bf/, "").trimStart().toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html");
}

const tooLarge = (bytes: number) => new FetchError("too-big", `That file is too large to fetch here (over ${Math.round(bytes / 1_000_000)} MB). Download it in your browser, then choose the file.`);
const changed = () => new FetchError("network", "That file changed while it was being fetched.", 409);

function refusal(status: number): FetchError {
  if (status === 401 || status === 402 || status === 403) return new FetchError("blocked", `That file isn't open to everyone: the site wants a sign-in or refuses apps (error ${status}).`);
  if (status === 404 || status === 410) return new FetchError("network", `The site says that file doesn't exist (error ${status}).`);
  if (status === 429) return new FetchError("blocked", "That site has had too many requests. Try again in a few minutes.");
  if (status >= 500) return new FetchError("network", `The site had a problem (error ${status}). Try again later.`);
  return new FetchError("network", `The site answered with error ${status}.`);
}

function answer(bytes: Uint8Array, about: { from: number; size: number | null; type: string; name: string; url: string; tag: string }): Response {
  const next = about.from + bytes.byteLength;
  const more = about.size === null ? bytes.byteLength === FILE_PART : next < about.size;
  const headers: Record<string, string> = {
    "content-type": "application/octet-stream",
    "content-length": String(bytes.byteLength),
    "content-disposition": "attachment",
    "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
    "cross-origin-resource-policy": "same-origin",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "x-file-from": String(about.from),
    "x-file-type": about.type,
    "x-file-name": encodeURIComponent(about.name),
    "x-file-url": about.url,
    "x-file-tag": about.tag,
  };
  if (about.size !== null) headers["x-file-size"] = String(about.size);
  if (more) headers["x-file-next"] = String(next);
  return new Response(bytes as BodyInit, { headers });
}

/** One part of the file at `target`, as the answer to give to the app. */
export async function relay(target: string, { signal, from = 0, tag = "", allow, headers = {}, max = MAX_FILE, page = "That address opens a web page, not a file." }: RelayOptions): Promise<Response> {
  if (!Number.isSafeInteger(from) || from < 0 || from >= max) throw new FetchError("bad-url", "That part of the file doesn't exist.");
  const key = hash(target + "\n" + JSON.stringify(headers));
  const give = (file: Held) => {
    if (from && (from >= file.bytes.byteLength || (tag && tag !== file.tag))) throw changed();
    const part = file.bytes.slice(from, from + FILE_PART), size = file.bytes.byteLength;
    if (from + part.byteLength >= size) forget(key); // That was the last of it.
    return answer(part, { ...file, from, size });
  };
  const kept = held.get(key);
  // Asked for from the start again: fetch it anew, it may be another file by now.
  if (kept && from) return give(kept);
  if (busy >= AT_ONCE) throw new FetchError("network", "Too many files at once. The rest can follow in a moment.", 429);

  busy++;
  const late = new AbortController(), stop = AbortSignal.any([signal, late.signal]);
  const timeUp = () => late.abort(new DOMException("Too slow", "TimeoutError"));
  let timer = setTimeout(timeUp, TO_BEGIN);
  try {
    let first = "";
    const refuse = async (url: URL) => {
      first ||= url.origin;
      if (allow && !allow(url)) throw new FetchError("not-public", "That link leads to a place Paperdesk doesn't fetch files from.");
    };
    // Pieces only make sense of the file as it is, so it mustn't be packed for the journey.
    const ask = (pieces: boolean) => followRedirects(target, stop, refuse, (url) => ({
      "User-Agent": USER_AGENT, Accept: "*/*", "Accept-Encoding": "identity", ...(pieces ? { Range: `bytes=${from}-${from + FILE_PART - 1}` } : {}), ...(url.origin === first ? headers : {}),
    }));
    let { response, url } = await ask(true);
    const packed = !/^(identity)?$/i.test(response.headers.get("content-encoding")?.trim() ?? "");
    const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(response.headers.get("content-range")?.trim() ?? "");
    if (response.status === 206 && (packed || !range || Number(range[1]) !== from)) { discard(response); ({ response, url } = await ask(false)); }
    clearTimeout(timer);
    timer = setTimeout(timeUp, TO_SEND);

    if (response.status === 416) {
      discard(response);
      if (!from) throw new FetchError("network", "That file is empty.");
      // The site hadn't said how long the file is, and it ended exactly with the last part.
      if (response.headers.get("content-range")?.trim() === `bytes */${from}`) return answer(new Uint8Array(0), { from, size: from, type: "", name: fileName(null, url), url: url.href, tag });
      throw changed();
    }
    if (!response.ok) { discard(response); throw refusal(response.status); }
    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase().replace(/[^\w.+/-]/g, ""), name = fileName(response.headers.get("content-disposition"), url);
    const about = { type, name, url: url.href };

    if (response.status === 206) {
      const size = range![3] === "*" ? null : Number(range![3]);
      if (size !== null && size > max) { discard(response); throw tooLarge(max); }
      const mark = response.headers.get("etag") ?? response.headers.get("last-modified") ?? "", now = hash(`${mark}|${size}`);
      if (from && tag && tag !== now) { discard(response); throw changed(); }
      const bytes = await readCapped(response, FILE_PART, stop, true);
      if (!from && isPage(type, bytes)) throw new FetchError("not-html", page);
      if (!bytes.byteLength || (size !== null && bytes.byteLength < Math.min(FILE_PART, size - from))) throw new FetchError("network", "The site stopped in the middle of the file. Try again.");
      return answer(bytes, { ...about, from, size, tag: now });
    }

    // The whole file at once.
    const most = Math.min(max, MAX_HELD);
    if (type === "text/html" || type === "application/xhtml+xml") { discard(response); throw new FetchError("not-html", page); }
    if (Number(response.headers.get("content-length")) > most) { discard(response); throw tooLarge(most); }
    const bytes = await readCapped(response, most, stop);
    if (!bytes.byteLength) throw new FetchError("network", "That file is empty.");
    if (isPage(type, bytes)) throw new FetchError("not-html", page);
    return give(hold(key, { ...about, bytes, tag: hash(bytes) }));
  } catch (e) {
    const error = networkError(e, stop);
    if (error.code === "too-big" && !/fetch here/.test(error.message)) throw tooLarge(Math.min(max, MAX_HELD));
    throw error;
  } finally {
    clearTimeout(timer);
    busy--;
  }
}
