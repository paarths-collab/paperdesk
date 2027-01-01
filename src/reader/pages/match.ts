// Finds the words of one view of an item in the other: the page of a PDF (or a photo) and the text made from it say the
// same, but with other spaces, line ends and hyphens. So only letters and figures are compared.

export interface Squashed { s: string; at: number[] }

export function squash(text: string): Squashed {
  let s = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (!/[\p{L}\p{M}\p{N}]/u.test(text[i])) continue;
    s += text[i].toLowerCase()[0];
    at.push(i);
  }
  return { s, at };
}

/** Where `words` stand in the text: [start, end] in its own letters, the place nearest `near` when they come twice. */
export function findIn(hay: Squashed, words: string, near = 0): [number, number] | null {
  const q = squash(words).s;
  if (q.length < 3) return null;
  let best = -1;
  for (let i = hay.s.indexOf(q); i >= 0; i = hay.s.indexOf(q, i + 1)) if (best < 0 || Math.abs(hay.at[i] - near) < Math.abs(hay.at[best] - near)) best = i;
  return best < 0 ? null : [hay.at[best], hay.at[best + q.length - 1] + 1];
}

/** How much of the words is looked for at a time when they aren't in the text as a whole. */
const PIECE = 60, ON = 40;

/** Where a selection of any length stands in the text, going by its beginning and its end when something in between is
 *  written otherwise there (a page number, a heading at the top of a page). `whole`: both ends were found. */
export function spanIn(hay: Squashed, words: string, near = 0): { at: [number, number]; whole: boolean } | null {
  const all = findIn(hay, words, near);
  if (all) return { at: all, whole: true };
  const telling = (piece: string) => squash(piece).s.length > 12;
  let first: [number, number] | null = null, from = 0;
  for (; from < words.length; from += ON) {
    const piece = words.slice(from, from + PIECE);
    if (telling(piece) && (first = findIn(hay, piece, near))) break;
  }
  if (!first) return null;
  for (let to = words.length; to > from; to -= ON) {
    const piece = words.slice(Math.max(0, to - PIECE), to), last = telling(piece) ? findIn(hay, piece, first[0]) : null;
    // (The same words far away are another place, not the end of this one.)
    if (last && last[1] >= first[1] && last[1] - first[0] < words.length * 2) return { at: [first[0], last[1]], whole: from === 0 && to === words.length };
  }
  return { at: first, whole: false };
}

/** The page whose words hold these, looked for outwards from a guess. `textOf` gives a page's words (1-based). */
export async function pageOf(words: string, pages: number, guess: number, textOf: (n: number) => Promise<string>): Promise<number> {
  const start = Math.min(pages, Math.max(1, Math.round(guess))), q = squash(words).s.slice(0, 40);
  if (q.length < 6) return start;
  for (let d = 0; d < pages; d++) {
    for (const n of d ? [start + d, start - d] : [start]) {
      if (n < 1 || n > pages) continue;
      // The words may begin near the foot of a page and go on overleaf: their beginning is enough.
      if (squash(await textOf(n)).s.includes(q.slice(0, 24))) return n;
    }
  }
  return start;
}
