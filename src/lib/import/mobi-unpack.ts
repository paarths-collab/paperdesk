// The two ways Kindle books are packed: PalmDOC (a short kind of LZ77) and HUFF/CDIC (a code book of phrases).
// Both as the MobileRead wiki describes them.
import type { Head } from "./mobi";
import { damaged, type Bytes } from "./zip";
import { ReaderError } from "../types";

export function palmDoc(b: Bytes): Bytes {
  const out: number[] = [];
  for (let i = 0; i < b.length;) {
    const c = b[i++];
    if (c >= 1 && c <= 8) for (let k = 0; k < c && i < b.length; k++) out.push(b[i++]);
    else if (c < 0x80) out.push(c);
    else if (c >= 0xc0) out.push(32, c ^ 0x80);
    else {
      const pair = ((c << 8) | b[i++]) & 0x3fff, back = pair >> 3, length = (pair & 7) + 3;
      if (!back || back > out.length) throw damaged();
      for (let k = 0; k < length; k++) out.push(out[out.length - back]);
    }
  }
  return new Uint8Array(out);
}

/** No record of text is larger than this once unpacked. */
const RECORD_MAX = 64 * 1024, DEPTH = 32;

function huffCdic(huff: Bytes, books: Bytes[]): (b: Bytes) => Bytes {
  const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const h = view(huff);
  if (huff.length < 24 || String.fromCharCode(...huff.subarray(0, 4)) !== "HUFF") throw damaged();
  const one = h.getUint32(8), two = h.getUint32(12);
  const first = Array.from({ length: 256 }, (_, i) => {
    const x = h.getUint32(one + i * 4), length = x & 31;
    if (!length) throw damaged();
    return { length, ends: !!(x & 0x80), max: (((x >>> 8) + 1) * 2 ** (32 - length) - 1) >>> 0 };
  });
  const min = [0], max = [0];
  for (let length = 1; length <= 32; length++) {
    min.push((h.getUint32(two + (length - 1) * 8) * 2 ** (32 - length)) >>> 0);
    max.push(((h.getUint32(two + (length - 1) * 8 + 4) + 1) * 2 ** (32 - length) - 1) >>> 0);
  }
  const phrases: { bytes: Bytes; plain: boolean }[] = [];
  for (const book of books) {
    const v = view(book);
    if (String.fromCharCode(...book.subarray(0, 4)) !== "CDIC") throw damaged();
    const total = v.getUint32(8), n = Math.min(2 ** v.getUint32(12), total - phrases.length);
    for (let i = 0; i < n; i++) {
      const at = 16 + v.getUint16(16 + i * 2), length = v.getUint16(at);
      phrases.push({ bytes: book.subarray(at + 2, at + 2 + (length & 0x7fff)), plain: !!(length & 0x8000) });
    }
  }
  function decode(data: Bytes, depth: number): Bytes {
    if (depth > DEPTH) throw damaged();
    const padded = new Uint8Array(data.length + 8);
    padded.set(data);
    const v = view(padded), out: Bytes[] = [];
    let left = data.length * 8, pos = 0, hi = v.getUint32(0), lo = v.getUint32(4), n = 32, size = 0;
    for (;;) {
      if (n <= 0) { pos += 4; hi = lo; lo = v.getUint32(pos + 4); n += 32; }
      const code = n === 32 ? hi : ((hi << (32 - n)) | (lo >>> n)) >>> 0;
      let { length, max: top } = first[code >>> 24];
      if (!first[code >>> 24].ends) {
        while (length < 32 && code < min[length]) length++;
        top = max[length];
      }
      n -= length;
      left -= length;
      if (left < 0) break;
      const r = Math.floor((top - code) / 2 ** (32 - length)), phrase = phrases[r];
      if (!phrase) throw damaged();
      // A phrase may itself be packed: unpacked once, then kept.
      if (!phrase.plain) {
        phrase.plain = true;
        const packed = phrase.bytes;
        phrase.bytes = new Uint8Array();
        phrase.bytes = decode(packed, depth + 1);
      }
      size += phrase.bytes.length;
      if (size > RECORD_MAX) throw damaged();
      out.push(phrase.bytes);
    }
    const whole = new Uint8Array(size);
    let at = 0;
    for (const p of out) { whole.set(p, at); at += p.length; }
    return whole;
  }
  return (b) => decode(b, 0);
}

/** Some records carry extra bytes at their end, which aren't text. */
export function trimRecord(b: Bytes, flags: number): Bytes {
  let end = b.length;
  for (let bit = 15; bit > 0; bit--) {
    if (!(flags & (1 << bit))) continue;
    // Their size is written backwards from the end, seven bits a byte.
    let size = 0, shift = 0, at = end;
    while (at > 0 && shift < 28) {
      const x = b[--at];
      size |= (x & 0x7f) << shift;
      shift += 7;
      if (x & 0x80) break;
    }
    end = Math.max(0, end - size);
  }
  if (flags & 1 && end) end = Math.max(0, end - (b[end - 1] & 3) - 1);
  return b.subarray(0, end);
}

export function unpacker(head: Head, all: Bytes[], first: number): (record: Bytes) => Bytes {
  const trimmed = (b: Bytes) => trimRecord(b, head.extra);
  if (head.compression === 1) return trimmed;
  if (head.compression === 2) return (b) => palmDoc(trimmed(b));
  if (head.compression !== 17480) throw new ReaderError("no-article", "This Kindle book is packed in a way Paperdesk can’t open.");
  const from = head.u32(112), count = head.u32(116);
  if (!count || count > 4096 || first + from + count > all.length) throw damaged();
  const unpack = huffCdic(all[first + from], all.slice(first + from + 1, first + from + count));
  return (b) => unpack(trimmed(b));
}
