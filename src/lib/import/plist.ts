// Apple's binary property list, as far as a .webarchive needs it: dictionaries, arrays, strings, data and numbers.
import { damaged, type Bytes } from "./zip";

const MOST = 200_000, DEPTH = 12;

export function plist(b: Bytes): unknown {
  if (b.length < 40) throw damaged();
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tail = b.length - 32;
  const whole = (at: number, size: number) => { let n = 0; for (let i = 0; i < size; i++) n = n * 256 + b[at + i]; return n; };
  const offSize = b[tail + 6], refSize = b[tail + 7], count = v.getUint32(tail + 12), top = v.getUint32(tail + 20), table = v.getUint32(tail + 28);
  if (!offSize || !refSize || count > MOST || table + count * offSize > b.length) throw damaged();
  let made = 0;
  function read(ref: number, depth: number): unknown {
    if (ref >= count || depth > DEPTH || ++made > MOST) throw damaged();
    let at = whole(table + ref * offSize, offSize);
    const mark = b[at++], type = mark >> 4;
    let n = mark & 15;
    if (type === 0) return n === 9 ? true : n === 8 ? false : null;
    if (type === 1) return whole(at, 1 << n);
    if (type === 2) return n === 2 ? v.getFloat32(at) : v.getFloat64(at);
    if (n === 15) { const size = 1 << (b[at] & 15); n = whole(at + 1, size); at += 1 + size; }
    if (at + n > b.length) throw damaged();
    if (type === 4) return b.subarray(at, at + n);
    if (type === 5) return String.fromCharCode(...b.subarray(at, at + Math.min(n, 4000)));
    if (type === 6) return new TextDecoder("utf-16be").decode(b.subarray(at, at + n * 2));
    if (type === 10) return Array.from({ length: n }, (_, i) => read(whole(at + i * refSize, refSize), depth + 1));
    if (type === 13) return Object.fromEntries(Array.from({ length: n }, (_, i) => [String(read(whole(at + i * refSize, refSize), depth + 1)), read(whole(at + (n + i) * refSize, refSize), depth + 1)]));
    return null;
  }
  return read(top, 0);
}
