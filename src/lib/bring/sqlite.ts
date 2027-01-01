// Reads the tables of an SQLite database file (the format is documented at sqlite.org/fileformat2.html), for the
// databases of e-readers. It only reads: no queries, no indexes, and the newest changes from the "-wal" file beside it.

export type Value = string | number | Uint8Array | null;
export type Row = Record<string, Value>;

export interface Database {
  tables: string[];
  /** The rows of a table, one by one, holding only the columns asked for (column names in lower case). */
  rows(table: string, columns: string[]): Generator<Row>;
}

const broken = () => new Error("This database is damaged or was only partly copied.");

export const isSqlite = (bytes: Uint8Array): boolean => new TextDecoder("latin1").decode(bytes.subarray(0, 15)) === "SQLite format 3";

const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

/** A whole number of 1 to 9 bytes, 7 bits each; returns it and where it ends. */
function varint(b: Uint8Array, at: number): [number, number] {
  let n = 0;
  for (let i = 0; i < 8; i++) {
    const c = b[at + i];
    n = n * 128 + (c & 127);
    if (c < 128) return [n, at + i + 1];
  }
  return [n * 256 + b[at + 8], at + 9];
}

/** Pages written to the "-wal" file and committed, checked with its running checksum as SQLite does. */
function walPages(wal: Uint8Array | undefined, pageSize: number): Map<number, Uint8Array> {
  const pages = new Map<number, Uint8Array>();
  if (!wal || wal.length < 32) return pages;
  const magic = u32(wal, 0), size = u32(wal, 8) === 1 ? 65536 : u32(wal, 8);
  if ((magic !== 0x377f0682 && magic !== 0x377f0683) || size !== pageSize) return pages;
  const view = new DataView(wal.buffer, wal.byteOffset, wal.byteLength), little = magic === 0x377f0682;
  let s0 = 0, s1 = 0;
  const add = (from: number, length: number) => {
    for (let i = from; i < from + length; i += 8) {
      s0 = (s0 + view.getUint32(i, little) + s1) >>> 0;
      s1 = (s1 + view.getUint32(i + 4, little) + s0) >>> 0;
    }
  };
  add(0, 24);
  if (s0 !== u32(wal, 24) || s1 !== u32(wal, 28)) return pages;
  let waiting: [number, Uint8Array][] = [];
  for (let at = 32; at + 24 + pageSize <= wal.length; at += 24 + pageSize) {
    if (u32(wal, at + 8) !== u32(wal, 16) || u32(wal, at + 12) !== u32(wal, 20)) break;
    add(at, 8);
    add(at + 24, pageSize);
    if (s0 !== u32(wal, at + 16) || s1 !== u32(wal, at + 20)) break;
    waiting.push([u32(wal, at), wal.subarray(at + 24, at + 24 + pageSize)]);
    if (u32(wal, at + 4)) {
      for (const [n, page] of waiting) pages.set(n, page);
      waiting = [];
    }
  }
  return pages;
}

/** The column names of a CREATE TABLE statement, and which one stands for the row's own number. */
function columnsOf(sql: string): { names: string[]; rowid: number } {
  const inner = sql.slice(sql.indexOf("(") + 1, sql.lastIndexOf(")")).replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const parts: string[] = [];
  let depth = 0, quote = "", from = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) { if (c === quote) quote = ""; }
    else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "[") quote = "]";
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && !depth) { parts.push(inner.slice(from, i)); from = i + 1; }
  }
  parts.push(inner.slice(from));
  const columns = parts.map((p) => p.trim()).filter((p) => p && !/^(PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY|CONSTRAINT)\b/i.test(p));
  const names = columns.map((p) => (/^(?:"([^"]*)"|`([^`]*)`|\[([^\]]*)\]|(\S+))/.exec(p)!.slice(1).find((x) => x !== undefined) ?? "").toLowerCase());
  return { names, rowid: columns.findIndex((p) => /\bINTEGER\s+PRIMARY\s+KEY\b/i.test(p)) };
}

export function openSqlite(db: Uint8Array, wal?: Uint8Array): Database {
  if (db.length < 100 || !isSqlite(db)) throw new Error("This isn’t an SQLite database.");
  const pageSize = u16(db, 16) === 1 ? 65536 : u16(db, 16);
  if (pageSize < 512) throw broken();
  const newer = walPages(wal, pageSize);
  const page = (n: number): Uint8Array => {
    const p = newer.get(n) ?? db.subarray((n - 1) * pageSize, n * pageSize);
    if (n < 1 || p.length < pageSize) throw broken();
    return p;
  };
  const first = page(1), usable = pageSize - first[20];
  const decoder = new TextDecoder(["utf-8", "utf-16le", "utf-16be"][u32(first, 56) - 1] ?? "utf-8");

  /** The bytes of one row, gathered from its overflow pages when it is long. */
  function payload(p: Uint8Array, at: number, size: number): Uint8Array {
    const most = usable - 35;
    if (size <= most) return p.subarray(at, at + size);
    const least = Math.floor(((usable - 12) * 32) / 255) - 23, k = least + ((size - least) % (usable - 4));
    const here = k <= most ? k : least;
    if (size > 8_000_000) throw broken();
    const all = new Uint8Array(size);
    all.set(p.subarray(at, at + here));
    let done = here, next = u32(p, at + here);
    while (done < size) {
      const over = page(next), take = Math.min(size - done, usable - 4);
      all.set(over.subarray(4, 4 + take), done);
      done += take;
      next = u32(over, 0);
    }
    return all;
  }

  function record(bytes: Uint8Array, wanted: (i: number) => boolean): Value[] {
    let [headerEnd, at] = varint(bytes, 0), body = headerEnd;
    const values: Value[] = [];
    for (let i = 0; at < headerEnd; i++) {
      let type: number;
      [type, at] = varint(bytes, at);
      const length = type >= 12 ? Math.floor((type - 12) / 2) : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][type];
      if (wanted(i)) {
        const b = bytes.subarray(body, body + length);
        let v: Value = null;
        if (type >= 13 && type % 2) v = decoder.decode(b);
        else if (type >= 12) v = b;
        else if (type === 8 || type === 9) v = type - 8;
        else if (type === 7) v = new DataView(b.buffer, b.byteOffset, 8).getFloat64(0);
        else if (type) v = b.reduce((n, x, j) => n * 256 + (j === 0 && x > 127 ? x - 256 : x), 0);
        values[i] = v;
      }
      body += length;
    }
    return values;
  }

  /** Walks a table's tree of pages and gives each row's number and bytes. */
  function* walk(root: number): Generator<[number, Uint8Array]> {
    const stack = [root], seen = new Set<number>();
    while (stack.length) {
      const n = stack.pop()!;
      if (seen.has(n)) throw broken();
      seen.add(n);
      const p = page(n), head = n === 1 ? 100 : 0, type = p[head], cells = u16(p, head + 3);
      if (type === 5) {
        const children: number[] = [];
        for (let i = 0; i < cells; i++) children.push(u32(p, u16(p, head + 12 + i * 2)));
        children.push(u32(p, head + 8));
        stack.push(...children.reverse());
      } else if (type === 13) {
        for (let i = 0; i < cells; i++) {
          const [size, afterSize] = varint(p, u16(p, head + 8 + i * 2));
          const [rowid, at] = varint(p, afterSize);
          yield [rowid, payload(p, at, size)];
        }
      } else throw broken();
    }
  }

  // Page 1 holds the list of everything in the database: type, name, table name, root page, statement.
  const schema = new Map<string, { root: number; names: string[]; rowid: number }>();
  for (const [, bytes] of walk(1)) {
    const [type, name, , root, sql] = record(bytes, () => true);
    if (type === "table" && typeof name === "string" && typeof sql === "string" && !/WITHOUT\s+ROWID\s*;?\s*$/i.test(sql))
      schema.set(name.toLowerCase(), { root: Number(root), ...columnsOf(sql) });
  }

  return {
    tables: [...schema.keys()],
    *rows(table, columns) {
      const t = schema.get(table.toLowerCase());
      if (!t || !t.root) return;
      const at = columns.map((c) => t.names.indexOf(c.toLowerCase()));
      const wanted = new Set(at);
      for (const [rowid, bytes] of walk(t.root)) {
        const values = record(bytes, (i) => wanted.has(i));
        const row: Row = {};
        columns.forEach((c, j) => { row[c.toLowerCase()] = at[j] < 0 ? null : at[j] === t.rowid ? rowid : values[at[j]] ?? null; });
        yield row;
      }
    },
  };
}
