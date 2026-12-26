// A small zip reader, because EPUB and Word files are zip archives. It reads the list at the end of the file, then
// takes out one entry at a time, so a big book is never in memory as a whole. What the headers say about sizes
// isn't trusted: bytes are counted as they come out, and a file that swells beyond reason is stopped.
import { ReaderError } from "../types";

const MB = 1024 * 1024;
/** The most one entry may unpack to, and all of them together. */
export const ENTRY_MAX = 80 * MB, ALL_MAX = 300 * MB;
/** Packed bytes go in in small pieces. One can swell a thousandfold at most, so the count is never far behind. */
const PIECE = 32 * 1024;

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Zip {
  /** The files inside, in the archive's own order (folders left out). */
  names: string[];
  /** The name as it is in the archive (letter case and %20 are forgiven), or "" when it isn't there. */
  find(name: string): string;
  /** A whole entry, or with `most` only its beginning: that many bytes, or a little more. */
  bytes(name: string, most?: number): Promise<Bytes>;
}

export const damaged = () => new ReaderError("no-article", "This file is damaged or incomplete, so it couldn’t be opened. Try downloading it again.");
const tooBig = () => new ReaderError("too-big", "This file unpacks to more than Paperdesk can hold, so it wasn’t opened.");
const locked = () => new ReaderError("no-article", "This file is locked with a password. Save a copy without one, and add that.");
/** Archives over 4 GB (zip64) and rare ways of packing. */
const unusual = () => new ReaderError("too-big", "This file is packed in a way Paperdesk can’t open. Save it again in the app it came from, and add that.");

const END = 0x06054b50, LISTED = 0x02014b50, LOCAL = 0x04034b50, FULL = 0xffffffff;
const read = async (file: Blob, from: number, to: number): Promise<Bytes> => new Uint8Array(await file.slice(Math.max(0, from), Math.max(0, to)).arrayBuffer());
const viewOf = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Where the list of entries is. That is written at the very end, before a comment of up to 64 KB. */
async function findList(file: Blob): Promise<{ from: number; size: number; shift: number }> {
  const tail = await read(file, file.size - 65_557, file.size), v = viewOf(tail), base = file.size - tail.length;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) !== END || i + 22 + v.getUint16(i + 20, true) > tail.length) continue;
    const size = v.getUint32(i + 12, true), from = v.getUint32(i + 16, true);
    if (v.getUint16(i + 10, true) === 0xffff || size === FULL || from === FULL) throw unusual();
    // Something may have been put in front of the archive: every address in it is then off by as much.
    const shift = base + i - size - from;
    if (shift < 0) break;
    return { from: from + shift, size, shift };
  }
  throw damaged();
}

function nameOf(b: Bytes): string {
  let name: string;
  try { name = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { name = new TextDecoder("windows-1252").decode(b); }
  return name.replace(/\\/g, "/").replace(/^(\.?\/)+/, "");
}

interface Entry { locked: boolean; method: number; sum: number; packed: number; at: number }

async function readList(file: Blob): Promise<Map<string, Entry>> {
  const where = await findList(file), list = await read(file, where.from, where.from + where.size), v = viewOf(list), out = new Map<string, Entry>();
  for (let i = 0; i + 46 <= list.length && v.getUint32(i, true) === LISTED;) {
    const end = i + 46 + v.getUint16(i + 28, true), name = nameOf(list.subarray(i + 46, end));
    if (name && !name.endsWith("/") && !out.has(name)) out.set(name, { locked: !!(v.getUint16(i + 8, true) & 1), method: v.getUint16(i + 10, true), sum: v.getUint32(i + 16, true), packed: v.getUint32(i + 20, true), at: v.getUint32(i + 42, true) + where.shift });
    i = end + v.getUint16(i + 30, true) + v.getUint16(i + 32, true);
  }
  if (!out.size) throw damaged();
  return out;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
/** The checksum zip files carry (CRC-32): bytes that were changed on the way don't match it. */
function checksum(b: Bytes): number {
  let c = -1;
  for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** Unpacks deflated bytes and counts what comes out: an error over `max`, enough at `most`. */
async function inflate(packed: Bytes, max: number, most: number): Promise<Bytes> {
  let stream: DecompressionStream;
  try { stream = new DecompressionStream("deflate-raw"); } catch { throw new ReaderError("no-article", "This browser is too old to open EPUB and Word files. Update it, then try again."); }
  const writer = stream.writable.getWriter(), reader = stream.readable.getReader(), parts: Uint8Array[] = [];
  const feed = async () => {
    for (let i = 0; i < packed.length; i += PIECE) await writer.write(packed.subarray(i, i + PIECE));
    await writer.close();
  };
  feed().catch(() => { /* what goes wrong here turns up on the reading side as well */ });
  let size = 0;
  while (size < most && size <= max) {
    const { done, value } = await reader.read().catch(() => { throw damaged(); });
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => { /* it was finished anyway */ });
  if (size > max) throw tooBig();
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export async function openZip(file: Blob): Promise<Zip> {
  // A name is compared in small letters and with its accents in one form: a Mac writes "é" as an e and a mark.
  const alike = (n: string) => n.normalize("NFC").toLowerCase();
  const list = await readList(file), loose = new Map([...list.keys()].map((n) => [alike(n), n]));
  const counted = new Map<string, number>();
  let total = 0;
  const find = (name: string): string => {
    if (list.has(name)) return name;
    let plain = name;
    try { plain = decodeURIComponent(name); } catch { /* a real % in the name */ }
    return list.has(plain) ? plain : loose.get(alike(plain)) ?? "";
  };
  return {
    names: [...list.keys()],
    find,
    async bytes(name, most = Infinity) {
      const key = find(name), e = list.get(key), before = counted.get(key) ?? 0;
      if (!e) throw damaged();
      if (e.locked) throw locked();
      if (e.packed === FULL || e.at >= FULL || (e.method !== 0 && e.method !== 8)) throw unusual();
      const head = await read(file, e.at, e.at + 30);
      if (head.length < 30 || viewOf(head).getUint32(0, true) !== LOCAL) throw damaged();
      const from = e.at + 30 + viewOf(head).getUint16(26, true) + viewOf(head).getUint16(28, true);
      // Every entry counts once, however often it is read again.
      const max = Math.min(ENTRY_MAX, ALL_MAX - total + before), size = Math.min(e.packed, most + PIECE);
      if (e.method === 0 && size > max) throw tooBig();
      const packed = await read(file, from, from + size);
      if (packed.length < size) throw damaged();
      const out = e.method === 0 ? packed : await inflate(packed, max, most);
      if (most === Infinity && e.sum && checksum(out) !== e.sum) throw damaged();
      if (out.length > before) { counted.set(key, out.length); total += out.length - before; }
      return out;
    },
  };
}
