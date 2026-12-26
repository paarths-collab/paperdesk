// Which stretch of a recording reads which chapters, from their names, order and length. A stretch is a file, or a
// chapter mark inside one. The person sees the result and can shift it.
import { fold } from "../search";

export interface TextChapter { title: string; chars: number }
export interface Stretch { name: string; seconds: number }
/** A stretch reads `count` chapters from `chapter` on; count 0: nothing of the text (an introduction, say). Stretches
 *  with the same chapter share it between them, in order. */
export interface Reads { chapter: number; count: number }

/** Seconds a letter takes at a reader's usual pace. */
const PACE = 0.065;
const ROMAN = /^(?=[ivxl])x{0,3}l?(ix|iv|v?i{0,3})$/;
const roman = (s: string) => [...s].reduce((n, c, i) => { const v = { i: 1, v: 5, x: 10, l: 50 }[c]!, next = { i: 1, v: 5, x: 10, l: 50 }[s[i + 1]] ?? 0; return n + (v < next ? -v : v); }, 0);

/** The number a name or heading gives its chapter. In file names it is the last short figure before the bit rate. */
export function numberIn(name: string): number | null {
  const plain = fold(name.replace(/\.\w{2,4}$/, "")).replace(/\d+\s*k(bps|b)\b/g, " ");
  const said = /\b(?:chapter|chap|ch|part|book|letter)[\s_.-]*(\d{1,3}|[ivxl]+)\b/.exec(plain)?.[1];
  if (said) return /\d/.test(said) ? Number(said) : ROMAN.test(said) ? roman(said) : null;
  const figures = plain.match(/(?<!\d)\d{1,3}(?!\d)/g);
  if (figures) return Number(figures[figures.length - 1]);
  return ROMAN.test(plain.trim().replace(/\.$/, "")) ? roman(plain.trim().replace(/\.$/, "")) : null;
}

const wordsOf = (s: string) => new Set(fold(s).match(/\p{L}{4,}/gu) ?? []);
function alike(name: string, title: string): number {
  const a = numberIn(name), b = numberIn(title), mine = wordsOf(title);
  const shared = [...wordsOf(name)].filter((w) => mine.has(w) && w !== "chapter").length;
  return (a !== null && a === b ? 2 : a !== null && b !== null ? -0.5 : 0) + Math.min(2, shared);
}

/** The most likely reading of the stretches, in order. */
export function matchChapters(stretches: Stretch[], chapters: TextChapter[]): Reads[] {
  const n = stretches.length, m = chapters.length;
  if (!n || !m) return stretches.map(() => ({ chapter: 0, count: 0 }));
  const secs = [0], chars = [0];
  for (const s of stretches) secs.push(secs[secs.length - 1] + Math.max(1, s.seconds));
  for (const c of chapters) chars.push(chars[chars.length - 1] + Math.max(1, c.chars));
  const misfit = (s: number, c: number) => Math.log(s / (c * PACE)) ** 2 * 3;
  // best[i][j]: the least cost of reading j chapters with i stretches.
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
  const how = Array.from({ length: n + 1 }, () => new Array<[number, number]>(m + 1).fill([0, 0]));
  const offer = (i: number, j: number, cost: number, g: number, k: number) => { if (cost < best[i][j]) { best[i][j] = cost; how[i][j] = [g, k]; } };
  best[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      // Chapters that were never recorded, and stretches that read nothing.
      if (j) offer(i, j, best[i][j - 1] + (i === 0 || i === n ? 0.15 : 1.5), 0, 1);
      if (!i) continue;
      offer(i, j, best[i - 1][j] + (secs[i] - secs[i - 1] > 180 ? 4.5 : 1.5), 1, 0);
      for (let k = 1; k <= j; k++) offer(i, j, best[i - 1][j - k] + misfit(secs[i] - secs[i - 1], chars[j] - chars[j - k]) - alike(stretches[i - 1].name, chapters[j - k].title) + 0.02 * (k - 1), 1, k);
      for (let g = 2; g <= Math.min(8, i) && j; g++) offer(i, j, best[i - g][j - 1] + misfit(secs[i] - secs[i - g], chars[j] - chars[j - 1]) - alike(stretches[i - g].name, chapters[j - 1].title) + 0.6 * (g - 1), g, 1);
    }
  }
  const out: Reads[] = new Array(n);
  for (let i = n, j = m; i > 0 || j > 0;) {
    const [g, k] = how[i][j];
    if (!g && !k) break;
    for (let s = i - g; s < i; s++) out[s] = { chapter: Math.max(0, j - Math.max(1, k)), count: k };
    i -= g; j -= k;
  }
  return out;
}

/** The stretch at `from`, and all after it, read from other chapters: moved along by the same amount. */
export function shift(reads: Reads[], from: number, chapter: number, chapters: number): Reads[] {
  // -1: this one reads nothing. The others stay.
  if (chapter < 0) return reads.map((r, i) => (i === from ? { chapter: r.chapter, count: 0 } : r));
  const by = chapter - reads[from].chapter;
  return reads.map((r, i) => {
    if (i < from) return r.chapter + r.count > chapter ? { chapter: r.chapter, count: Math.max(0, chapter - r.chapter) } : r;
    const c = Math.min(chapters - 1, Math.max(0, r.chapter + by)), count = i === from ? Math.max(1, r.count) : r.count;
    return { chapter: c, count: r.chapter + by >= chapters ? 0 : Math.min(count, chapters - c) };
  });
}
