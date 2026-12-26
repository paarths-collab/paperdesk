// From words to sound: which stretch of which file says the words from one place to another.
import type { Span } from "./store";

export interface Cue { file: number; from: number; to: number; sure: boolean }

/** The first span that ends after a place. Spans are in the order of the text and don't overlap. */
function firstAfter(spans: Span[], at: number): number {
  let lo = 0, hi = spans.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (spans[mid].end <= at) lo = mid + 1; else hi = mid; }
  return lo;
}

/** A time within a span, by how far into its words a place is. */
const within = (s: Span, at: number) => s.from + (s.to - s.from) * Math.min(1, Math.max(0, (at - s.start) / Math.max(1, s.end - s.start)));

/** Null when less than half of the words are in the recording. `sure`: the sentence may be marked, not only its paragraph. */
export function cueFor(spans: Span[], start: number, end: number): Cue | null {
  let i = firstAfter(spans, start), covered = 0, sure = true, first: Span | null = null, last: Span | null = null;
  for (; i < spans.length && spans[i].start < end; i++) {
    const s = spans[i];
    first ??= s;
    covered += Math.min(end, s.end) - Math.max(start, s.start);
    if (s.file === first.file && (!last || s.to >= last.from)) last = s;
    // A span that is much longer than what is said (a whole paragraph) says nothing exact about the sentence in it.
    sure &&= s.sure && s.end - s.start <= Math.max((end - start) * 1.8, end - start + 60);
  }
  if (!first || !last || covered < (end - start) * 0.5) return null;
  const from = within(first, start), to = within(last, end);
  return { file: first.file, from, to: Math.max(from + 0.1, to), sure };
}
