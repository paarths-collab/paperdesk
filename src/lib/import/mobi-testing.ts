// Small Kindle files made for tests: PalmDB records, a MOBI header with EXTH, both ways of packing, and KF8 tables.
const enc = new TextEncoder();
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...enc.encode(s)];
const join = (list: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> => { const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of list) { out.set(p, at); at += p.length; } return out; };

/** PalmDOC: literals, runs of them, a space before a letter, and copies from a little way back. */
export function palmPack(b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  for (let i = 0; i < b.length;) {
    let back = 0, length = 0;
    for (let d = 1; d <= Math.min(i, 2047) && length < 10; d++) {
      let n = 0;
      while (n < 10 && i + n < b.length && b[i + n - d] === b[i + n]) n++;
      if (n > length) { length = n; back = d; }
    }
    if (length >= 3) { out.push(...u16(0x8000 | (back << 3) | (length - 3))); i += length; }
    else if (b[i] === 32 && b[i + 1] >= 0x40 && b[i + 1] < 0x80) { out.push(b[i + 1] ^ 0x80); i += 2; }
    else if (b[i] === 0 || (b[i] >= 9 && b[i] < 0x80)) out.push(b[i++]);
    else { const n = Math.min(8, b.length - i); out.push(n, ...b.subarray(i, i + n)); i += n; }
  }
  return new Uint8Array(out);
}

/** A code book in which every code is one byte: code c stands for the phrase 255 − c, which is c itself. Phrase for
 *  "~" is itself packed, so that unpacking has to go a level deeper. */
export function huffRecords(): [huff: Uint8Array<ArrayBuffer>, cdic: Uint8Array<ArrayBuffer>] {
  const first = Array.from({ length: 256 }, () => u32((255 << 8) | 0x80 | 8)).flat();
  const huff = join([ascii("HUFF"), u32(24), u32(24), u32(24 + 1024), u32(0), u32(0), first, new Array(256).fill(0)]);
  const phrases = Array.from({ length: 256 }, (_, i) => { const byte = 255 - i; return byte === 0x7e ? { packed: true, data: ascii("and") } : { packed: false, data: [byte] }; });
  let at = 512;
  const offsets: number[] = [], body: number[] = [];
  for (const p of phrases) { offsets.push(...u16(at)); body.push(...u16((p.packed ? 0 : 0x8000) | p.data.length), ...p.data); at += 2 + p.data.length; }
  return [huff, join([ascii("CDIC"), u32(16), u32(256), u32(8), offsets, body])];
}

export function palmDb(name: string, type: string, records: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const head = new Uint8Array(78);
  head.set(enc.encode(name).subarray(0, 31));
  head.set(enc.encode(type), 60);
  head.set(u16(records.length), 76);
  let at = 78 + records.length * 8 + 2;
  const list: number[] = [];
  records.forEach((r, i) => { list.push(...u32(at), 0, 0, ...u16(i)); at += r.length; });
  return join([head, list, [0, 0], ...records]);
}

/** A variable-length number: seven bits a byte, the last one marked. */
const vwi = (n: number) => { const out = [n & 0x7f | 0x80]; for (n = Math.floor(n / 128); n; n = Math.floor(n / 128)) out.unshift(n & 0x7f); return out; };

/** An index of rows whose every row has the same tags, each with `per` values. */
export function indexRecords(tags: [tag: number, per: number][], rows: { name: string; values: number[] }[], words: string[] = []): Uint8Array<ArrayBuffer>[] {
  const table = [...tags.flatMap(([tag, per], i) => [tag, per, 1 << i, 0]), 0, 0, 0, 1];
  const tagx = [...ascii("TAGX"), ...u32(12 + table.length), ...u32(1), ...table];
  const head = [...ascii("INDX"), ...u32(56), ...new Array(16).fill(0), ...u32(1), ...new Array(24).fill(0), ...u32(words.length ? 1 : 0)];
  const offsets: number[] = [], body: number[] = [];
  for (const r of rows) {
    offsets.push(56 + body.length);
    const name = ascii(r.name);
    body.push(name.length, ...name, (1 << tags.length) - 1, ...r.values.flatMap(vwi));
  }
  const data = [...ascii("INDX"), ...u32(56), ...new Array(12).fill(0), ...u32(56 + body.length), ...u32(rows.length), ...new Array(28).fill(0), ...body, ...ascii("IDXT"), ...offsets.flatMap(u16)];
  const list = words.flatMap((w) => [...vwi(enc.encode(w).length), ...ascii(w)]);
  return [join([head, tagx]), new Uint8Array(data), ...(words.length ? [new Uint8Array(list)] : [])];
}
/** Where each word starts in the list of words made by indexRecords. */
export const wordAt = (words: string[], i: number) => words.slice(0, i).reduce((n, w) => n + enc.encode(w).length + (enc.encode(w).length < 128 ? 1 : 2), 0);

export interface MobiOptions {
  html: string;
  compression?: 1 | 2 | 17480;
  encryption?: number;
  version?: number;
  latin?: boolean;
  exth?: [type: number, data: string | number][];
  pictures?: Uint8Array<ArrayBuffer>[];
  title?: string;
  /** Extra records after the text, and header fields that point at them (by their offset in record 0). */
  extra?: { field: number; records: Uint8Array<ArrayBuffer>[] }[];
}

export function mobiBytes(o: MobiOptions): Uint8Array<ArrayBuffer> {
  const compression = o.compression ?? 2, text = o.latin ? Uint8Array.from(o.html, (c) => c.charCodeAt(0) & 255) : enc.encode(o.html);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < text.length; i += 4096) chunks.push(text.subarray(i, i + 4096));
  // Every text record ends in two extra bytes of a kind that isn't text (flags 2): their size is the last byte.
  const records: Uint8Array<ArrayBuffer>[] = chunks.map((c) => join([compression === 2 ? palmPack(c) : c, [0, 0x82]]));
  const exth = (o.exth ?? []).map(([type, data]) => { const d = typeof data === "number" ? u32(data) : ascii(data); return [...u32(type), ...u32(8 + d.length), ...d]; });
  const exthBlock = [...ascii("EXTH"), ...u32(12 + exth.flat().length), ...u32(exth.length), ...exth.flat()];
  const title = ascii(o.title ?? "A test book"), length = 0xf8 + 16;
  const r0 = new Uint8Array(16 + length + exthBlock.length + title.length);
  const set = (at: number, bytes: number[]) => r0.set(bytes, at);
  for (let at = 16; at < 16 + length; at += 4) set(at, u32(0xffffffff));
  set(0, [...u16(compression), 0, 0, ...u32(text.length), ...u16(records.length), ...u16(4096), ...u16(o.encryption ?? 0), 0, 0]);
  set(16, [...ascii("MOBI"), ...u32(length), ...u32(2), ...u32(o.latin ? 1252 : 65001), ...u32(1), ...u32(o.version ?? 6)]);
  set(84, [...u32(16 + length + exthBlock.length), ...u32(title.length)]);
  set(128, u32(0x40));
  set(0xf0, [0, 0, ...u16(2)]);
  set(16 + length, exthBlock);
  set(16 + length + exthBlock.length, title);
  const all = [r0, ...records];
  if (compression === 17480) { set(112, [...u32(all.length), ...u32(2)]); all.push(...huffRecords()); }
  set(108, u32(all.length));
  all.push(...(o.pictures ?? []));
  for (const e of o.extra ?? []) { set(e.field, u32(all.length)); all.push(...e.records); }
  return palmDb("A_test_book", "BOOKMOBI", all);
}
export const mobiFile = (o: MobiOptions, name = "book.mobi") => new File([mobiBytes(o)], name);
