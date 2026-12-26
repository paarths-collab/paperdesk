// Lines of a PDF that are not running text: points of a list, code, rows of a table, verse. A PDF doesn't say so, it
// can only be seen from where the lines stand. When in doubt a line belongs to the paragraph: running text torn into
// lines is worse than a list in one paragraph.
import type { Line } from "./pdf";

/** What a point begins with. `n` counts on ("1.", "b)"), 0 is a dot or a dash. */
export interface Mark { sign: string; n: number; letter: boolean; rest: string }
export interface Shape { body: number; lineGap: number; /** All of the text is set like code. */ allMono: boolean; /** The line in front of this page's first. */ before?: Line }

const DOT = /^([•◦▪▫‣⁃●○■□◆◇►▶➢➤✓✔❖∙\uf000-\uf0ff])\s*(?=\S)/u, DASH = /^([-–—*·o+])\s+(?=\S)/, COUNT = /^(\(?(\p{Nd}{1,3}|[a-z])[.)])\s+(?=\S)/u, BARE = /^((\d{1,2}))\s+(?=\S)/;
/** Dashes that open speech in French, Russian, Polish and many other languages, and not only points of a list. */
const SPEECH = /^[–—]$/, ENDS = /[.!?…]['"”’»«]*$/;
const NAMED = /^(fig(ure)?|table|abb(ildung)?|tab(elle)?|tableau)\b/i;

function markOf(l: Line, how: RegExp): Mark | null {
  const m = how.exec(l.text);
  if (!m) return null;
  const n = !m[2] ? 0 : /[a-z]/.test(m[2]) ? m[2].charCodeAt(0) - 96 : [...m[2]].reduce((sum, d) => sum * 10 + digit(d), 0);
  return { sign: m[1], n, letter: /[a-z]/.test(m[2] ?? ""), rest: l.text.slice(m[0].length) };
}
/** The figure a digit of any script stands for: they come in tens, each beginning with its zero. */
const digit = (d: string) => { let c = d.codePointAt(0)!; const from = c; while (/\p{Nd}/u.test(String.fromCodePoint(c - 1)) && from - c < 9) c--; return /\d/.test(d) ? Number(d) : from - c; };

/** Marks each line with what it is; lines that are running text are left alone. */
export function shapeLines(lines: Line[], { body, lineGap, allMono, before }: Shape, pageRight: number): void {
  const wide = (l: Line) => l.right - l.x, chars = (l: Line) => l.text.replace(/\p{M}/gu, "").length;
  const follows = (a: Line | undefined, b: Line | undefined, gap = 1.45) => !!a && !!b && a.flow === b.flow && a.y > b.y && a.y - b.y <= lineGap * gap;
  const colRight = (l: Line) => l.colRight ?? pageRight;
  /** Where the lines of a column could end, and whether this one stops long before. */
  const short = (l: Line) => l.right < colRight(l) - Math.max(body * 3, (colRight(l) - (l.colLeft ?? l.x)) * 0.25);
  const firstWord = (l: Line) => (wide(l) * (/^\S+/.exec(l.text)?.[0].length ?? 0)) / Math.max(1, l.text.length);
  const plain = (l: Line) => !l.sub && l.h <= body * 1.22;

  // Code: letters that are all equally wide, in a text that isn't.
  const code = (l: Line | undefined) => !!l && !allMono && plain(l) && l.parts.every((p) => p.mono) && l.parts.some((p) => /\S/.test(p.s));
  lines.forEach((l, i) => {
    if (!code(l)) return;
    const before = lines[i - 1], after = lines[i + 1];
    // One line of it between lines of text is an address or a word that was too long for its line.
    if ((code(before) && before.flow === l.flow) || (code(after) && after.flow === l.flow) || ((!follows(before, l) || short(before!)) && (!follows(l, after) || short(l)))) l.as = "code";
  });

  // Points of a list.
  const near = (a: Line, b: Line) => a.flow === b.flow && Math.abs(a.x - b.x) < body * 0.5;
  const upTo = (i: number, by: number, test: (l: Line) => boolean) => { for (let k = i + by, n = 0; n < 25 && lines[k] && lines[k].flow === lines[i].flow; k += by, n++) if (test(lines[k])) return true; return false; };
  /** Running text may have a dash or a figure at the start of a line, too, but then the line above is full. */
  const starts = (i: number) => { const a = lines[i - 1], l = lines[i]; return !follows(a, l) || !plain(a) || !!a.as || !!a.mark || !near(a, l) || a.right + firstWord(l) + body < colRight(a) || /[.!?;:।。]$/.test(a.text); };
  /** A long dash is a list sign only where it can't be speech: the rest hangs under the words, or a point of one line
   *  ends without a full stop. */
  const pointed = (i: number, sign: string) => {
    const l = lines[i], next = lines[i + 1], on = follows(l, next);
    if (on && next.x > l.x + body * 0.5) return true;
    // The next point of a list, such as its last one, which ends with a full stop: the point above, past the lines that
    // hang under it, has the same sign at the same place. Where none hang, the line just above mustn't end a sentence.
    // A line hangs only if there was no room for it above: a line of narration between two speeches stands in, too.
    let k = i - 1;
    while (follows(lines[k], lines[k + 1]) && !lines[k].mark && lines[k].x > l.x + body * 0.5) k--;
    if (follows(lines[k], lines[k + 1]) && lines[k].mark?.sign === sign && near(lines[k], l) && ((k < i - 1 && lines[k].right + firstWord(lines[k + 1]) + body >= colRight(lines[k])) || !ENDS.test(lines[i - 1].text))) return true;
    // A full line at the foot of a page or column goes on overleaf: where its other lines stand can't be seen here.
    // Footnotes in small letters may stand under it.
    if ((!next || next.flow !== l.flow || next.h < l.h - body * 0.1) && l.right + body * 3 > colRight(l)) return false;
    return !ENDS.test(l.text) && (!on || (near(l, next) && markOf(next, DASH)?.sign === sign));
  };
  lines.forEach((l, i) => {
    if (l.as || !plain(l)) return;
    const dot = markOf(l, DOT);
    if (dot) { l.mark = dot; return; }
    if (!starts(i)) return;
    for (const how of [DASH, COUNT, BARE]) {
      const m = markOf(l, how);
      if (!m) continue;
      // A bare figure has to stand apart from its line, as it does in front of a point and in no sentence.
      if (how === BARE && !(l.parts[1] && l.parts[0].s.trim() === m.sign && l.parts[1].x - l.parts[0].x - l.parts[0].w > body * 0.5)) continue;
      if (how === DASH && SPEECH.test(m.sign) && !pointed(i, m.sign)) continue;
      const other = (o: Line) => { const k = near(o, l) && markOf(o, how); return !!k && (how === DASH ? k.sign === m.sign : k.letter === m.letter && Math.abs(k.n - m.n) === 1); };
      if (upTo(i, 1, other) || upTo(i, -1, other)) { l.mark = m; return; }
    }
  });

  // Rows of a table: two or more things with holes between them, at the same places as in the row above or below.
  const cells = (l: Line) => {
    const out: { x: number; right: number; n: number }[] = [];
    for (const p of [...l.parts].sort((a, b) => a.x - b.x)) { const last = out.at(-1); if (last && p.x - last.right < l.h * 1.5) { last.right = Math.max(last.right, p.x + p.w); last.n += p.s.length; } else out.push({ x: p.x, right: p.x + p.w, n: p.s.length }); }
    return out;
  };
  const rows = lines.map((l) => (l.as || l.mark || !plain(l) || l.parts.length < 2 ? [] : cells(l)));
  const alike = (a: number, b: number) => rows[a]?.length > 1 && rows[b]?.length > 1 && follows(lines[a], lines[b], 3) &&
    rows[a].slice(1).filter((c) => rows[b].some((o, k) => k && (Math.abs(o.x - c.x) < 3 || Math.abs(o.right - c.right) < 3 || Math.abs(o.x + o.right - c.x - c.right) < 6))).length * 2 >= Math.min(rows[a].length, rows[b].length) - 1 &&
    // Long things side by side are columns of running text.
    [...rows[a], ...rows[b]].filter((c) => c.n > 28).length < 2;
  lines.forEach((l, i) => { if (alike(i - 1, i) || alike(i, i + 1)) l.as = "row"; });

  // Verse and other lines that end where they are meant to, and paragraphs whose last line has no full stop.
  for (let i = 0; i < lines.length;) {
    let j = i;
    const free = (l: Line) => plain(l) && !l.as && !l.mark;
    if (!free(lines[i])) { i++; continue; }
    while (follows(lines[j], lines[j + 1]) && free(lines[j + 1])) j++;
    const run = lines.slice(i, j + 1), edge = Math.max(...run.map((l) => l.right)), left = Math.min(...run.map((l) => l.x));
    const fits = (k: number, right: number) => run[k].right + firstWord(run[k + 1]) + body * 0.8 < right;
    // One line each, a wide space apart and each a whole sentence: paragraphs of one line.
    const apart = run.length > 1 && run.every((l, k) => /[.!?…।॥۔؟。！？]["”’»)]*$/.test(l.text) && (!k || run[k - 1].y - l.y > body * 1.9));
    // Running text in a narrow column can look like verse: a word parted at the end of a line says it isn't, and so does
    // a first line that only goes on with the full line at the foot of the page or column before.
    const last = i ? lines[i - 1] : before;
    const turns = !!last && (!i || last.flow !== run[0].flow) && plain(last) && !last.as && !last.mark && !short(last) && !ENDS.test(last.text) && /^[\p{Ll}\p{Lo}]/u.test(run[0].text);
    const prose = turns || run.some((l, k) => /\p{L}[-\u2010\u00ad]$/u.test(l.text) && /^\p{Ll}|^$/u.test(run[k + 1]?.text ?? ""));
    if (apart) run.slice(1).forEach((l) => { l.stop = true; });
    else if (!prose && run.length > 1 && run.every(short)) {
      // A narrow column beside a picture looks the same, but its lines are as full as they can be.
      const early = run.slice(1).filter((_, k) => fits(k, edge) && run[k].right < edge - (edge - left) * 0.12).length, talk = run[0].text;
      if (!NAMED.test(talk) && (run.reduce((n, l) => n + chars(l), 0) / run.length < 26 || early * 3 >= run.length - 1)) for (const l of run) l.as = "verse";
    } else run.slice(1).forEach((l, k) => {
      const a = run[k], beside = [run[k - 1], l].filter((o) => !!o && Math.abs(o.right - a.right) < body * 3).length;
      // A line that goes on in small letters is running text, however much room there was above it.
      if (short(a) && fits(k, colRight(a)) && !beside && !/[-\u2010\u00ad,]$/.test(a.text) && !/^\p{Ll}/u.test(l.text)) l.stop = true;
    });
    i = j + 1;
  }
}

/** Lines of code with the empty space in front of them and between their words. */
export function codeText(lines: Line[], lineGap: number): string {
  const parts = lines.flatMap((l) => l.parts), one = parts.map((p) => p.w / Math.max(1, p.s.length)).filter((w) => w > 0).sort((a, b) => a - b), w = one[one.length >> 1] || 6, left = Math.min(...parts.map((p) => p.x));
  return lines.map((l, i) => {
    let t = "";
    for (const p of l.parts) { const at = Math.round((p.x - left) / w); t = (at > t.length ? t.padEnd(at) : t) + p.s; }
    return (i && lines[i - 1].flow === l.flow && lines[i - 1].y - l.y > lineGap * 1.7 ? "\n" : "") + t.trimEnd();
  }).join("\n");
}
