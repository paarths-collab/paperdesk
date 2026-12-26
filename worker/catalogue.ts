// GET /api/catalogue?url=…          a book catalogue (a list, its search description or its sign-in note) as text
// GET /api/catalogue/file?url=…&start=…  a book or a cover, raw, in parts the host can carry
// Only the app itself can ask, only what is pressed is fetched, and a password goes to the address it was typed for
// and nowhere else. Nothing is kept here.
import { requireUser, type AuthEnv } from "./auth";
import { FetchError } from "./errors";
import { discard, networkError, readCapped } from "./fetchPage";
import { botCheck, decodeText, follow, jsonAnswer, listedHost, needsContact, ownRequest, TURNED_AWAY, userAgent } from "./outside";

export interface CatalogueEnv extends AuthEnv {
  READER_CONTACT?: string;
  /** Home servers this Paperdesk may call although their address is private: "host" or "host:port", with commas. */
  CATALOGUE_PRIVATE_HOSTS?: string;
}

export const PART_BYTES = 4_000_000;
export const MAX_BOOK_BYTES = 60 * 1024 * 1024;
const MAX_TEXT_BYTES = 3_000_000;
/** Some catalogues take ten seconds to answer. */
const TIMEOUT = 30_000;
const AT_ONCE = 4;
let busy = 0;

const ACCEPT = "application/opds+json, application/opds-publication+json, application/atom+xml;profile=opds-catalog, application/atom+xml, application/opensearchdescription+xml, application/xml;q=0.9, */*;q=0.5";

/** Without the owner's contact address, sources that ask for one aren't called at all. */
function refuse(target: string, env: CatalogueEnv): Response | null {
  let host = "";
  try { host = new URL(target).hostname; } catch { return null; }
  if (env.READER_CONTACT?.trim() || !needsContact(host)) return null;
  return jsonAnswer({ code: "no-contact", error: "This Paperdesk has no contact address set, and this library asks for one. Open the book on their site instead." }, 409);
}

function open(request: Request, env: CatalogueEnv, target: string, signal: AbortSignal, more: Record<string, string>) {
  const origin = new URL(target).origin;
  const auth = request.headers.get("x-catalogue-auth") ?? "";
  return follow(target, signal, (url) => {
    if (refuse(url.href, env)) throw new FetchError("blocked", "That library asks for a contact address this Paperdesk doesn’t have.");
    return {
      "User-Agent": userAgent(env.READER_CONTACT, "book catalogue reader"), ...more,
      // Same scheme, host and port as the address it was typed for, or not at all.
      ...(url.origin === origin && /^Basic [A-Za-z0-9+/=]{1,1024}$/.test(auth) ? { Authorization: auth } : {}),
    };
  }, env.CATALOGUE_PRIVATE_HOSTS);
}

function targetOf(request: Request, env: CatalogueEnv): string {
  const target = new URL(request.url).searchParams.get("url")?.trim() ?? "";
  let url: URL;
  try { url = new URL(target); } catch { throw new FetchError("bad-url", "Use a full address starting with https://"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchError("bad-url", "Use a full address starting with https://");
  if (url.port && url.port !== "80" && url.port !== "443" && !listedHost(url, env.CATALOGUE_PRIVATE_HOSTS))
    throw new FetchError("bad-url", "This Paperdesk only calls the usual web ports. Ask whoever runs it to list your server.");
  return url.href;
}

/** A private address says what can be done about it. */
function explained(e: unknown, signal: AbortSignal): FetchError {
  const error = networkError(e, signal);
  return error.code === "not-public"
    ? new FetchError("not-public", "That server is on a private network, which this Paperdesk can’t reach. If you run Paperdesk yourself, list it in CATALOGUE_PRIVATE_HOSTS.")
    : error;
}

export async function handleCatalogue(request: Request, env: CatalogueEnv): Promise<Response> {
  await requireUser(request, env);
  ownRequest(request);
  const target = targetOf(request, env);
  const refused = refuse(target, env);
  if (refused) return refused;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT)]);
  try {
    const { response, url } = await open(request, env, target, signal, { Accept: ACCEPT });
    const type = response.headers.get("content-type")?.trim() ?? "";
    const bytes = await readCapped(response, MAX_TEXT_BYTES, signal);
    const text = decodeText(bytes, type);
    if (botCheck(response, text)) throw new FetchError("blocked", TURNED_AWAY);
    // The source's status travels inside the answer: a 401 of theirs must not sign anybody out of Paperdesk.
    return jsonAnswer({ status: response.status, url: url.href, type, text });
  } catch (e) {
    throw explained(e, signal);
  }
}

/** `length` bytes from `start` of a body that began at the beginning of the file. */
async function slice(response: Response, start: number, length: number, signal: AbortSignal): Promise<Uint8Array> {
  const all = await readCapped(response, start + length, signal, true);
  return all.subarray(start);
}

const tooBig = () => new FetchError("too-big", "This file is over 60 MB, more than Paperdesk can bring in. Download it from their site, then choose it here.");

export async function handleCatalogueFile(request: Request, env: CatalogueEnv): Promise<Response> {
  await requireUser(request, env);
  ownRequest(request);
  const target = targetOf(request, env);
  const refused = refuse(target, env);
  if (refused) return refused;
  const start = Number(new URL(request.url).searchParams.get("start") ?? 0);
  if (!Number.isSafeInteger(start) || start < 0 || start >= MAX_BOOK_BYTES) throw tooBig();
  if (busy >= AT_ONCE) return jsonAnswer({ code: "busy", error: "Other books are on their way. Try again in a moment." }, 429);
  busy++;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT * 2)]);
  try {
    // identity: the part asked for is a part of the file itself, not of a compressed copy of it.
    const { response, url } = await open(request, env, target, signal, { Accept: "*/*", "Accept-Encoding": "identity", Range: `bytes=${start}-${start + PART_BYTES - 1}` });
    if (response.status !== 200 && response.status !== 206) {
      discard(response);
      const status = response.status === 401 ? "It asks you to sign in." : `Their server answered with error ${response.status}.`;
      throw new FetchError("network", `The book couldn’t be fetched. ${status}`);
    }
    const range = /^bytes (\d+)-\d+\/(\d+|\*)/.exec(response.headers.get("content-range") ?? "");
    const length = Number(response.headers.get("content-length") ?? NaN);
    const total = range ? Number(range[2]) || 0 : response.status === 200 && Number.isFinite(length) ? length : 0;
    if (total > MAX_BOOK_BYTES) { discard(response); throw tooBig(); }
    if (response.status === 206 && Number(range?.[1]) !== start) { discard(response); throw new FetchError("network", "Their server sent the wrong part of the file."); }
    // A server that ignores Range sends it all: the part wanted is cut out of that.
    const bytes = response.status === 206 ? await readCapped(response, PART_BYTES, signal, true) : await slice(response, start, PART_BYTES, signal);
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": "application/octet-stream", "content-disposition": "attachment", "cache-control": "private, no-store",
        "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
        "cross-origin-resource-policy": "same-origin",
        "x-total": String(total), "x-type": /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : "", "x-final-url": encodeURI(url.href).slice(0, 2000),
      },
    });
  } catch (e) {
    throw explained(e, signal);
  } finally {
    busy--;
  }
}
