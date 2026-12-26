// Plain-text helpers shared by the extractors.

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

/** Ends a sentence or leads on: a line that does is no heading. Hindi and Chinese marks count too. */
const CLOSING = /[.!?:,;”"’)…।॥。！？：，；、」』）]$/;
const ENDS_SENTENCE = /[.!?…।॥。！？][”"’)\]」』）]*$/;
const BULLET = /^([-*•·–—])\s+(?=\S)/, NUMBER = /^(\d{1,3})[.)]\s+(?=\S)/;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/g;
/** How wide a line looks: Chinese signs take twice the room, marks on letters none. */
const wide = (l: string) => l.replace(/\p{M}/gu, "").length + (l.match(CJK)?.length ?? 0);
/** Lines up to this width may have been broken on purpose; longer ones were broken to fit. */
const SHORT_LINE = 55;

/** A short line that no sentence ends: it can stand as a heading or a title. */
export const isTitleLine = (l: string): boolean => l.length < 80 && !CLOSING.test(l) && l.split(/\s+/).length < 12 && !BULLET.test(l);

/** Short lines that are verse or an address, not one sentence running over several of them. */
function onPurpose(lines: string[]): boolean {
  const widest = Math.max(...lines.map(wide));
  if (widest > SHORT_LINE || lines.some((l, i) => i < lines.length - 1 && /\p{L}-$/u.test(l))) return false;
  const running = lines.filter((l, i) => i > 0 && !CLOSING.test(lines[i - 1]) && /^\p{Ll}/u.test(l)).length;
  return widest <= 45 || running * 2 <= lines.length - 1;
}

/** Puts lines that were broken to fit back together. A word cut in two loses its hyphen when the text knows it whole. */
function joined(lines: string[], known: (word: string) => boolean): string {
  return lines.reduce((a, b) => {
    const cut = /([\p{L}\p{M}]+)-$/u.exec(a), rest = /^[\p{Ll}\p{M}]+/u.exec(b);
    if (cut && rest) return (known(cut[1] + rest[0]) ? a.slice(0, -1) : a) + b;
    return a + (/—$/.test(a) || (a.slice(-1).match(CJK) && b.slice(0, 1).match(CJK)) ? "" : " ") + b;
  });
}

/** Where the paragraphs are in lines with no empty line between them. */
function paragraphs(lines: string[]): string[][] {
  // Long lines are paragraphs of their own, as phones and chat programs write them.
  if (lines.reduce((n, l) => n + wide(l), 0) / lines.length > 100) return lines.map((l) => [l]);
  // Else a paragraph ends where a sentence does and the next word would still have fitted, or, so that a long text
  // never stays in one piece, at the end of a sentence once there is plenty.
  const widths = lines.map(wide).sort((a, b) => a - b), width = widths[Math.floor(widths.length * 0.9)];
  const out: string[][] = [[]];
  let words = 0;
  lines.forEach((l, i) => {
    out[out.length - 1].push(l);
    words += l.split(/\s+/).length;
    const next = lines[i + 1];
    if (next && ENDS_SENTENCE.test(l) && (words > 150 || wide(l) + 1 + wide(next.split(/\s/)[0]) < width * 0.85)) { out.push([]); words = 0; }
  });
  return out;
}

function prose(lines: string[], known: (word: string) => boolean): string[] {
  const [first, ...rest] = lines;
  const single = (l: string) => (isTitleLine(l) ? `<h2>${esc(l)}</h2>` : `<p>${esc(l)}</p>`);
  if (!rest.length) return [single(first)];
  if (onPurpose(lines)) return [`<p>${lines.map(esc).join("<br>")}</p>`];
  // A heading with its text right under it: it ends far short of the lines below.
  if (isTitleLine(first) && /^\p{Lu}/u.test(rest[0]) && wide(first) < Math.max(...rest.map(wide)) * 0.6) return [`<h2>${esc(first)}</h2>`, ...prose(rest, known)];
  return paragraphs(lines).map((p) => `<p>${esc(joined(p, known))}</p>`);
}

/** Where a list begins among these lines: at least two of its signs, numbers counting up. */
function listAt(lines: string[]): { at: number; sign: RegExp } | null {
  for (let at = 0; at < lines.length; at++) {
    const sign = BULLET.test(lines[at]) ? BULLET : NUMBER.test(lines[at]) ? NUMBER : null;
    if (!sign) continue;
    const marked = lines.slice(at).filter((l) => sign.test(l));
    if (marked.length < 2 || (sign === NUMBER && Number(NUMBER.exec(marked[1])![1]) !== Number(NUMBER.exec(marked[0])![1]) + 1)) continue;
    // Talk is written with dashes too, but it ends like sentences do.
    if (/^[-–—]/.test(marked[0]) && marked.filter((l) => ENDS_SENTENCE.test(l)).length * 2 > marked.length) continue;
    return { at, sign };
  }
  return null;
}

function block(lines: string[], known: (word: string) => boolean): string[] {
  const list = listAt(lines);
  if (!list) return prose(lines, known);
  const { at, sign } = list, items: string[][] = [];
  let i = at;
  for (; i < lines.length; i++) {
    const l = lines[i], item = items[items.length - 1];
    if (sign.test(l)) items.push([l.replace(sign, "")]);
    // A line without a sign goes on with the item when that was broken to fit; else the list is over.
    else if (/^\p{Ll}/u.test(l) || wide(item[item.length - 1]) > SHORT_LINE) item.push(l);
    else break;
  }
  const tag = sign === NUMBER ? "ol" : "ul", start = sign === NUMBER ? Number(NUMBER.exec(lines[at])![1]) : 1;
  return [
    ...(at ? prose(lines.slice(0, at), known) : []),
    `<${tag}${start > 1 ? ` start="${start}"` : ""}>${items.map((it) => `<li>${esc(joined(it, known))}</li>`).join("")}</${tag}>`,
    ...(i < lines.length ? block(lines.slice(i), known) : []),
  ];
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
