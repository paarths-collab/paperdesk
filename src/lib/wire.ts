// Compress large books before syncing; verify checksums before writing to local storage.
import { MAX_PAYLOAD } from "./syncProtocol";
export interface PackedRow { payload: string; checksum: string; }
export const MAX_ROW_BYTES = 24 * 1024 * 1024;
/** A row over the size limit: it stays on this device. */
export class TooLarge extends Error {}
const digest = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource))].map((n) => n.toString(16).padStart(2, "0")).join("");

export async function packRow(row: unknown): Promise<PackedRow> {
  const bytes = new TextEncoder().encode(JSON.stringify(row));
  if (bytes.byteLength > MAX_ROW_BYTES) throw new TooLarge("This item is too large to sync (over 24 MB). It is saved on this device; export a backup.");
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < compressed.length; i += 32768) binary += String.fromCharCode(...compressed.subarray(i, i + 32768));
  return { payload: btoa(binary), checksum: await digest(bytes) };
}

export async function unpackRow(packed: PackedRow): Promise<Record<string, any>> {
  if (typeof packed.payload !== "string" || packed.payload.length > MAX_PAYLOAD || !/^[a-f0-9]{64}$/.test(packed.checksum)) throw new Error("The synced item failed its integrity check.");
  const bytes = Uint8Array.from(atob(packed.payload), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > MAX_ROW_BYTES) throw new Error("The synced item is too large."); chunks.push(part.value); } }
  catch (error) { void reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  const all = new Uint8Array(size); let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  if (await digest(all) !== packed.checksum) throw new Error("The synced item failed its integrity check. The local copy has been kept.");
  const row = JSON.parse(new TextDecoder().decode(all));
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("The synced item is invalid.");
  return row;
}
