// A small QR code (ISO/IEC 18004) of our own, so that an address can cross from a computer to a phone without being
// sent anywhere: byte mode, versions 1 to 10, error correction M. Returns the dark squares, without the white border.

/** For versions 1 to 10 at level M: check bytes in each block, and how many blocks. */
const CHECKS = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
/** All the bytes a version holds, data and checks together. */
const ALL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const room = (v: number) => ALL[v - 1] - CHECKS[v - 1] * BLOCKS[v - 1];

/** Multiplication in the field with 256 elements that the check bytes are worked out in. */
const times = (a: number, b: number) => { let p = 0; for (let i = 7; i >= 0; i--) p = ((p << 1) ^ ((p >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a); return p; };
export function checkBytes(data: readonly number[], count: number): number[] {
  const gen = new Array<number>(count).fill(0);
  gen[count - 1] = 1;
  for (let i = 0, root = 1; i < count; i++, root = times(root, 2)) for (let j = 0; j < count; j++) gen[j] = times(gen[j], root) ^ (gen[j + 1] ?? 0);
  const rest = new Array<number>(count).fill(0);
  for (const byte of data) { const lead = byte ^ rest.shift()!; rest.push(0); gen.forEach((g, i) => { rest[i] ^= times(g, lead); }); }
  return rest;
}

/** The bytes in the order they are laid down: blocks of data taken in turns, then blocks of checks. */
function codewords(bytes: Uint8Array, v: number): number[] {
  const bits: number[] = [], put = (value: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, room(v) * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = Array.from({ length: bits.length / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2));
  for (let pad = 0xec; data.length < room(v); pad ^= 0xfd) data.push(pad);
  const n = BLOCKS[v - 1], short = Math.floor(data.length / n), longOnes = data.length % n;
  const blocks = Array.from({ length: n }, (_, i) => { const from = i * short + Math.max(0, i - (n - longOnes)); return data.slice(from, from + short + (i >= n - longOnes ? 1 : 0)); });
  const checks = blocks.map((b) => checkBytes(b, CHECKS[v - 1])), out: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < CHECKS[v - 1]; i++) for (const c of checks) out.push(c[i]);
  return out;
}

const MASKS: ((x: number, y: number) => number)[] = [
  (x, y) => (x + y) % 2, (_, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];
const bch = (value: number, poly: number, bits: number) => { let r = value; for (let i = 0; i < bits; i++) r = (r << 1) ^ ((r >>> (bits - 1)) * poly); return (value << bits) | r; };

/** How hard a pattern is to scan: long runs, blocks, shapes that look like a corner square, and too much of one colour. */
function penalty(m: boolean[][]): number {
  const n = m.length, lines = [...m.map((r) => r.map(Number).join("")), ...m.map((_, x) => m.map((r) => Number(r[x])).join(""))];
  let score = 0;
  for (const line of lines) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    score += 40 * (`0000${line}0000`.match(/(?=00001011101|10111010000)/g)?.length ?? 0);
  }
  let dark = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3;
  }
  return score + 10 * Math.floor(Math.abs((dark * 20) / (n * n) - 10));
}

function draw(words: number[], v: number, mask: number): boolean[][] {
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false)), fixed = m.map((r) => [...r]);
  const set = (x: number, y: number, dark: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = dark; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const at = ALIGN[v - 1], last = at.length - 1;
  at.forEach((cy, i) => at.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));
  // Which mask was used, twice (level M is 00).
  const format = bch(mask, 0x537, 10) ^ 0x5412, bit = (i: number) => !!((format >>> i) & 1);
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
  set(8, n - 8, true);
  if (v >= 7) {
    const info = bch(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) { const dark = !!((info >>> i) & 1), a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, dark); set(b, a, dark); }
  }
  // The bytes go up and down in columns two wide, from the right.
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      for (const x of [right, right - 1]) {
        const y = (right + 1) & 2 ? step : n - 1 - step;
        if (fixed[y][x]) continue;
        const dark = i < words.length * 8 && !!((words[i >>> 3] >>> (7 - (i & 7))) & 1);
        m[y][x] = dark !== (MASKS[mask](x, y) === 0);
        i++;
      }
    }
  }
  return m;
}

/** The squares of the code for some text, or null when it is too long (213 bytes). `mask` is chosen unless given. */
export function qr(text: string, mask?: number): boolean[][] | null {
  const bytes = new TextEncoder().encode(text);
  const v = ALL.findIndex((_, i) => bytes.length + (i < 9 ? 2 : 3) <= room(i + 1)) + 1;
  if (!v) return null;
  const words = codewords(bytes, v);
  if (mask !== undefined) return draw(words, v, mask);
  return MASKS.map((_, k) => draw(words, v, k)).map((m) => [penalty(m), m] as const).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** One path for an SVG whose viewBox leaves the white border of four squares around it. */
export const qrPath = (m: boolean[][]): string => m.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
