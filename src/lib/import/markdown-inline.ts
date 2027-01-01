// The marks inside a line of Markdown: *emphasis*, `code`, [links](…), pictures and notes → HTML. What isn't a mark
// stays as it was typed.
import { escAttr, escText } from "./blocks";

export interface Around {
  /** Addresses given elsewhere in the text: "[name]: https://…". */
  links: Map<string, { to: string; title: string }>;
  /** The small number for a note ("" when there is no such note). `text` is given for notes written on the spot. */
  note(name: string, text?: string): string;
  /** Where a link goes ("" keeps only its words). */
  link(href: string): string;
  /** The <img> for a picture ("" leaves it out). */
  picture(src: string, alt: string, title: string): string;
}

/** A run of signs such as "**" that may open or close emphasis. `ends` and `begins` are the tags it turned out to stand for. */
interface Mark { sign: string; n: number; all: number; open: boolean; close: boolean; ends: string; begins: string }

const PUNCTUATION = /[\p{P}\p{S}]/u, SPACE = /\s/;
const CAN_ESCAPE = /[!-/:-@[-`{-~]/;
/** Tags that may be written into the text. Any others ("<title>", "Map<String>") are just words. */
const TAGS = /^(a|abbr|b|br|cite|code|del|dfn|em|font|i|img|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|u|var|wbr)$/i;
export const TAG = /<\/?([a-z][a-z\d-]*)(?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/iy;
const TARGET = /\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'))?\s*\)/y;
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>]+/iy, TYPED = /<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+|[\w.+-]+@[\w-]+\.[\w.-]+)>/iy;
const ENTITY = /&(?:[a-z][a-z\d]{1,30}|#\d{1,7}|#x[\da-f]{1,6});/iy;

const at = (r: RegExp, s: string, i: number) => { r.lastIndex = i; return r.exec(s); };
const bare = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");
export const nameOf = (s: string) => bare(s).trim().replace(/\s+/g, " ").toLowerCase();

/** Where the code that starts with the backticks at `i` ends (after its closing ones), or -1. */
function endOfCode(s: string, i: number): number {
  const signs = /`+/y, open = at(signs, s, i)![0].length;
  for (let k = s.indexOf("`", i + open); k >= 0; k = s.indexOf("`", k)) { const n = at(signs, s, k)![0].length; k += n; if (n === open) return k; }
  return -1;
}

/** A web address, or a Markdown link to one: not part of a formula. "E[X](t)" is neither. */
const LINKED = /:\/\/|\]\((?:[#/.<]|mailto:|www\.|[^\s()]*(?:\/|\.(?:html?|md)\b))/;
/** Emphasis around a word, which a formula with no more to show than "=" doesn't have. */
const STRESSED = /(?<![\p{L}\p{N}])(\*{1,2}|_{1,2})\p{L}[^*]*?\1(?![\p{L}\p{N}])/u;
/** "^" or "_" between a base and what is raised or lowered; in "_sic_" it is emphasis. */
const SCRIPTED = /[\p{L}\p{N})}\]|'][\^_][\p{L}\p{N}{(\\*+-]/u;
/** Bold words or a link, which no formula in "$…$" holds: the signs around them are two sums of money. */
const WORDED = /(?<=\s)(\*\*|__)\p{L}[^*_]*\1(?![\p{L}\p{N}])/u;
/** Is what "\(…\)" or "\[…\]" holds written in TeX? Some programs write every bracket with a backslash, also around links ("\[[1](…)\]") and escaped names ("link\_name"). */
function isTex(held: string): boolean {
  // Code and the names of notes say nothing about it.
  const s = held.replace(/`[^`]+`|\[\^[^\]\s]+\]/g, "");
  if (LINKED.test(s)) return false;
  if (/\\[A-Za-z]/.test(s)) return true;
  const signs = s.replace(/\\./g, "");
  return SCRIPTED.test(signs) || (signs.includes("=") && !STRESSED.test(signs));
}

/** Where the formula in TeX that starts at `i` ends, or -1. In "$…$" no space stands inside the signs, so that sums of money stay words ("US$7" opens none); "\(…\)" needs a sign only TeX uses. */
function endOfMath(s: string, i: number): number {
  if (s.startsWith("$$", i)) { const end = s.indexOf("$$", i + 2); return end > i + 2 ? end + 2 : -1; }
  if (s[i] === "$") {
    if (/[\s$]/.test(s[i + 1] ?? " ") || /[A-Za-z]/.test(s[i - 1] ?? "")) return -1;
    for (let k = i + 1; k < s.length; k++) {
      if (s[k] === "\\") k++;
      else if (s[k] === "$") {
        const held = s.slice(i + 1, k);
        // Only a Latin letter behind it speaks against a formula: Chinese, Japanese and Korean words follow one without a space.
        return !SPACE.test(s[k - 1]) && !/[\p{Script=Latin}\p{N}]/u.test(s[k + 1] ?? "") && !WORDED.test(held) && !LINKED.test(held) ? k + 1 : -1;
      }
    }
    return -1;
  }
  const open = s[i + 1];
  if (s[i] !== "\\" || (open !== "(" && open !== "[")) return -1;
  const end = s.indexOf(open === "(" ? "\\)" : "\\]", i + 2);
  return end > 0 && isTex(s.slice(i + 2, end)) ? end + 2 : -1;
}

/** Where the bracket that opens at `i` closes, or -1. */
function closing(s: string, i: number): number {
  let depth = 0;
  for (let k = i; k < s.length && k < i + 4000; k++) {
    if (s[k] === "\\") k++;
    else if (s[k] === "`") { const end = endOfCode(s, k); if (end > 0) k = end - 1; }
    else if (s[k] === "[") depth++;
    else if (s[k] === "]" && !--depth) return k;
  }
  return -1;
}

function markAt(s: string, i: number): Mark {
  let n = 1;
  while (s[i + n] === s[i]) n++;
  const before = s[i - 1] ?? " ", after = s[i + n] ?? " ", spaced = SPACE.test(before), spaceNext = SPACE.test(after), dotted = PUNCTUATION.test(before), dotNext = PUNCTUATION.test(after);
  const left = !spaceNext && (!dotNext || spaced || dotted), right = !spaced && (!dotted || spaceNext || dotNext), under = s[i] === "_";
  return { sign: s[i], n, all: n, open: left && (!under || !right || dotted), close: right && (!under || !left || dotNext), ends: "", begins: "" };
}

/** Pairs up the signs, from the inside out, and puts everything together. */
function pairUp(pieces: (string | Mark)[]): string {
  for (let c = 1; c < pieces.length; c++) {
    const closer = pieces[c];
    if (typeof closer === "string" || !closer.close) continue;
    for (let o = c - 1; o >= 0 && o > c - 2000 && closer.n; o--) {
      const opener = pieces[o];
      if (typeof opener === "string" || opener.sign !== closer.sign || !opener.open || !opener.n) continue;
      if ((opener.close || closer.open) && (opener.all + closer.all) % 3 === 0 && opener.all % 3) continue;
      const two = opener.n > 1 && closer.n > 1, double = opener.sign === "~" || opener.sign === "=";
      if (double && !two) continue;
      const tag = opener.sign === "~" ? "s" : opener.sign === "=" ? "mark" : two ? "strong" : "em", size = two ? 2 : 1;
      opener.begins = `<${tag}>${opener.begins}`; closer.ends += `</${tag}>`;
      opener.n -= size; closer.n -= size;
      // Signs in between can't pair up with any outside.
      for (const p of pieces.slice(o + 1, c)) if (typeof p !== "string") p.open = p.close = false;
      if (opener.n) o++;
    }
  }
  return pieces.map((p) => (typeof p === "string" ? p : p.ends + p.sign.repeat(p.n) + p.begins)).join("");
}

export function inline(s: string, around: Around, inLink = false): string {
  const pieces: (string | Mark)[] = [];
  let words = "", i = 0;
  const put = (html: string, end: number) => { if (words) pieces.push(escText(words)); words = ""; pieces.push(html); i = end; };

  /** A link, a picture or a note, all of which start with a bracket at `i`. `sign` is "!" for pictures, "^" for notes on the spot. */
  function bracket(open: number, sign: string): boolean {
    const end = closing(s, open);
    if (end < 0) return false;
    const inside = s.slice(open + 1, end);
    if (sign === "^") { put(around.note(`on the spot ${open} ${inside}`, inside), end + 1); return true; }
    if (!sign && inside[0] === "^" && inside.length > 1) { const mark = around.note(inside.slice(1)); if (mark) put(mark, end + 1); return !!mark; }
    const wiki = !sign && /^\[([^[\]|]+)(?:\|([^[\]]+))?\]$/.exec(inside);
    if (wiki) { put(inline(wiki[2] ?? wiki[1], around, true), end + 1); return true; }
    let to = at(TARGET, s, end + 1), href = to ? bare(to[1] ?? to[2]) : "", title = to ? bare(to[3] ?? to[4] ?? "") : "", stop = to ? end + 1 + to[0].length : end + 1;
    if (!to) {
      const close = s[end + 1] === "[" ? s.indexOf("]", end + 2) : -1, known = around.links.get(nameOf(close > end + 2 ? s.slice(end + 2, close) : inside));
      if (!known) return false;
      to = null; href = known.to; title = known.title; stop = close > 0 ? close + 1 : end + 1;
    }
    if (sign === "!") { put(around.picture(href, bare(inside).replace(/[*_`]/g, ""), title), stop); return true; }
    const goes = inLink ? "" : around.link(href), text = inline(inside, around, true);
    put(goes ? `<a href="${escAttr(goes)}"${title ? ` title="${escAttr(title)}"` : ""}>${text}</a>` : text, stop);
    return true;
  }

  /** An address in the middle of the text. A full stop or bracket right after it isn't part of it. */
  function address(): boolean {
    if (inLink || /[\p{L}\p{N}_/@.-]/u.test(s[i - 1] ?? " ")) return false;
    let found = at(ADDRESS, s, i)?.[0].replace(/[?!.,:;*_~'"’”]+$/, "") ?? "";
    while (found.endsWith(")") && found.split(")").length > found.split("(").length) found = found.slice(0, -1);
    const goes = found && around.link(/^www/i.test(found) ? `https://${found}` : found);
    if (goes) put(`<a href="${escAttr(goes)}">${escText(found)}</a>`, i + found.length);
    return !!goes;
  }

  function tag(): boolean {
    const typed = at(TYPED, s, i);
    if (typed) { const goes = around.link(/^(https?|mailto):/i.test(typed[1]) ? typed[1] : `mailto:${typed[1]}`); put(goes && !inLink ? `<a href="${escAttr(goes)}">${escText(typed[1].replace(/^mailto:/i, ""))}</a>` : escText(typed[1]), i + typed[0].length); return true; }
    if (s.startsWith("<!--", i)) { const end = s.indexOf("-->", i); if (end > 0) put("", end + 3); return end > 0; }
    const html = at(TAG, s, i);
    if (html && TAGS.test(html[1])) put(html[0], i + html[0].length);
    return !!html && TAGS.test(html[1]);
  }

  while (i < s.length) {
    const c = s[i], next = s[i + 1] ?? "";
    // Formulas stay as they were typed: their backslashes, stars and underscores aren't marks.
    const math = c === "$" || c === "\\" ? endOfMath(s, i) : -1;
    if (math > 0) { const tex = s.slice(i, math), shown = /^(\$\$|\\\[)/.test(tex); put(escText(tex).replace(/\n/g, shown ? "<br>" : " "), math); continue; }
    if (c === "$" && next === "$") { words += "$$"; i += 2; continue; }
    if (c === "\\" && (next === "\n" || CAN_ESCAPE.test(next))) { if (next === "\n") put("<br>", i + 2); else { words += next; i += 2; } continue; }
    if (c === "\n") { const breaks = / {2,}$/.test(words); words = words.trimEnd(); if (breaks) put("<br>", i + 1); else { words += " "; i++; } continue; }
    if (c === "`") {
      const end = endOfCode(s, i);
      if (end > 0) { const n = at(/`+/y, s, i)![0].length, code = s.slice(i + n, end - n).replace(/\n/g, " "); put(`<code>${escText(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code)}</code>`, end); continue; }
      words += at(/`+/y, s, i)![0]; i += at(/`+/y, s, i)![0].length; continue;
    }
    if (c === "[" && bracket(i, "")) continue;
    if ((c === "!" || c === "^") && next === "[" && bracket(i + 1, c)) continue;
    if (c === "<" && tag()) continue;
    if (c === "&") { const e = at(ENTITY, s, i); if (e) { put(e[0], i + e[0].length); continue; } }
    if ((c === "h" || c === "H" || c === "w" || c === "W") && address()) continue;
    if (c === "*" || c === "_" || (c === next && (c === "~" || c === "="))) { const m = markAt(s, i); if (words) pieces.push(escText(words)); words = ""; pieces.push(m); i += m.all; continue; }
    words += c; i++;
  }
  if (words) pieces.push(escText(words));
  return pairUp(pieces);
}
