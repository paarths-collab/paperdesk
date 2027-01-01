import { requireUser, type AuthEnv } from "./auth";
import { FetchError } from "./errors";
import { discard, followRedirects, networkError, readCapped, TIMEOUT_MS, USER_AGENT } from "./fetchPage";

/*
 * GET /api/picture?url=… — one picture of a saved article, which the app keeps for reading offline (src/lib/pictures.ts).
 *
 * It must be no use as an open proxy, so:
 *   - only the app itself can ask: signed in like everywhere, and with a header that a link, a form or a picture on
 *     another site can't send;
 *   - only public addresses are fetched, checked again at every redirect and when connecting (publicFetch);
 *   - only real pictures come back: the site has to call it one, its first bytes have to be one, and it is never an SVG,
 *     which can hold scripts. It is sent as a download that no page can show or run;
 *   - only so large, so many at once and so many a minute.
 * The site is sent no cookies and no referrer, and the app gets none of the site's headers.
 */

/** Below the 4.5 MB at which Vercel's proxy cuts an answer off. */
export const MAX_PICTURE_BYTES = 4 * 1024 * 1024;
export const PICTURES_A_MINUTE = 120;
/** Each one is held in memory while its first bytes are looked at. */
export const PICTURES_AT_ONCE = 8;

// Sites that can choose send the smallest kind that is named here. AVIF isn't: the copy has to open in older browsers too.
const HEADERS = { "User-Agent": USER_AGENT, Accept: "image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5" };
const REFUSED = new Set([401, 402, 403, 405, 429, 451]);

const letters = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** The kind of picture its first bytes say it is, or null. Only kinds that every browser shows and that can't hold a script. */
export function pictureKind(bytes: Uint8Array): "jpeg" | "png" | "gif" | "webp" | "avif" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (letters(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (/^GIF8[79]a$/.test(letters(bytes, 0, 6))) return "gif";
  if (letters(bytes, 0, 4) === "RIFF" && letters(bytes, 8, 12) === "WEBP") return "webp";
  if (letters(bytes, 4, 8) !== "ftyp") return null;
  // An AVIF file starts with a list of what it can be read as; videos and other formats start with such a list too.
  const end = Math.min(((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0, 64);
  for (let i = 8; i + 4 <= end; i += 4) if (i !== 12 && /^avi[fs]$/.test(letters(bytes, i, i + 4))) return "avif";
  return null;
}

const notPicture = () => new FetchError("not-picture", "That address isn't a picture that can be kept.");

async function fetchPicture(address: string, gone: AbortSignal): Promise<{ kind: string; bytes: Uint8Array<ArrayBuffer> }> {
  const signal = AbortSignal.any([gone, AbortSignal.timeout(TIMEOUT_MS)]);
  try {
    const { response } = await followRedirects(address, signal, undefined, HEADERS);
    if (!response.ok) {
      discard(response);
      // For good or for now: the app doesn't ask again for a picture that is gone.
      if (response.status === 404 || response.status === 410) throw new FetchError("network", `The site says that picture doesn't exist (error ${response.status}).`, 410);
      if (REFUSED.has(response.status)) throw new FetchError("blocked", `That site didn't hand out the picture (error ${response.status}).`);
      throw new FetchError("network", `The site had a problem (error ${response.status}). Try again later.`);
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (!type.startsWith("image/") || type.includes("svg")) {
      discard(response);
      throw notPicture();
    }
    const bytes = await readCapped(response, MAX_PICTURE_BYTES, signal);
    const kind = pictureKind(bytes);
    if (!kind) throw notPicture();
    return { kind, bytes: bytes as Uint8Array<ArrayBuffer> };
  } catch (e) {
    const error = networkError(e, signal);
    throw error.code === "too-big" ? new FetchError("too-big", "That picture is too large to keep (over 4 MB).") : error;
  }
}

let started: number[] = [];
let busy = 0;

/** Seconds to wait when there have been too many, else 0. */
function wait(now: number): number {
  started = started.filter((t) => now - t < 60_000);
  if (started.length >= PICTURES_A_MINUTE) return Math.max(1, Math.ceil((started[0] + 60_000 - now) / 1000));
  return busy >= PICTURES_AT_ONCE ? 2 : 0;
}

export async function handlePicture(request: Request, env: AuthEnv): Promise<Response> {
  await requireUser(request, env);
  // Not 401: that would sign the person out of the app.
  if (request.headers.get("x-paperdesk") !== "1") throw new FetchError("unauthorized", "Only Paperdesk itself can fetch pictures here.", 403);
  const address = new URL(request.url).searchParams.get("url")?.trim() ?? "";
  if (!address) throw new FetchError("bad-url", "Say which picture: its address is missing.");
  const now = Date.now(), seconds = wait(now);
  if (seconds) {
    return new Response(JSON.stringify({ code: "too-many", error: "That's a lot of pictures at once. The rest can follow in a moment." }), {
      status: 429, headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": String(seconds) },
    });
  }
  started.push(now);
  busy++;
  try {
    const { kind, bytes } = await fetchPicture(address, request.signal);
    return new Response(bytes, {
      headers: {
        "content-type": `image/${kind}`,
        "content-length": String(bytes.byteLength),
        "content-disposition": `attachment; filename="picture.${kind === "jpeg" ? "jpg" : kind}"`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
        "cross-origin-resource-policy": "same-origin",
        "cache-control": "private, no-store", // the app keeps it itself
      },
    });
  } finally {
    busy--;
  }
}

/** For tests: forget how many were asked for. */
export function resetPictureLimit(): void {
  started = [];
}
