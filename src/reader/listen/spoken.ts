// What a listener hears for each part of the text, and which words on the page that is. Reading out every letter
// isn't enough: nobody wants to hear "h t t p s colon slash slash", the number of a footnote in the middle of a
// sentence, or a table cell by cell. Every character that is said remembers where it comes from, so the word being
// spoken can still be marked on the page, whatever was left out or put in before it.
import { flatFormula } from "../../lib/extract/formula";
import { sentenceEnds, words } from "../../lib/sentences";
import type { Place } from "../../lib/search";

/** Something the voice comes to, in the order of the page. */
export interface Stop {
  el: Element;
  kind: "text" | "heading" | "item" | "picture" | "table" | "code";
  /** Its words in the item's text. */
  start: number;
  end: number;
  /** The list item that begins here. */
  item: Element | null;
  /** A footnote: only read when someone starts there. */
  note: boolean;
  /** A line across the page comes just before it. */
  rule: boolean;
}

const READ = "p, h2, h3, h4, h5, h6, li, blockquote, dt, dd, summary", ASIDE = "pre, table, figure";
const sayable = (s: string | null | undefined) => /[\p{L}\p{N}]/u.test(s || "");

// ── The stops ──

/** A caption that only says who took the picture tells a listener nothing. ("Picture of a boat" does.) */
const CREDIT = /^(?:(?:photo(?:graph)?|image|picture|illustration|source)s?\s*(?:by\s|via\s|credit|courtesy|[:/])|credit|courtesy|©|\(c\))[^.]{0,60}$/i;
/** What a picture shows, in words that were written for readers: not a file's name or "image". */
function altOf(el: Element): string {
  const alt = (el.matches("img") ? el : el.querySelector("img"))?.getAttribute("alt")?.trim() || "";
  return words(alt).length > 2 && !CREDIT.test(alt) && !/\.(?:jpe?g|png|gif|webp|svg|avif)\b/i.test(alt) ? alt : "";
}
const captionOf = (figure: Element) => { const c = figure.querySelector("figcaption"), t = c?.textContent?.trim() || ""; return c && sayable(t) && !CREDIT.test(t) ? c : null; };

/** Tables hold figures, or (in old pages and letters) the whole page. The words of the second kind are read: those in
 *  one row or column, or with as much in a cell as in a paragraph. */
function holdsData(table: Element): boolean {
  const own = (what: string) => [...table.querySelectorAll(what)].filter((x) => x.closest("table") === table), cells = own("td"), rows = own("tr").length;
  return own("th, caption").length > 0 || (rows > 1 && cells.length > rows && !cells.some((c) => c.querySelector("table") || (c.textContent || "").trim().length > 200));
}
/** A line drawn with signs, or left open to write on. */
const DRAWN = /([=_*#~+-])\1{3,}/g;
/** Letters, poems and old texts can be set in the typeface of code. Code has the signs of it, or no sentence. (Drawn
 *  lines, the sign before a quoted line and addresses are found in letters too.) */
function holdsCode(pre: Element): boolean {
  const text = (pre.textContent || "").slice(0, 4000).replace(DRAWN, "").replace(/^[ \t>]+/gm, "").replace(/\S*(?::\/\/|@)\S*/g, "");
  const letters = text.match(/\p{L}/gu)?.length ?? 0, signs = text.match(/[{}[\]()<>;=|\\$+~&%^/]/g)?.length ?? 0;
  return !!pre.querySelector("code, samp, kbd") || signs > 3 + letters * 0.04 || !/[\p{L}\p{M}]{2}["'”’)*_]*[.!?…।。！？]+["'”’)*_]*(?:\s|$)/u.test(text);
}
/** Something to look at. It is only named, or described in a few words. */
const forTheEyes = (el: Element) => (el.matches("pre") ? holdsCode(el) : el.matches("table") ? holdsData(el) : el.matches("figure"));

/** Everything there is to hear. Like readingBlocks (narrator.ts), each piece of text once; and pictures, tables and code too. */
export function stopsIn(root: Element, offsetOf: (node: Node, offset: number) => number): Stop[] {
  const out: Stop[] = [];
  let item: Element | null = null, rule = false;
  const add = (el: Element, kind: Stop["kind"]) => {
    const start = offsetOf(el, 0);
    out.push({ el, kind: kind === "text" && item ? "item" : kind, start, end: start + (el.textContent || "").length, item, note: false, rule });
    item = null; rule = false;
  };
  /** Has it words of its own beside the paragraphs inside it? */
  const own = (b: Element) => {
    const w = root.ownerDocument.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let t: Node | null; (t = w.nextNode());) if (/\S/.test((t as Text).data) && t.parentElement!.closest(`${READ}, ${ASIDE}, cite`) === b) return true;
    return false;
  };
  (function walk(node: Element) {
    for (const b of node.children) {
      if (b.matches("hr")) rule = true;
      else if (b.matches(".pullquote")) continue;
      else if (b.matches("pre")) { if (sayable(b.textContent)) add(b, holdsCode(b) ? "code" : "text"); }
      else if (b.matches("table")) { if (holdsData(b)) add(b, "table"); else walk(b); }
      else if (b.matches("img")) { if (altOf(b)) add(b, "picture"); }
      else if (b.matches("figure")) {
        const table = b.querySelector("table"), pre = b.querySelector("pre");
        if (pre && holdsCode(pre)) add(b, "code");
        else if (table && holdsData(table)) add(b, "table");
        else if (pre || table || b.querySelector("blockquote, p:not(figcaption p)")) walk(b);
        else if (captionOf(b) || altOf(b)) add(b, "picture");
        else if (!b.querySelector("figcaption") && sayable(b.textContent)) add(b, "text");
      }
      else if (b.matches(READ) || (b.matches("td, th, figcaption") && !b.querySelector(READ))) {
        if (b.matches("li")) item = b;
        if (!sayable(b.textContent)) { if (altOf(b)) add(b, "picture"); }
        else if (b.querySelector(`${READ}, ${ASIDE}`) && !own(b)) walk(b);
        else add(b, /^H\d$/.test(b.tagName) ? "heading" : "text");
        if (b.matches("li")) item = null;
      }
      else walk(b);
    }
  })(root);
  // A few words without so much as a paragraph around them.
  if (!out.length && sayable(root.textContent)) add(root, "text");
  markNotes(root, out, offsetOf);
  return out;
}

/** "Read notes aloud" (notes/Footnotes.tsx): off, footnotes are only read when someone starts at one. */
export const aloud = { notes: false };

/** A footnote's number or sign: 1, [12], [a], *, †, ↩. */
export const SIGN = /^[\s[({]*(?:\d{1,4}(?:\s*[,–-]\s*\d{1,4})*|[a-z]|[ivx]{1,5}|[*†‡§¶#^↑↩⤴]+[\ufe0e\ufe0f]?)[\s\])}]*$/i;
export const BRACKETED = /^\[[^\]]{1,40}\]$/;
/** A footnote's mark beside the words, whose text `before` ends in: a raised number or sign, or a small link down the page.
 *  It isn't said, and it isn't a word of the sentence (the guide, one sentence at a time and speed reading). */
export function isNoteMark(el: Element, before: string, english: boolean): boolean {
  const short = (el.textContent || "").trim();
  if (short && el.matches("sup")) {
    const link = el.querySelector("a") || el.closest("a");
    if (!link && isPower(short, before)) return false;
    if ((SIGN.test(short) || BRACKETED.test(short)) && (link || !isEnding(short, before, english))) return true;
  }
  return el.matches('a[href^="#"]') && SIGN.test(short);
}
/** Where a link inside the page leads. */
function targetOf(a: HTMLAnchorElement): Element | null {
  let id = a.getAttribute("href")!.slice(1);
  try { id = decodeURIComponent(id); } catch { /* A stray "%": taken as it is. */ }
  return a.ownerDocument.getElementById(id);
}

/** Footnotes at the end are found by the small numbers in the text that lead to them. Without those they make no sense to the ear. */
function markNotes(root: Element, stops: Stop[], offsetOf: (node: Node, offset: number) => number): void {
  const notes = new Set<Element>();
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    if (!SIGN.test(a.textContent || "")) continue;
    // A sign beside words, not an entry in a table of contents ("1", "2", "3").
    const block = a.closest(READ), target = targetOf(a);
    if (!block || !target || !root.contains(target) || !/\p{L}{2}/u.test((block.textContent || "").replace(a.textContent || "", ""))) continue;
    // The sign in the note itself leads back up; the note is further down.
    if (offsetOf(target, 0) <= offsetOf(a, 0)) continue;
    const note = target.closest("li, dd, p") ?? (target.matches("div, section") && (target.textContent || "").length < 3000 ? target : null);
    if (note && !note.contains(a) && (note.matches("ol > li") || note.querySelector('a[href^="#"]') || /^\s*[[(]?(?:\d{1,3}|[*†‡§])/.test(note.textContent || ""))) notes.add(note);
  }
  if (!notes.size) return;
  for (const s of stops) for (let el: Element | null = s.el; el && el !== root; el = el.parentElement) if (notes.has(el)) { s.note = true; break; }
  // "Notes", with nothing but notes under it.
  stops.forEach((s, i) => {
    if (s.kind !== "heading" || !stops[i + 1]?.note) return;
    const rest = stops.slice(i + 1), next = rest.findIndex((x) => x.kind === "heading");
    if (rest.slice(0, next < 0 ? undefined : next).every((x) => x.note)) s.note = true;
  });
}

/** Folded away on the page ("▸ More about it"). What can't be seen isn't read aloud either. */
export function folded(el: Element): boolean {
  const titled = el.closest("summary")?.parentElement;
  for (let box = el.closest("details:not([open])"); box; box = box.parentElement!.closest("details:not([open])")) if (box !== titled) return true;
  return false;
}

// ── The words ──

/** What is said in place of something that can't be read out. Only in languages these lines were written in; in others it is passed over. */
const LINES: Record<string, { picture: string; table: string; code: string; formula: string }> = {
  en: { picture: "Picture:", table: "There’s a table here", code: "some code", formula: "a formula" },
  hi: { picture: "चित्र:", table: "यहाँ एक तालिका है", code: "कुछ कोड", formula: "एक सूत्र" },
  de: { picture: "Bild:", table: "Hier steht eine Tabelle", code: "etwas Programmcode", formula: "eine Formel" },
  fr: { picture: "Image :", table: "Il y a un tableau ici", code: "du code", formula: "une formule" },
  es: { picture: "Imagen:", table: "Aquí hay una tabla", code: "algo de código", formula: "una fórmula" },
};
/** Code on lines of its own, as a sentence. */
const CODE: Record<string, string> = { en: "There’s some code here", hi: "यहाँ कुछ कोड है", de: "Hier steht Programmcode", fr: "Il y a du code ici", es: "Aquí hay código" };

interface Said { text: string; /** Where each character comes from: [from, to) in the item's text. The same number twice: it isn't on the page. */ from: number[]; to: number[] }

const BLOCK = `${READ}, ${ASIDE}, ul, ol, dl, div, section, details, tr, td, th, caption, figcaption`;
/** What is left out of the words: hyphens that only show at the end of a line, and spaces without a width. (The joiners
 *  of Hindi, Persian and others have no width either, but they belong to the word.) */
const UNSEEN = /[\u00ad\u200b\u2060\ufeff]/;
/** What a power is taken of: a sum in brackets, a figure, a letter or a unit. ("a" and "I" are words, and with a letter above it a capital is an old "Wᵐ".) */
const SUM = /\((?=[^)]*[-+−×·*/=])(?=[^)]*\p{L})(?:\p{L}?[^\p{L}()])*\p{L}?\)$/u;
const BASE = /(?:^|[\s(=+×·/*-])(?:10|\d|[b-hj-z]|[cdkm]m|mc|ft|mi)$/i, LOW = /(?:^|[\s(=+×·/*-])(?:10|\d|[a-z])$/;
/** 10⁶, km², 2ⁿ and (a + b)², but not the note after a word or a year. */
export function isPower(raised: string, before: string): boolean {
  const figure = /^[-−–]?\d{1,3}$/.test(raised);
  return (figure || /^[kmnx]$/.test(raised)) && (SUM.test(before) || (figure ? BASE : LOW).test(before));
}
/** "Mʳ Smith" in an old book, "nᵒ 5" and "XIXᵉ siècle" in French: the raised letters belong to the word. After a whole word they are a note's. */
export const isEnding = (raised: string, before: string, english: boolean) =>
  /^\p{L}+$/u.test(raised) && (english ? /(?:^|[^\p{L}\p{N}])\p{L}\.?$/u : /(?:^|[^\p{L}\p{N}])(?:\p{L}|[IVXLCDM]+|\d+)\.?$/u).test(before);
const FORMULA = /\\[a-z]+|[\^_]/i, ODD = /[\\{}<>;=|^]|\(\)/;
const raised = (t: string) => { const n = t.replace(/^[−–]/, "-"); return n === "2" ? "squared" : n === "3" ? "cubed" : `to the power of ${n.replace("-", "minus ")}`; };

/** The number in front of an item of a numbered list. */
function numberOf(item: Element): string {
  const list = item.parentElement;
  if (!list?.matches("ol") || /^\s*[[(]?\d/.test(item.textContent || "")) return "";
  const all = [...list.children].filter((x): boolean => x.matches("li")), up = !list.hasAttribute("reversed"), first = parseInt(list.getAttribute("start") || "", 10) || (up ? 1 : all.length);
  return `${first + all.indexOf(item) * (up ? 1 : -1)}. `;
}

/** What to say for a stop, one line per stretch that belongs together. */
function wordsOf(stop: Stop, lang: string): Said {
  const say: Said = { text: "", from: [], to: [] }, line = LINES[lang.split("-")[0]] as (typeof LINES)[string] | undefined, english = lang.startsWith("en");
  // `last` is the letter said last. (Looked up in the text each time, a chapter without paragraphs would take seconds.)
  let at = stop.start, last = "", lineStart = true;
  const put = (s: string, from: number, to: number) => { say.text += s; last = s[s.length - 1] ?? last; for (let k = 0; k < s.length; k++) { say.from.push(from); say.to.push(to); } };
  const drop = () => { say.text = say.text.slice(0, -1); last = say.text[say.text.length - 1] ?? ""; say.from.pop(); say.to.pop(); };
  const space = (from: number, to: number) => { if (last && !/\s/.test(last)) put(" ", from, to); };
  const letter = (c: string, place: number) => {
    if (UNSEEN.test(c)) return;
    if (/\s/.test(c)) return space(place, place + 1);
    // "m squared." and not "m squared ."
    if (last === " " && /[.,;:!?)\]}”’]/.test(c) && say.from[say.from.length - 1] === say.to[say.to.length - 1]) drop();
    put(c, place, place + 1);
  };
  const newLine = () => { if (last === " ") drop(); if (last && last !== "\n") put("\n", at, at); };
  /** Words in the typeface of code. An empty line ends a paragraph, and the signs of "> quoted" and "_stressed_" aren't said. */
  const typed = (c: string, place: number) => {
    if (c === "\n") { if (lineStart) newLine(); lineStart = true; }
    else if (/[*_`]/.test(c) || (lineStart && /[>#]/.test(c))) return;
    else if (/\S/.test(c)) lineStart = false;
    letter(c, place);
  };
  /** Says something else for the words from here on (or nothing), and goes on after them. */
  const instead = (length: number, words = "") => {
    if (words) { space(at, at); put(words, at, at + length); put(" ", at + length, at + length); }
    at += length;
  };
  const describe = (figure: Element) => {
    const caption = captionOf(figure), length = (figure.textContent || "").length, from = at;
    if (line) put(`${line.picture} `, at, at);
    if (caption) { at += textBefore(figure, caption); inside(caption); } else put(altOf(figure), at, at);
    at = from + length;
  };
  const about = (el: Element, words: string | undefined, name: Element | null) => {
    const length = (el.textContent || "").length, from = at;
    if (words) put(words, at, at);
    if (name && sayable(name.textContent)) { if (words) put(": ", at, at); at += textBefore(el, name); inside(name); }
    at = from + length;
  };
  const special = (el: Element, kind: Stop["kind"]) => {
    if (kind === "picture") describe(el);
    else if (kind === "table") about(el, line?.table, el.querySelector("caption, figcaption"));
    else about(el, CODE[lang.split("-")[0]], el.querySelector("figcaption"));
  };
  function inside(node: Element) {
    const next = node.closest("pre") ? typed : letter;
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const t = (n as Text).data; for (let k = 0; k < t.length; k++) next(t[k], at + k); at += t.length; }
      else if (n.nodeType === 1) element(n as Element);
    }
  }
  function element(el: Element) {
    const t = el.textContent || "", short = t.trim();
    if (el.matches("rt, rp, [hidden]")) return instead(t.length);
    // A formula's letters alone would be nonsense ("12" for ½). A short one is said as written out, a long one named.
    if (el.localName === "math") { const flat = flatFormula(el); return instead(t.length, flat.length <= 40 && !FORMULA.test(flat) ? flat : line?.formula ?? flat); }
    if (forTheEyes(el)) { newLine(); special(el, el.matches("table") ? "table" : el.matches("pre") || el.querySelector("pre") ? "code" : "picture"); return newLine(); }
    if (el.matches("br")) return say.text && /^\s*\p{Ll}/u.test(el.nextSibling?.textContent || "") && !/[.!?:;]\s?$/.test(say.text.slice(-2)) ? letter(" ", at) : newLine();
    if (el.matches("sup") && short) {
      const before = say.text.slice(-40);
      if (!el.querySelector("a") && !el.closest("a") && isPower(short, before)) return instead(t.length, english ? raised(short) : short);
    }
    if (isNoteMark(el, say.text.slice(-40), english)) return instead(t.length);
    if (el.matches("code, samp") && (short.length > 40 || ODD.test(short))) return instead(t.length, FORMULA.test(short) ? line?.formula : line?.code);
    const block = el.matches(BLOCK);
    if (block) newLine();
    inside(el);
    if (block) newLine();
  }
  if (stop.item && stop.kind === "item") put(numberOf(stop.item), stop.start, stop.start);
  if (stop.kind === "picture" || stop.kind === "table" || stop.kind === "code") special(stop.el, stop.kind);
  else inside(stop.el);
  return tidy(say);
}
/** The letters inside `el` that come before `inner`. */
function textBefore(el: Element, inner: Element): number {
  const r = el.ownerDocument.createRange();
  r.setStart(el, 0);
  r.setEndBefore(inner);
  return r.toString().length;
}

const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"“”«»]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"“”«»]{6,}/gi;
/** Numbers in brackets after a word are references: "as others found [3, 14]." */
const REFERENCE = /\s?\[\d{1,3}(?:\s?[,–-]\s?\d{1,3})*\]/g;
/** Of a web address only the site is said. */
const siteOf = (address: string) => address.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#:]/)[0];
/** Functions, units and letters of the Greeks that are written out and can carry a power: "sin² x", "five metres²". */
const RAISABLE = "sin|cos|tan|cot|sec|csc|cosec|sinh|cosh|tanh|arcsin|arccos|arctan|log|exp|max|min|var|det|dim|mol|rad|bar|kpa|mpa|gpa|ohm|mph|rpm|" +
  "inch|inches|foot|feet|yards?|miles?|acres?|(?:kilo|centi|milli|nano|micro)?(?:metres?|meters?)|mètres?|metros?|seconds?|alpha|beta|theta|lambda|sigma|tau|chi|phi|omega";
/** The numbers of notes where only plain text can say so (a PDF): "quiet.¹", "others.³,⁴". After a unit, a letter or
 *  the name of a function it is a power. */
const NOTE_NUMBER = new RegExp(`(?=[⁰¹²³⁴⁵⁶⁷⁸⁹])(?<=\\p{L}{3}|[.,;:!?”"’])(?<!(?<!\\p{L})(?:${RAISABLE}))[⁰¹²³⁴⁵⁶⁷⁸⁹]+(?:(?:,\\s?|[⁻–-])[⁰¹²³⁴⁵⁶⁷⁸⁹]+)*(?![\\p{L}\\p{N}])`, "giu");

function tidy(said: Said): Said {
  const put = (of: Said, pattern: RegExp, words: (found: string) => string): Said => {
    const out: Said = { text: "", from: [], to: [] };
    let last = 0;
    const copy = (a: number, b: number) => { out.text += of.text.slice(a, b); for (let k = a; k < b; k++) { out.from.push(of.from[k]); out.to.push(of.to[k]); } };
    for (const m of of.text.matchAll(pattern)) {
      const found = m[0].replace(/[.,;:!?)\]}'’]+$/, (end) => (pattern === ADDRESS ? "" : end)), a = m.index, b = a + found.length, w = words(found);
      copy(last, a);
      out.text += w;
      for (let k = 0; k < w.length; k++) { out.from.push(of.from[a]); out.to.push(of.to[b - 1]); }
      last = b;
    }
    copy(last, of.text.length);
    return out;
  };
  return put(put(put(put(said, ADDRESS, siteOf), REFERENCE, () => ""), NOTE_NUMBER, () => ""), DRAWN, () => "");
}

// ── The pieces ──

/** One thing for the voice to say: a sentence, or part of a long one. */
export interface Piece {
  say: string;
  from: number[];
  to: number[];
  /** The words it covers in the item's text. */
  place: Place;
  /** The whole sentence it belongs to. */
  sentence: Place;
  /** The sentence begins with it. */
  first: boolean;
}

/** Voices stop partway through a long text, so a sentence longer than `max` is cut: after a comma or the like, else at a space. */
function cutLong(text: string, max: number): Place[] {
  const out: Place[] = [];
  let a = 0;
  while (text.length - a > max) {
    const w = text.slice(a, a + max), k = Math.max(...[", ", "; ", ": ", " — ", " – ", "，", "、", "；"].map((c) => w.lastIndexOf(c) + c.length - 1));
    const at = k > max / 3 ? k : w.lastIndexOf(" ");
    out.push([a, a + (at > 0 ? at + 1 : max)]);
    a = out[out.length - 1][1];
  }
  out.push([a, text.length]);
  return out;
}

/** Everything a stop says, sentence by sentence. Empty when there is nothing to hear. */
export function piecesOf(stop: Stop, lang: string, max = 180): Piece[] {
  const said = wordsOf(stop, lang), out: Piece[] = [];
  let base = 0;
  for (const line of said.text.split("\n")) {
    let start = 0;
    for (const end of line ? sentenceEnds(line, lang) : []) {
      const whole = line.slice(start, end), a = base + start, lead = whole.length - whole.trimStart().length;
      start = end;
      if (!sayable(whole)) continue;
      const text = whole.trim(), from = said.from.slice(a + lead, a + lead + text.length), to = said.to.slice(a + lead, a + lead + text.length);
      const sentence: Place = [from[0], to[to.length - 1]];
      cutLong(text, max).forEach(([x, y], k) => {
        const say = text.slice(x, y);
        if (sayable(say)) out.push({ say, from: from.slice(x, y), to: to.slice(x, y), place: [from[x], to[y - 1]], sentence, first: !k });
      });
    }
    base += line.length + 1;
  }
  return out;
}

/** Where some of a piece's characters are on the page, or null when they aren't ("Picture:"). */
export function placeOf(p: Piece, a: number, b: number): Place | null {
  const from = p.from[a], to = p.to[Math.min(b, p.to.length) - 1];
  return from === undefined || to === undefined || to <= from ? null : [from, to];
}
/** The word a voice says it has come to. Not all of them say how long it is. */
export function wordAt(p: Piece, index: number, length: number | undefined, lang: string): Place | null {
  if (length) return placeOf(p, index, index + length);
  const w = words(p.say, lang).find(([, end]) => end > index);
  return w ? placeOf(p, Math.max(index, w[0]), w[1]) : null;
}
