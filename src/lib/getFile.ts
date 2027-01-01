// Getting a file from another site through the server (worker/relay.ts), part by part: a book from a catalogue, a file
// behind a share link. Large files take a while, so there is progress, "Stop", and a lost connection only costs the
// part that was under way.
import { ReaderError, type ReaderErrorCode } from "./types";
import { apiFetch } from "./workspace";

export interface GotFile {
  file: File;
  /** Where it really came from, after every forwarding. */
  url: string;
}
export interface GetFile {
  /** The same for every part: a method, a body with a password… */
  init?: RequestInit;
  signal?: AbortSignal;
  /** Bytes so far, and in all when the site says so. */
  onProgress?: (done: number, size: number | null) => void;
}

const CODES: ReaderErrorCode[] = ["blocked", "robots", "not-public", "not-html", "too-big", "timeout", "network", "bad-url"];
const NO_SERVER = "This needs the Paperdesk server, and it isn’t reachable just now. Download the file in your browser, then choose it here.";
/** How long to wait before asking for the same part again. */
const WAITS = [1000, 3000, 8000];

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, no) => {
  signal?.throwIfAborted();
  const stop = () => { clearTimeout(timer); no(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); done(); }, ms);
  signal?.addEventListener("abort", stop, { once: true });
});

interface Part { bytes: ArrayBuffer; head: Headers }
class Changed extends Error {}

/** One part. `later`: it isn't the first, so the file was fine a moment ago and trouble is worth another try. */
async function getPart(path: string, later: boolean, { init, signal }: GetFile): Promise<Part> {
  for (let tries = 0; ; tries++) {
    signal?.throwIfAborted();
    // Before anything has come, someone is waiting to hear whether it works at all: one more try, then say so.
    let error: ReaderError, wait = WAITS[tries], most = later ? WAITS.length : 1;
    try {
      const r = await apiFetch(path, { ...init, signal });
      if (r.ok && r.headers.has("x-file-from")) return { bytes: await r.arrayBuffer(), head: r.headers };
      if (r.status === 409) throw new Changed();
      const said = (await r.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
      if (r.status === 401) throw new ReaderError("unauthorized", "Sign in to Paperdesk again to get this file.");
      // A page instead of an answer of ours: there is no server behind this address, or an old one.
      if (typeof said?.error !== "string") throw new ReaderError("no-server", NO_SERVER);
      error = new ReaderError(CODES.includes(said.code as ReaderErrorCode) ? (said.code as ReaderErrorCode) : "network", said.error);
      const asks = Number(r.headers.get("retry-after"));
      if (r.status === 429) { most = WAITS.length; wait = asks > 0 ? Math.min(asks * 1000, 15_000) : wait; }
      else if (!later || !["network", "timeout"].includes(error.code)) throw error;
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof ReaderError || e instanceof Changed) throw e;
      error = new ReaderError("no-server", later ? "The connection was lost in the middle of the file. Try again." : NO_SERVER);
    }
    if (tries >= most) throw error;
    await pause(wait, signal);
  }
}

/**
 * Fetches the file that `path` (a route of ours which answers with `relay`) hands out. Throws a ReaderError whose
 * words can be shown, or the reason of the signal when the person pressed "Stop".
 */
export async function getFile(path: string, options: GetFile = {}): Promise<GotFile> {
  for (let again = false; ; again = true) {
    const parts: ArrayBuffer[] = [];
    let done = 0, tag = "", first: Headers | null = null;
    try {
      for (;;) {
        const ask = new URLSearchParams({ from: String(done), ...(tag ? { tag } : {}) });
        const { bytes, head } = await getPart(path + (path.includes("?") ? "&" : "?") + ask, done > 0, options);
        first ??= head;
        tag ||= head.get("x-file-tag") ?? "";
        parts.push(bytes);
        done += bytes.byteLength;
        const size = Number(first.get("x-file-size")) || null, next = head.get("x-file-next");
        options.onProgress?.(done, size);
        if (!next) {
          if (size !== null && size !== done) throw new Changed();
          break;
        }
        if (Number(next) !== done) throw new Changed();
      }
    } catch (e) {
      if (!(e instanceof Changed)) throw e;
      if (again) throw new ReaderError("network", "That file changes while it is being fetched. Download it in your browser, then choose it here.");
      continue; // Once more from the start.
    }
    let name = "file";
    try { name = decodeURIComponent(first.get("x-file-name") ?? "") || name; } catch { /* not a name */ }
    return { file: new File(parts, name, { type: first.get("x-file-type") ?? "" }), url: first.get("x-file-url") ?? "" };
  }
}
