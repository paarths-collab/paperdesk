// Clean text from what was read off pictures of pages: running heads and page numbers go (the numbers stay as labels),
// words broken at the end of a line are joined, and paragraphs go on over columns and pages. The pages themselves are
// kept as they were read, so better rules later need no second reading.

export interface OcrWord { t: string; c: number; box: number[] }
export interface OcrLine { box: number[]; words: OcrWord[] }
export interface OcrBlock { box: number[]; paragraphs: { lines: OcrLine[] }[] }
export interface OcrPage { height: number; blocks: OcrBlock[] }
export interface Para { text: string; page: number; heading: boolean }

const bare = (s: string) => s.replace(/^[\s[(\-–—.|]+|[\s\])\-–—.|]+$/g, "");
const ROMAN = /^(?=.)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;
const isPageNo = (s: string) => /^\p{Nd}{1,4}$/u.test(bare(s)) || (bare(s).length > 1 && ROMAN.test(bare(s)));
const keyOf = (s: string) => s.toLowerCase().replace(/\p{Nd}+/gu, "#").replace(/[^\p{L}\p{M}#]+/gu, " ").trim();
const HYPHEN = /(\p{L}[\p{L}\p{M}]+)[-\u2010\u00AD]$/u;

interface Row { page: number; line: OcrLine; text: string; edge: boolean; key: string; height: number; drop: boolean }

export function reflow(pages: OcrPage[], known: string[] = []): { paragraphs: Para[]; labels: (string | null)[] } {
  const names = new Set(known.map(keyOf)), seen = new Map<string, Set<number>>(), rows = new Map<OcrLine, Row>();
  const labels: (string | null)[] = pages.map(() => null);
  // Heads, feet and page numbers: lines in the outer eighth that come back on other pages, or are a lone number.
  pages.forEach((p, page) => p.blocks.forEach((b) => b.paragraphs.forEach((par) => par.lines.forEach((line) => {
    const mid = (line.box[1] + line.box[3]) / 2 / p.height, text = line.words.map((w) => w.t).join(" ").trim();
    const row: Row = { page, line, text, edge: mid < 0.12 || mid > 0.88, key: keyOf(text), height: line.box[3] - line.box[1], drop: !text };
    rows.set(line, row);
    if (row.edge && row.key) seen.set(row.key, (seen.get(row.key) ?? new Set<number>()).add(page));
  }))));
  const need = Math.max(2, Math.min(3, Math.ceil(pages.length / 4)));
  for (const r of rows.values()) {
    if (r.drop || !r.edge) continue;
    if (isPageNo(r.text)) { r.drop = true; labels[r.page] ??= bare(r.text); }
    // A sign or two alone at the head or foot is a page number read wrongly, or a speck.
    else if (r.text.length <= 2) r.drop = true;
    else if (r.key.length > 3 && ((seen.get(r.key)?.size ?? 0) >= need || names.has(r.key.replace(/ ?# ?/g, "")))) r.drop = true;
  }
  const kept = [...rows.values()].filter((r) => !r.drop);
  const heights = kept.map((r) => r.height).sort((a, b) => a - b), usual = heights[heights.length >> 1] || 1;
  // The book's own words say whether a hyphen at the end of a line belongs to the word.
  const vocab = new Map<string, number>();
  for (const r of kept) for (const w of r.text.toLowerCase().match(/\p{L}[\p{L}\p{M}'’-]*\p{L}/gu) ?? []) vocab.set(w, (vocab.get(w) ?? 0) + 1);
  const join = (a: string, b: string) => {
    const m = a.match(HYPHEN), t = b.match(/^\p{Ll}[\p{L}\p{M}'’]*/u);
    if (!m || !t) return a ? `${a} ${b}` : b;
    const plain = (m[1] + t[0]).toLowerCase(), hyphened = `${m[1]}-${t[0]}`.toLowerCase();
    return a.slice(0, -1) + ((vocab.get(hyphened) ?? 0) > (vocab.get(plain) ?? 0) ? "-" : "") + b;
  };
  // Paragraphs, going on over columns and pages when the last line was full and the next doesn't stand in.
  const out: (Para & { full: boolean; wide: number })[] = [];
  pages.forEach((p, page) => p.blocks.forEach((b) => b.paragraphs.forEach((par, i) => {
    const lines = par.lines.filter((l) => !rows.get(l)!.drop);
    if (!lines.length) return;
    const width = b.box[2] - b.box[0], text = lines.reduce((s, l) => join(s, rows.get(l)!.text), ""), prev = out.at(-1);
    const heading = lines.length < 3 && text.length < 120 && lines.every((l) => rows.get(l)!.height > usual * 1.35);
    const indented = lines[0].box[0] - Math.min(...lines.slice(1).map((l) => l.box[0]), b.box[0]) > 0.02 * width;
    const goesOn = !!prev && !heading && !prev.heading && i === 0 && prev.full && (HYPHEN.test(prev.text) || /^\p{Ll}/u.test(text) || (!indented && !!prev.wide && width > 0.7 * prev.wide && !/[.!?।:]["”’)]?$/.test(prev.text)));
    if (goesOn) prev.text = join(prev.text, text);
    else out.push({ text, page, heading, full: false, wide: 0 });
    const last = out.at(-1)!;
    last.full = lines.at(-1)!.box[2] > b.box[2] - 0.04 * width;
    last.wide = lines.length > 1 || goesOn ? width : 0;
  })));
  return { paragraphs: out.map(({ text, page, heading }) => ({ text, page, heading })), labels };
}

/** Words the engine wasn't sure of. */
export const UNSURE = 70;
export const wordsOfPage = (blocks: OcrBlock[]): OcrWord[] => blocks.flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
