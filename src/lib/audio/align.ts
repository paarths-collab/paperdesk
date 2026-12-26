// Where each sentence is in a recording, found without AI: how long a sentence should take (its letters and stops)
// against where the recording is silent. A dynamic programme puts the breaks between sentences into pauses; it may
// pass over speech that isn't in the text (an introduction) and text that isn't spoken. Where two readings of the
// same sound disagree, the sentence is marked as not sure, and the reader marks only its paragraph.

/** Length of one piece of loudness, in seconds. */
export const FRAME = 0.02;

export interface Pause { a: number; b: number }
/** A sentence of the text. `last`: a paragraph or heading ends after it. */
export interface Line { start: number; end: number; weight: number; last?: boolean }
export interface Timed { start: number; end: number; from: number; to: number; sure: boolean }
/** The person heard this line at this moment. */
export interface Fixed { line: number; at: number }

/** How long a text takes to say, in letters: stops and commas are pauses, figures are long words. */
export function weightOf(text: string): number {
  const letters = (text.match(/[\p{L}\p{M}]/gu) ?? []).length, digits = (text.match(/\p{N}/gu) ?? []).length;
  const han = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length;
  return Math.max(1, letters + 4 * digits + 2 * han + 2 * (text.match(/[,;:—–(]/g) ?? []).length);
}

/** Loudness in decibels, a value for every FRAME of one channel of sound. */
export function loudness(samples: Float32Array, rate: number): Float32Array {
  const size = Math.max(1, Math.round(rate * FRAME)), out = new Float32Array(Math.floor(samples.length / size));
  for (let f = 0; f < out.length; f++) {
    let sum = 0;
    for (let i = f * size; i < (f + 1) * size; i++) sum += samples[i] * samples[i];
    out[f] = 10 * Math.log10(sum / size + 1e-10);
  }
  return out;
}

/** The stretches where nobody speaks. */
export function pausesIn(db: Float32Array, shortest = 0.14): Pause[] {
  if (!db.length) return [];
  // The level of the quiet and of the speech, from a sample of the values.
  const step = Math.max(1, Math.floor(db.length / 20000)), some: number[] = [];
  for (let i = 0; i < db.length; i += step) some.push(db[i]);
  some.sort((x, y) => x - y);
  const floor = some[Math.floor(some.length * 0.05)], loud = some[Math.floor(some.length * 0.9)], limit = floor + Math.max(6, (loud - floor) * 0.3);
  const out: Pause[] = [];
  let from = -1, voiced = 0;
  const close = (to: number) => { if (from >= 0 && (to - from) * FRAME >= shortest) out.push({ a: from * FRAME, b: to * FRAME }); from = -1; };
  for (let i = 0; i < db.length; i++) {
    if (db[i] < limit) { if (from < 0) from = i; voiced = 0; continue; }
    // A click doesn't end a pause.
    if (from >= 0 && ++voiced >= 3) { close(i - voiced + 1); voiced = 0; } else if (from < 0) voiced = 0;
  }
  close(db.length);
  return out;
}

/** A place where one sentence may end and the next begin. `spoken`: seconds of speech before it. */
interface Gap { a: number; b: number; spoken: number }

function gapsOf(pauses: Pause[], seconds: number): Gap[] {
  const all = [...pauses];
  if (!all.length || all[0].a > 0.01) all.unshift({ a: 0, b: 0 });
  if (all[all.length - 1].b < seconds - 0.01) all.push({ a: seconds, b: seconds });
  let spoken = 0, at = 0;
  return all.map((p) => { spoken += Math.max(0, p.a - at); at = p.b; return { ...p, spoken }; });
}

interface Weights { pause: number; spread: number }
const WAYS: Weights[] = [{ pause: 3, spread: 0.18 }, { pause: 1.2, spread: 0.3 }];
const SKIP = 5, MERGE = 2.5, MOST_MERGED = 3, LEAD = 0.05, TRAIL = 0.05;
const rest = () => new Promise<void>((done) => setTimeout(done));

/** Which gap each break between lines falls on (breaks 0…n for n lines). */
async function fit(lines: Line[], gaps: Gap[], rate: number, w: Weights, limits: [number, number][], open: { start: boolean; end: boolean }, step: (share: number) => void): Promise<number[]> {
  const n = lines.length, m = gaps.length, sum = [0];
  for (const l of lines) sum.push(sum[sum.length - 1] + l.weight * rate);
  const total = gaps[m - 1].spoken, slack = Math.max(60, total * 0.06);
  const bonus = (j: number, i: number) => w.pause * Math.min(1.2, gaps[j].b - gaps[j].a) * (i > 0 && lines[i - 1]?.last ? 1.6 : 1);
  const first = (x: number) => { let lo = 0, hi = m; while (lo < hi) { const mid = (lo + hi) >> 1; if (gaps[mid].spoken < x) lo = mid + 1; else hi = mid; } return lo; };
  const cost: Float32Array[] = [], back: Int32Array[] = [], from: number[] = [];
  for (let i = 0; i <= n; i++) {
    // Only the gaps that are about where this break should be.
    let lo = limits[i] ? 0 : first(sum[i] * 0.7 - slack), hi = limits[i] ? m : first(sum[i] * 1.3 + slack);
    if (i === 0) { lo = 0; hi = open.start ? Math.max(1, first(slack + 60)) : 1; }
    if (i === n && !open.end) { lo = m - 1; hi = m; }
    lo = Math.max(0, Math.min(lo, m - 1)); hi = Math.max(hi, lo + 1);
    const here = new Float32Array(hi - lo).fill(Infinity), prev = new Int32Array(hi - lo).fill(-1);
    for (let j = lo; j < hi; j++) {
      const g = gaps[j], k = j - lo;
      if (limits[i] && (g.b < limits[i][0] || g.b > limits[i][1])) continue;
      if (i === 0) { here[k] = g.spoken * LEAD - bonus(j, 0); continue; }
      for (let back1 = 1; back1 <= Math.min(MOST_MERGED, i); back1++) {
        const p = i - back1, exp = sum[i] - sum[p], spread = w.spread * exp + 0.3, most = exp * 2.2 + 5, list = cost[p], base = from[p];
        for (let q = Math.min(j, base + list.length) - 1; q >= base; q--) {
          const seg = g.spoken - gaps[q].spoken;
          if (seg > most) break;
          const z = (seg - exp) / spread, c = list[q - base] + Math.min(z * z, 20) + (back1 - 1) * MERGE - bonus(j, i);
          if (c < here[k]) { here[k] = c; prev[k] = (back1 << 24) | q; }
        }
      }
      // A line that isn't spoken: the next break is the same gap.
      const before = cost[i - 1], q = j - from[i - 1];
      if (q >= 0 && q < before.length && before[q] + SKIP < here[k]) { here[k] = before[q] + SKIP; prev[k] = (1 << 24) | j; }
    }
    cost.push(here); back.push(prev); from.push(lo);
    if (i % 40 === 39) { step(i / n); await rest(); }
  }
  // The best end, counting speech that is left over.
  let best = -1, least = Infinity;
  cost[n].forEach((c, k) => { const all = c + (total - gaps[from[n] + k].spoken) * TRAIL; if (all < least) { least = all; best = from[n] + k; } });
  const out = new Array<number>(n + 1).fill(-1);
  if (best < 0) return out;
  for (let i = n, j = best; ;) {
    out[i] = j;
    if (i === 0) break;
    const at = back[i][j - from[i]];
    if (at < 0) break;
    i -= at >>> 24; j = at & 0xffffff;
  }
  return out;
}

export interface AlignOptions { fixed?: Fixed[]; progress?(share: number): void }

/** When each line is said. The times are seconds into the sound that was measured. */
export async function align(lines: Line[], db: Float32Array, { fixed = [], progress }: AlignOptions = {}): Promise<Timed[]> {
  const seconds = db.length * FRAME, n = lines.length;
  if (!n || seconds <= 0) return [];
  const gaps = gapsOf(pausesIn(db), seconds), speech = gaps[gaps.length - 1].spoken, all = lines.reduce((a, l) => a + l.weight, 0);
  // What the person said bounds the breaks on either side of that line.
  const limits: [number, number][] = [];
  const bound = (i: number, lo: number, hi: number) => { const [a, b] = limits[i] ?? [0, Infinity]; limits[i] = [Math.max(a, lo), Math.min(b, hi)]; };
  const open = { start: true, end: true };

  // The rate is guessed from the whole, then taken from what was found, so that an introduction doesn't stretch it.
  let rate = Math.min(0.12, Math.max(0.03, speech / all));
  for (const f of fixed) {
    if (!lines[f.line]) continue;
    // The line began before that moment and ended after it, neither by much more than it takes to say.
    const reach = Math.max(4, lines[f.line].weight * rate * 1.6);
    bound(f.line, f.at - reach, f.at);
    bound(f.line + 1, f.at, f.at + reach);
  }
  const found: number[][] = [];
  for (let pass = 0; pass < 3; pass++) {
    const way = WAYS[pass === 2 ? 1 : 0];
    const at = await fit(lines, gaps, rate, way, limits, open, (s) => progress?.((pass + s) / 3));
    found.push(at);
    if (pass === 0) {
      const rates = lines.map((l, i) => (at[i] >= 0 && at[i + 1] > at[i] ? (gaps[at[i + 1]].spoken - gaps[at[i]].spoken) / l.weight : 0)).filter((r) => r > 0).sort((a, b) => a - b);
      if (rates.length) rate = rates[rates.length >> 1];
    }
  }
  const [, main, other] = found;

  // Breaks without a gap of their own are shared out between their neighbours.
  const time = (i: number, side: "a" | "b") => (main[i] >= 0 ? gaps[main[i]][side] : -1);
  const starts = lines.map((_, i) => time(i, "b")), ends = lines.map((_, i) => time(i + 1, "a"));
  for (let i = 0; i < n; i++) {
    if (starts[i] >= 0) continue;
    let j = i;
    while (j < n && starts[j] < 0) j++;
    const lo = i ? starts[i - 1] : 0, hi = j < n ? starts[j] : ends[n - 1] >= 0 ? ends[n - 1] : seconds;
    const weights = lines.slice(Math.max(0, i - 1), j).reduce((a, l) => a + l.weight, 0);
    for (let k = i, before = i ? lines[i - 1].weight : 0; k < j; k++) { starts[k] = lo + ((hi - lo) * before) / weights; before += lines[k].weight; }
  }
  for (let i = 0; i < n; i++) if (ends[i] < 0) ends[i] = i + 1 < n ? starts[i + 1] : seconds;

  const pause = (j: number) => gaps[j].b - gaps[j].a;
  const agrees = (i: number) => main[i] >= 0 && other[i] >= 0 && Math.abs(gaps[main[i]].b - gaps[other[i]].b) < 0.3;
  const good = lines.map((l, i) => {
    if (!agrees(i) || !agrees(i + 1) || main[i + 1] <= main[i]) return false;
    const ratio = (gaps[main[i + 1]].spoken - gaps[main[i]].spoken) / (l.weight * rate);
    // A short sentence is easily taken for its neighbour, so it needs a clearer place.
    return ratio > 0.7 && ratio < 1.4 && (i === 0 || pause(main[i]) >= 0.2) && (i === n - 1 || pause(main[i + 1]) >= 0.2);
  });
  const said = new Set(fixed.map((f) => f.line));
  return lines.map((l, i) => ({
    start: l.start, end: l.end, from: Math.min(starts[i], seconds), to: Math.max(starts[i], ends[i]),
    // One good sentence between two doubtful ones may well be in the wrong place with them.
    sure: said.has(i) || (good[i] && (good[i - 1] ?? good[i + 2] ?? true) && (good[i + 1] ?? good[i - 2] ?? true)),
  }));
}
