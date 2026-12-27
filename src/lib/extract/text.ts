// Plain-text helpers shared by the extractors.

import { formulaText } from "./formula";

export const esc = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

type Segmenter = { segment(s: string): Iterable<{ isWordLike?: boolean }> };
let seg: Segmenter | null | undefined;
function segmenter(): Segmenter | null {
  if (seg === undefined) {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
    seg = S ? new S(undefined, { granularity: "word" }) : null;
  }
  return seg;
}

/** Words in a text. Uses Intl.Segmenter, so Japanese and Chinese are counted too. */
export function countWords(text: string): number {
  const t = text || "";
  const s = segmenter();
  if (!s) return (t.match(/\S+/g) || []).length;
  let n = 0;
  for (const part of s.segment(t)) if (part.isWordLike) n++;
  return n;
}

export const flat = (t: string | null | undefined): string => (t || "").replace(/\s+/g, " ").trim();

const BLOCK = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL", "PRE", "BLOCKQUOTE", "FIGURE", "FIGCAPTION",
  "TABLE", "TR", "SECTION", "ARTICLE", "HEADER", "FOOTER", "ASIDE", "NAV", "DL", "DT", "DD", "HR", "MAIN",
  "DETAILS", "SUMMARY", "ADDRESS", "THEAD", "TBODY", "TFOOT", "CAPTION",
]);

function walk(node: Node, out: string[]): void {
  for (const c of Array.from(node.childNodes)) {
    if (c.nodeType === 3) out.push(c.nodeValue || "");
    else if (c.nodeType === 1) {
      const tag = (c as Element).tagName.toUpperCase();
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE" || tag === "NOSCRIPT") continue;
      if (tag === "BR") { out.push("\n"); continue; }
      // The letters of a formula run together ("½" would read "12"): its line of text is what can be searched and read.
      if (tag === "MATH") { out.push(formulaText(c as Element)); continue; }
      if (tag === "TD" || tag === "TH") { walk(c, out); out.push("\t"); continue; }
      const block = BLOCK.has(tag);
      if (block) out.push("\n\n");
      if (tag === "PRE") out.push(c.textContent || "");
      else walk(c, out);
      if (block) out.push("\n\n");
    }
  }
}

/** Block-aware plain text: paragraphs separated by a blank line. */
export function textOfNode(root: Node): string {
  const out: string[] = [];
  walk(root, out);
  return out
    .join("")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function textOfHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  return textOfNode(doc.body);
}

// Plain text → HTML, for what is pasted, shared or written by a model. There are only lines, and they can mean two
// things: a program broke them to fit a width (then they are joined), or somebody did (verse, an address, a list).

/** Ends a sentence or leads on: a line that does is no heading. Hindi, Arabic, Urdu and Chinese marks count
 *  too. */
const CLOSING = /[.!?:,;”"’)…।॥؟۔。！？：，；、」』）]$/;
const ENDS_SENTENCE = /[.!?…।॥؟۔。！？][”"’)\]」』）]*$/;
/** The end of a sentence with more after it, also inside a line. Not the stop of "Mr." or of an initial. */
const SENTENCE_END = /(?:(?<!(?<![\p{L}\p{M}])(?:Mr|Mrs|Ms|Dr|Prof|St|\p{Lu})(?=\.))[.!?…।॥؟۔][”"’)\]]*(?=\s+(?!\p{Ll})|$)|[。！？][”"’)\]」』）]*)/gu;
const BULLET = /^([-*•·–—])\s+(?=\S)/, NUMBER = /^(\d{1,3})[.)]\s+(?=\S)/;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/g;
/** How wide a line looks: Chinese signs take twice the room, marks on letters none. */
const wide = (l: string) => l.replace(/\p{M}/gu, "").length + (l.match(CJK)?.length ?? 0);
/** Lines up to this width may have been broken on purpose; longer ones were broken to fit. */
const SHORT_LINE = 55;

/** A short line that no sentence ends: it can stand as a heading or a title. */
export const isTitleLine = (l: string): boolean => l.length < 80 && !CLOSING.test(l) && l.split(/\s+/).length < 12 && !BULLET.test(l);

// Spread into Math.max, a very long list is more arguments than a call can take.
const widest = (lines: string[]) => lines.reduce((most, l) => Math.max(most, wide(l)), 0);
/** Verse and addresses are rarely longer than this without an empty line. */
const VERSE_LINES = 40;

/** Short lines that are verse or an address, not one sentence running over several of them. */
function onPurpose(lines: string[]): boolean {
  const width = widest(lines);
  if (width > SHORT_LINE || lines.some((l, i) => i < lines.length - 1 && /\p{L}-$/u.test(l))) return false;
  // Longer than that, narrow lines alone don't say it: few of them may go on from the line above. Letters without
  // capitals (Hindi, Arabic) count as going on there.
  const long = lines.length > VERSE_LINES, goesOn = long ? /^[\p{Ll}\p{Lo}]/u : /^\p{Ll}/u;
  const running = lines.filter((l, i) => i > 0 && !CLOSING.test(lines[i - 1]) && goesOn.test(l)).length;
  if (long) return running * 3 < lines.length - 1;
  return width <= 45 || running * 2 <= lines.length - 1;
}

/** A long poem stays line by line, in pieces: reading by paragraph would else have one without an end. */
function verse(lines: string[]): string[] {
  const out: string[] = [];
  for (let from = 0, i = 0; i < lines.length; i++) {
    const n = i - from + 1;
    if (i < lines.length - 1 && n < VERSE_LINES && !(n >= VERSE_LINES / 2 && lines.length - from > VERSE_LINES && ENDS_SENTENCE.test(lines[i]))) continue;
    out.push(`<p>${lines.slice(from, i + 1).map(esc).join("<br>")}</p>`);
    from = i + 1;
  }
  return out;
}

/** Puts lines that were broken to fit back together. A word cut in two loses its hyphen when the text knows it whole. */
function joined(lines: string[], known: (word: string) => boolean): string {
  // Only the end of the line before is looked at: going through everything joined so far again would take minutes
  // for a long text.
  const parts = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const a = parts[parts.length - 1], b = lines[i];
    const cut = a.endsWith("-") ? /([\p{L}\p{M}]+)-$/u.exec(a) : null, rest = cut && /^[\p{Ll}\p{M}]+/u.exec(b);
    if (cut && rest) parts[parts.length - 1] = (known(cut[1] + rest[0]) ? a.slice(0, -1) : a) + b;
    else {
      if (!(a.endsWith("—") || (a.slice(-1).match(CJK) && b.slice(0, 1).match(CJK)))) parts.push(" ");
      parts.push(b);
    }
  }
  return parts.join("");
}

/** Where the paragraphs are in lines with no empty line between them. */
function paragraphs(lines: string[]): string[][] {
  // Long lines are paragraphs of their own, as phones and chat programs write them.
  if (lines.reduce((n, l) => n + wide(l), 0) / lines.length > 100) return lines.map((l) => [l]);
  // Else a paragraph ends where a sentence does and the next word would still have fitted, or at the end of a sentence
  // once there is plenty. When none ends where a line does, it ends inside the line. Only when no sentence has ended
  // for long does it end in the middle of one, so that a long text never stays in one piece.
  const widths = lines.map(wide).sort((a, b) => a - b), width = widths[Math.floor(widths.length * 0.9)];
  const count = (t: string) => (t ? t.split(/\s+/).length : 0);
  const out: string[][] = [[]];
  let words = 0, unended = 0;
  lines.forEach((l, i) => {
    const next = lines[i + 1], ends = Array.from(l.matchAll(SENTENCE_END), (m) => m.index + m[0].length);
    const n = count(l), at = ends.length ? ends[ends.length - 1] : 0, rest = l.slice(at).trim();
    words += n;
    unended = at ? count(rest) : unended + n;
    if (next && at === l.length && (words > 150 || wide(l) + 1 + wide(next.split(/\s/)[0]) < width * 0.85)) {
      out[out.length - 1].push(l);
      out.push([]);
      words = unended = 0;
    } else if (words > 200 && at && rest) {
      out[out.length - 1].push(l.slice(0, at));
      out.push([rest]);
      words = unended = count(rest);
    } else {
      out[out.length - 1].push(l);
      if (next && unended >= 250) { out.push([]); words = unended = 0; }
    }
  });
  return out;
}

function prose(lines: string[], known: (word: string) => boolean, headings = 3): string[] {
  const [first, ...rest] = lines;
  const single = (l: string) => (isTitleLine(l) ? `<h2>${esc(l)}</h2>` : `<p>${esc(l)}</p>`);
  if (!rest.length) return [single(first)];
  if (onPurpose(lines)) return verse(lines);
  // A heading with its text right under it: it ends far short of the lines below. Only a few can stand on each other.
  if (headings && isTitleLine(first) && /^\p{Lu}/u.test(rest[0]) && wide(first) < widest(rest) * 0.6) return [`<h2>${esc(first)}</h2>`, ...prose(rest, known, headings - 1)];
  return paragraphs(lines).map((p) => `<p>${esc(joined(p, known))}</p>`);
}

const signOf = (line: string): RegExp | null => (BULLET.test(line) ? BULLET : NUMBER.test(line) ? NUMBER : null);

/** The lines a list can begin at: at least two of its signs from there on, numbers counting up. One pass from the end,
 *  so that thousands of numbered lines that are no list don't take seconds. */
function listStarts(lines: string[]): number[] {
  const seen = new Map([BULLET, NUMBER].map((sign) => [sign, { count: 0, ends: 0, number: 0 }])), starts: number[] = [];
  for (let at = lines.length - 1; at >= 0; at--) {
    const line = lines[at], sign = signOf(line);
    if (!sign) continue;
    const s = seen.get(sign)!, number = sign === NUMBER ? Number(NUMBER.exec(line)![1]) : 0, counts = sign !== NUMBER || s.number === number + 1;
    s.count++;
    s.ends += ENDS_SENTENCE.test(line) ? 1 : 0;
    s.number = number;
    // Talk is written with dashes too, but it ends like sentences do.
    if (s.count > 1 && counts && !(/^[-–—]/.test(line) && s.ends * 2 > s.count)) starts.push(at);
  }
  return starts.reverse();
}

function block(lines: string[], known: (word: string) => boolean): string[] {
  const out: string[] = [];
  let from = 0;
  for (const at of listStarts(lines)) {
    if (at < from) continue; // inside the list before
    if (at > from) for (const html of prose(lines.slice(from, at), known)) out.push(html);
    const sign = signOf(lines[at])!, items: string[][] = [];
    let i = at;
    for (; i < lines.length; i++) {
      const l = lines[i], item = items[items.length - 1];
      if (sign.test(l)) items.push([l.replace(sign, "")]);
      // A line without a sign goes on with the item when that was broken to fit; else the list is over.
      else if (/^\p{Ll}/u.test(l) || wide(item[item.length - 1]) > SHORT_LINE) item.push(l);
      else break;
    }
    const tag = sign === NUMBER ? "ol" : "ul", start = sign === NUMBER ? Number(NUMBER.exec(lines[at])![1]) : 1;
    out.push(`<${tag}${start > 1 ? ` start="${start}"` : ""}>${items.map((it) => `<li>${esc(joined(it, known))}</li>`).join("")}</${tag}>`);
    from = i;
  }
  return from < lines.length ? out.concat(prose(lines.slice(from), known)) : out;
}

/** Plain text → headings, paragraphs and lists; short lines without end punctuation become headings. */
export function textToHTML(text: string): string {
  const all = String(text || "").replace(/\r\n?/g, "\n");
  let vocabulary: Set<string> | null = null;
  const known = (word: string) => (vocabulary ??= new Set(all.toLowerCase().match(/[\p{L}\p{M}]+/gu))).has(word.toLowerCase());
  return all
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length)
    .flatMap((lines) => block(lines, known))
    .join("\n");
}

/** Normalizes a date string to ISO (keeps date-only values as YYYY-MM-DD); "" when it isn't a date. */
export function normalizeDate(s: string | null | undefined): string {
  const v = String(s ?? "").trim();
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v)) return v.replace(" ", "T");
  const ymd = v.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  if (/^\d{4}$/.test(v)) return v;
  const t = Date.parse(v);
  if (!Number.isNaN(t) && /\d{4}/.test(v)) return new Date(t).toISOString();
  return "";
}
