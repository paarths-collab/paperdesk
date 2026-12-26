// The indexes inside Kindle books (INDX records): the list of contents, and for newer books the tables that say how
// the pieces of each page fit together.
import { damaged, type Bytes } from "./zip";

export interface Row { name: string; tags: Map<number, number[]> }
export interface Index { entries: Row[]; /** A name from the index's own list of words. */ string(at: number): Bytes | undefined }

const MOST = 100_000;
const word = (b: Bytes, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** A number written seven bits a byte; the last byte has its top bit set. */
function number(b: Bytes, at: number): [value: number, next: number] {
  let value = 0;
  while (at < b.length) {
    const x = b[at++];
    value = value * 128 + (x & 0x7f);
    if (x & 0x80) break;
  }
  return [value, at];
}

export function readIndex(all: Bytes[], first: number): Index {
  const head = all[first];
  if (!head || head.length < 56 || word(head, 0) !== "INDX") throw damaged();
  const v = view(head), tagx = v.getUint32(4), count = v.getUint32(24), lists = v.getUint32(52);
  if (word(head, tagx) !== "TAGX" || count > 5000) throw damaged();
  const length = v.getUint32(tagx + 4), controls = v.getUint32(tagx + 8), table: number[][] = [];
  for (let at = tagx + 12; at + 4 <= Math.min(head.length, tagx + length); at += 4) table.push([...head.subarray(at, at + 4)]);
  const entries: Row[] = [];
  for (let r = 1; r <= count; r++) {
    const rec = all[first + r];
    if (!rec || word(rec, 0) !== "INDX") throw damaged();
    const x = view(rec), idxt = x.getUint32(20), n = x.getUint32(24);
    for (let i = 0; i < n && entries.length < MOST; i++) {
      let at = x.getUint16(idxt + 4 + i * 2);
      const name = new TextDecoder().decode(rec.subarray(at + 1, at + 1 + rec[at]));
      at += 1 + rec[at];
      let control = at, next = at + controls;
      const wanted: { tag: number; count?: number; bytes?: number; per: number }[] = [];
      for (const [tag, per, mask, end] of table) {
        if (end === 1) { control++; continue; }
        let value = rec[control] & mask;
        if (!value) continue;
        if (value === mask && mask & (mask - 1)) { const [bytes, after] = number(rec, next); next = after; wanted.push({ tag, bytes, per }); continue; }
        for (let m = mask; !(m & 1); m >>= 1) value >>= 1;
        wanted.push({ tag, count: value, per });
      }
      const tags = new Map<number, number[]>();
      for (const w of wanted) {
        const values: number[] = [], until = next + (w.bytes ?? 0);
        while (w.count !== undefined ? values.length < w.count * w.per : next < until && next < rec.length) {
          const [value, after] = number(rec, next);
          values.push(value);
          next = after;
          if (next >= rec.length) break;
        }
        tags.set(w.tag, values);
      }
      entries.push({ name, tags });
    }
  }
  return {
    entries,
    string(at) {
      const rec = at < 0 || at >> 16 >= lists ? undefined : all[first + count + 1 + (at >> 16)];
      if (!rec) return undefined;
      const [size, from] = number(rec, at & 0xffff);
      return rec.subarray(from, from + size);
    },
  };
}
