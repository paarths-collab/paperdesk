// A small zip writer: entries are packed one at a time (with the browser's own deflate, or stored) and held as Blobs,
// so a large library never stands in memory as one piece.
export interface ZipWriter {
  /** `store` leaves the bytes as they are (an EPUB's first entry, pictures, files that are packed already). */
  add(name: string, data: string | Blob | Uint8Array<ArrayBuffer>, store?: boolean): Promise<void>;
  finish(type?: string): Blob;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes: Uint8Array, before = 0): number {
  let c = ~before >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

const numbers = (...list: [value: number, bytes: 2 | 4][]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(list.reduce((n, [, b]) => n + b, 0)), view = new DataView(out.buffer);
  let at = 0;
  for (const [v, b] of list) { if (b === 2) view.setUint16(at, v, true); else view.setUint32(at, v, true); at += b; }
  return out;
};
const PIECE = 1024 * 1024;
/** Zip without its large form reaches this far. */
const MOST = 0xffff_0000, MOST_FILES = 0xfffe;
export const TOO_LARGE = "This is too large for one zip file. Take fewer things at a time.";

export function zipWriter(now = new Date()): ZipWriter {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: (Blob | Uint8Array<ArrayBuffer>)[] = [], list: Uint8Array<ArrayBuffer>[] = [];
  let at = 0, count = 0;
  return {
    async add(name, data, store = false) {
      const blob = typeof data === "string" || data instanceof Uint8Array ? new Blob([data]) : data;
      const pack = !store && blob.size && typeof CompressionStream === "function" ? new CompressionStream("deflate-raw") : null;
      const write = pack?.writable.getWriter(), packed = pack && new Response(pack.readable).arrayBuffer();
      let sum = 0;
      for (let i = 0; i < blob.size; i += PIECE) {
        const piece = new Uint8Array(await blob.slice(i, i + PIECE).arrayBuffer());
        sum = crc32(piece, sum);
        await write?.write(piece);
      }
      await write?.close();
      const small = packed && await packed;
      const [body, method] = small && small.byteLength < blob.size ? [new Blob([small]), 8] : [blob, 0];
      const label = new TextEncoder().encode(name);
      // Bit 11 says the name is UTF-8.
      const facts = numbers([20, 2], [0x800, 2], [method, 2], [time, 2], [date, 2], [sum, 4], [body.size, 4], [blob.size, 4], [label.length, 2], [0, 2]);
      if (at + body.size + label.length + 30 > MOST || ++count > MOST_FILES) throw new Error(TOO_LARGE);
      list.push(numbers([0x02014b50, 4], [20, 2]), facts, numbers([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), label);
      parts.push(numbers([0x04034b50, 4]), facts, label, body);
      at += 30 + label.length + body.size;
    },
    finish(type = "application/zip") {
      const size = list.reduce((n, x) => n + x.length, 0);
      return new Blob([...parts, ...list, numbers([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2])], { type });
    },
  };
}
