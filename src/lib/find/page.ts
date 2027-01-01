// Where a place in an item's plain text is on its page, and which section it is in, worked out from the HTML as text
// (a worker has no DOM). Both hold the same letters in the same order and only the spaces differ, so the letters are
// counted: the thousandth letter of one is the thousandth letter of the other. A formula is the exception: the text has
// it written as a line, so it is stepped over on each side by its own length.

import { formulaAt } from "./formula";
import { countUpTo } from "./match";

export interface Section { at: number; title: string }
export interface Page {
  /** Places in the plain text, and on the page, of every STEPth letter, and of those around a formula. */
  text: number[]; page: number[];
  sections: Section[];
  /** Where the sections start. */
  starts: number[];
}
const STEP = 200;

const isSpace = (code: number) => code <= 32 || code === 160;
const SIGNS: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&nbsp;": "\u00a0", "&apos;": "'" };
/** The sign that starts here: "&amp;" is one, a lone "&" as well. */
function signAt(html: string, i: number): { sign: string; next: number } {
  const m = /^&(?:#(\d{1,7})|#x([\da-f]{1,6})|[a-z]{2,6});/i.exec(html.slice(i, i + 10));
  if (!m) return { sign: "&", next: i + 1 };
  const code = m[1] ? Number(m[1]) : m[2] ? parseInt(m[2], 16) : 0;
  const sign = code ? (code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd") : SIGNS[m[0].toLowerCase()];
  return sign ? { sign, next: i + m[0].length } : { sign: "&", next: i + 1 };
}
const lettersIn = (s: string) => s.replace(/[\u0000- \u00a0]+/g, "").length;
const isFormula = (html: string, i: number) => /^<math[\s>]/i.test(html.slice(i, i + 6));
/** A heading may hold formulas: they count as the lines they became. */
function written(html: string): string {
  let out = "", from = 0;
  for (let i = html.indexOf("<math"); i >= 0; i = html.indexOf("<math", from)) {
    const { text, end } = formulaAt(html, i);
    out += html.slice(from, i) + text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    from = end;
  }
  return out + html.slice(from);
}
const wordsOf = (html: string) => written(html).replace(/<(?:"[^"]*"|[^">])*>/g, "").replace(/&#?\w+;/g, (c) => signAt(c, 0).sign).replace(/\s+/g, " ").trim();
/** Where the tag that starts at `i` ends. A ">" inside a quoted value isn't the end. */
function tagEnd(html: string, i: number): number {
  for (let from = i, quoted = false; ;) {
    const end = html.indexOf(">", from);
    if (end < 0) return html.length;
    for (let q = html.indexOf('"', from); q >= 0 && q < end; q = html.indexOf('"', q + 1)) quoted = !quoted;
    if (!quoted) return end + 1;
    from = end + 1;
  }
}

/** Reads the page of an item once. `html` may be empty: then the page is made of the text's paragraphs. */
export function readPage(html: string, text: string): Page {
  const page: number[] = [], heads: { letters: number; level: string; title: string }[] = [];
  /** Which letter of the text each place in `page` is. */
  const marks: number[] = [];
  let letters = 0, at = 0, after = false, pre = false;
  const mark = () => { marks.push(letters); page.push(at); };
  const count = (code: number) => {
    if (!isSpace(code)) {
      if (after || letters % STEP === 0) mark();
      after = false;
      letters++;
    }
    at++;
  };
  if (!html) for (const p of text.split(/\n\s*\n/)) for (let i = 0, t = p.trim(); i < t.length; i++) count(t.charCodeAt(i));
  for (let i = 0; i < html.length;) {
    const code = html.charCodeAt(i);
    if (code === 60) {
      const end = tagEnd(html, i), level = html.slice(i, i + 3).toLowerCase();
      if (level === "<h2" || level === "<h3") {
        const close = html.indexOf(`</${html.slice(i + 1, i + 3)}>`, end);
        heads.push({ letters, level, title: wordsOf(html.slice(end, close < 0 ? end : close)) });
      }
      if (/^<\/?pre[\s>]/i.test(html.slice(i, i + 6))) pre = html[i + 1] !== "/";
      // (In code kept as it is typed, the text has the page's own letters.)
      if (!pre && isFormula(html, i)) {
        const formula = formulaAt(html, i);
        mark();
        letters += lettersIn(formula.text);
        at += formula.letters;
        after = true;
        i = formula.end;
      } else i = end;
    } else if (code === 38) {
      const { sign, next } = signAt(html, i);
      for (let k = 0; k < sign.length; k++) count(sign.charCodeAt(k));
      i = next;
    } else { count(code); i++; }
  }

  // The same letters in the plain text, and where each heading stands in it.
  const level = heads.some((h) => h.level === "<h2" && h.title) ? "<h2" : "<h3";
  const chosen = heads.filter((h) => h.level === level && h.title), places: number[] = [], sections: Section[] = [];
  letters = 0;
  let off = 0; // how far the two have drifted apart, when the text wasn't made from this very page
  for (let i = 0; i < text.length && (places.length < page.length || sections.length < chosen.length); i++) {
    if (isSpace(text.charCodeAt(i))) continue;
    while (places.length < marks.length && marks[places.length] <= letters) places.push(i);
    while (sections.length < chosen.length && chosen[sections.length].letters <= letters) {
      const { title } = chosen[sections.length], found = nearest(text, title, i + off, sections.at(-1)?.at ?? -1);
      if (found >= 0) off = found - i;
      sections.push({ at: found >= 0 ? found : i, title });
    }
    letters++;
  }
  return { text: places, page: page.slice(0, places.length), sections, starts: sections.map((s) => s.at) };
}
/** Where the title stands on a line of its own closest to `near` and after `after` (-1 = nowhere close by). */
function nearest(text: string, title: string, near: number, after: number): number {
  const ok = (i: number) => i > after && (i === 0 || text[i - 1] === "\n");
  if (ok(near) && text.startsWith(title, near)) return near;
  let best = -1;
  const from = Math.max(after + 1, near - 3000);
  for (let i = text.indexOf(title, from); i >= 0 && i < near + 3000; i = text.indexOf(title, i + 1)) {
    if (ok(i) && (best < 0 || Math.abs(i - near) < Math.abs(best - near))) best = i;
  }
  return best;
}

/** The place on the page of a place in the plain text (at most a few characters out; the reader looks for the words). */
export function onPage(p: Page, at: number): number {
  const k = countUpTo(p.text, at) - 1;
  return k < 0 ? 0 : p.page[k] + at - p.text[k];
}
/** The section a place is in. "Introduction" before the first one, as in the reader; null when there are none. */
export function sectionAt(p: Page, at: number): Section | null {
  if (!p.sections.length) return null;
  const k = countUpTo(p.starts, at) - 1;
  return k < 0 ? { at: 0, title: "Introduction" } : p.sections[k];
}
