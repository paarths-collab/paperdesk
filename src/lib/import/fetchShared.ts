// Gets the file behind a share link through the Paperdesk server, part by part, and joins it.
import { apiFetch } from "../workspace";
import { ReaderError } from "../types";
import type { Shared } from "./shareLinks";

const PART = 4_000_000;
const NO_SERVER = "Fetching a shared file needs the Paperdesk server, and it isn’t reachable. Download the file, then upload it.";
const EXT: Record<string, string> = { "application/epub+zip": "epub", "application/pdf": "pdf", "text/markdown": "md", "text/x-markdown": "md" };

async function part(url: string, n: number): Promise<Response> {
  const answer = await apiFetch(`/api/import/file?url=${encodeURIComponent(url)}&part=${n}`).catch(() => null);
  if (answer?.ok && answer.headers.has("x-file-size")) return answer;
  const said = await answer?.json().catch(() => null) as { error?: string } | null | undefined;
  throw new ReaderError(said?.error ? "network" : "no-server", said?.error ?? NO_SERVER);
}

async function fileAt(url: string, onProgress: (text: string) => void): Promise<File> {
  const first = await part(url, 0), size = Number(first.headers.get("x-file-size"));
  const type = first.headers.get("x-file-type") ?? "";
  let name = decodeURIComponent(first.headers.get("x-file-name") ?? "") || "Shared file";
  if (!/\.[a-z\d]{1,8}$/i.test(name) && EXT[type]) name += `.${EXT[type]}`;
  const parts = [await first.arrayBuffer()];
  for (let n = 1; n * PART < size; n++) {
    onProgress(`Fetching the file: ${Math.round((n * PART) / 1048576)} of ${Math.round(size / 1048576)} MB…`);
    parts.push(await (await part(url, n)).arrayBuffer());
  }
  const file = new File(parts, name, { type });
  if (file.size !== size) throw new ReaderError("network", "The download was cut off. Try again.");
  return file;
}

/** The first address that gives a file wins; if none does, the first one's reason is told. */
export async function fetchShared(link: Extract<Shared, { urls: string[] }>, onProgress: (text: string) => void): Promise<File> {
  let first: unknown;
  for (const url of link.urls) {
    try { return await fileAt(url, onProgress); } catch (e) {
      first ??= e;
      if ((e as ReaderError).code === "no-server") break;
    }
  }
  throw first;
}
