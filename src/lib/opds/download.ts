// Bringing a file in through the server, in parts the host can carry, joined here. Only ever on a press.
import { ask, AskError } from "../feeds/server";

export const MAX_FILE = 60 * 1024 * 1024;
const TOO_BIG = "This file is over 60 MB, more than Paperdesk can bring in. Download it from their site, then choose it here.";

export interface Progress { done: number; total: number }
export interface Downloaded { bytes: Uint8Array<ArrayBuffer>; type: string }

export async function downloadFile(url: string, { signal, onProgress, auth }: { signal?: AbortSignal; onProgress?: (p: Progress) => void; auth?: string } = {}): Promise<Downloaded> {
  const parts: ArrayBuffer[] = [];
  let done = 0, total = 0, type = "";
  for (;;) {
    signal?.throwIfAborted();
    const res = await ask(`/api/catalogue/file?${new URLSearchParams({ url, start: String(done) })}`, { signal, headers: auth ? { "x-catalogue-auth": auth } : {} });
    total ||= Number(res.headers.get("x-total")) || 0;
    type ||= res.headers.get("x-type") ?? "";
    if (total > MAX_FILE) throw new AskError("too-big", TOO_BIG);
    const part = await res.arrayBuffer();
    signal?.throwIfAborted();
    parts.push(part);
    done += part.byteLength;
    onProgress?.({ done, total });
    if (done > MAX_FILE) throw new AskError("too-big", TOO_BIG);
    // Without a length, a part that is empty or not full is the last one.
    if (total ? done >= total : part.byteLength < 4_000_000) break;
    if (!part.byteLength) throw new AskError("network", "The file arrived incomplete. Try again.");
  }
  const bytes = new Uint8Array(done);
  let at = 0;
  for (const p of parts) { bytes.set(new Uint8Array(p), at); at += p.byteLength; }
  return { bytes, type };
}

/** What the first bytes say it is. A web page in place of a book (a sign-in, a bot check) is told apart. */
export function fileKind(bytes: Uint8Array): "zip" | "pdf" | "page" | "other" {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return "zip";
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return "pdf";
  return /^(\uFEFF|\xEF\xBB\xBF)?\s*</.test(head) ? "page" : "other";
}

export const WRONG = {
  page: "They sent a web page instead of the book (a sign-in or a check for robots). Open it on their site.",
  other: "What they sent isn’t a book Paperdesk can read.",
};
