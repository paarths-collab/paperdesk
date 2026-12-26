/*
 * GET /api/import/file?url=…&part=0 — the file behind a Dropbox share link or a public Google document
 * (src/lib/import/shareLinks.ts). The hosting cuts answers off at 4.5 MB, so it is handed on in parts.
 *
 * It must be no use as an open proxy: signed in like everywhere, only the hosts of those two services (checked again
 * at every redirect), only public addresses (publicFetch), never a web page, and only so large.
 */
import { allowedHost, sharedLink, type Service } from "../src/lib/import/shareLinks";
import { requireUser, type AuthEnv } from "./auth";
import { FetchError } from "./errors";
import { discard, followRedirects, networkError, readCapped, USER_AGENT } from "./fetchPage";

export const FILE_MAX = 40 * 1024 * 1024, PART = 4_000_000;
const KEPT_FOR = 5 * 60_000, KEPT_MOST = 3, TAKES = 45_000;

export const NOT_OPEN = "That link isn’t open to everyone. Set it to “anyone with the link”, or download the file and upload it here.";

interface Kept { bytes: Uint8Array; name: string; type: string; at: number }
/** Google makes a new file at every export, so the parts of one file must come out of one copy. */
const kept = new Map<string, Kept>();
export const forgetKept = () => kept.clear();

function nameOf(header: string | null): string {
  const long = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(header ?? "")?.[1];
  if (long) { try { return decodeURIComponent(long); } catch { /* the short one will do */ } }
  return /filename="?([^";]+)"?/.exec(header ?? "")?.[1] ?? "";
}

/** The link as it was rewritten by the app, and nothing else. */
function serviceOf(address: string): Service {
  const found = sharedLink(address);
  if (found && "urls" in found && found.urls.includes(address)) return found.service;
  throw new FetchError("bad-url", "That isn’t a share link Paperdesk can fetch.");
}

async function download(address: string, service: Service, gone: AbortSignal): Promise<Kept> {
  const signal = AbortSignal.any([gone, AbortSignal.timeout(TAKES)]);
  try {
    const { response } = await followRedirects(address, signal, async (url) => {
      if (!allowedHost(service, url)) throw new FetchError("blocked", NOT_OPEN);
    }, { "User-Agent": USER_AGENT, Accept: "*/*" });
    if (!response.ok) {
      discard(response);
      throw new FetchError("blocked", response.status === 429 ? "Too many people have asked for this file. Try again later." : NOT_OPEN);
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    // A web page where a file was asked for is a sign-in page or an apology: it is never saved as the document.
    if (type === "text/html") { discard(response); throw new FetchError("blocked", NOT_OPEN); }
    const bytes = await readCapped(response, FILE_MAX, signal).catch((e) => { throw (e as FetchError).code === "too-big" ? new FetchError("too-big", "That file is over 40 MB. Download it, then upload it here.") : e; });
    if (/^\s*<(!doctype html|html)\b/i.test(new TextDecoder().decode(bytes.subarray(0, 200)))) throw new FetchError("blocked", NOT_OPEN);
    return { bytes, name: nameOf(response.headers.get("content-disposition")), type, at: Date.now() };
  } catch (e) {
    throw networkError(e, signal);
  }
}

export async function handleSharedFile(request: Request, env: AuthEnv): Promise<Response> {
  await requireUser(request, env);
  const asked = new URL(request.url).searchParams, address = asked.get("url") ?? "", part = Number(asked.get("part") ?? 0);
  const service = serviceOf(address);
  for (const [key, file] of kept) if (Date.now() - file.at > KEPT_FOR) kept.delete(key);
  let file = part > 0 ? kept.get(address) : undefined;
  if (!file) {
    // A later part whose copy is gone would be a part of another file: the app starts again.
    if (part > 0) throw new FetchError("network", "The download was interrupted. Try again.");
    file = await download(address, service, request.signal);
    kept.delete(address);
    while (kept.size >= KEPT_MOST) kept.delete(kept.keys().next().value!);
    if (file.bytes.length > PART) kept.set(address, file);
  }
  if (!Number.isInteger(part) || part < 0 || part * PART >= Math.max(1, file.bytes.length)) throw new FetchError("bad-url", "There is no such part.");
  return new Response(new Uint8Array(file.bytes.subarray(part * PART, (part + 1) * PART)), {
    headers: {
      "content-type": "application/octet-stream", "content-disposition": "attachment", "cache-control": "no-store", "x-content-type-options": "nosniff",
      "x-file-size": String(file.bytes.length), "x-file-name": encodeURIComponent(file.name), "x-file-type": file.type.replace(/[^\w.+/-]/g, ""),
    },
  });
}
