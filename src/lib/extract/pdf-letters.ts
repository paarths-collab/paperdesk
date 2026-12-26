// A PDF says where signs are drawn, not what was written. This puts the letters of a line back together: Hindi signs that
// are drawn before the letter they are spoken after, Arabic and Hebrew lines that run from the right, small raised and
// lowered figures, letters set apart, and words parted at the end of a line.

/** A piece of a line: its words, where it stands, and how large it is. */
export interface Piece { x: number; y: number; w: number; h: number; s: string; lost?: number }

// Signs that no text is made of: a font without a usable list of its letters leaves them behind.
const CONTROL = /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/g;
const FORMS = /[\ufb1d-\ufdff\ufe70-\ufefc]/g;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** Is this what a file says its signs mean, or as broken as the signs themselves? */
export const isUsable = (actual: unknown): actual is string => typeof actual === "string" && !/[\u0000-\u0008\u000e-\u001f\ue000-\uf8ff\ufffd]/.test(actual);

/** Takes out what isn't a letter and turns the old forms of Arabic and Hebrew letters into the letters themselves. */
export function cleanLetters(s: string): { s: string; lost: number } {
  let lost = 0;
  const plain = s.replace(CONTROL, () => { lost++; return ""; });
  // The forms for a lone vowel sign bring a space or a stretched line of their own along.
  return { s: plain.replace(FORMS, (c) => (c >= "\ufe70" && c <= "\ufe7f" ? c.normalize("NFKC").replace(/[ \u0640]/g, "") : c.normalize("NFKC"))), lost };
}

const count = (s: string, what: RegExp) => s.match(what)?.length ?? 0;
/** Does a line run from the right? */
export const runsLeft = (s: string): boolean => RTL.test(s) && count(s, /[\p{Script=Hebrew}\p{Script=Arabic}]/gu) > count(s, /\p{L}/gu) / 2;

const RAISED = Object.fromEntries([..."0123456789+-−–=()ni"].map((c, i) => [c, "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻⁼⁽⁾ⁿⁱ"[i]])), LOWERED = Object.fromEntries([..."0123456789+-−–=()"].map((c, i) => [c, "₀₁₂₃₄₅₆₇₈₉₊₋₋₋₌₍₎"[i]]));
/** Word endings (1st, XIXe, 1er, Mme) and marks that stand high anyway are read as they are. */
const PLAIN_UP = /^(?:st|nd|rd|th|er|re|ère|ème|eme|es|ers|me|mes|lle|lles|le|os|as|TM|SM|[ªº\p{P}\p{S}]+)$/u, ENDING = /^[eoar]$/;
/** A small figure beside the line: "²" and "₂" where there is such a sign, else "^2b" and "_max". */
function besideLine(s: string, up: boolean, before: string): string {
  const t = s.trim(), signs = up ? RAISED : LOWERED;
  if (!t || (up && ((PLAIN_UP.test(t) && !/^[-−–+=()]+$/.test(t)) || (ENDING.test(t) && /[\dIVXLCM]$/.test(before))))) return s;
  const each = [...t].map((c) => signs[c] ?? (/[,\s]/.test(c) ? c : ""));
  return each.every(Boolean) && /[^\s,]/.test(t) ? each.join("") : (up ? "^" : "_") + t;
}
/** 1 for a small piece above the line it belongs to, -1 for one below it. */
const levelOf = (p: Piece, y: number, h: number) => (p.h >= h * 0.87 ? 0 : p.y - y > h * 0.22 ? 1 : y - p.y > h * 0.08 ? -1 : 0);

/** Letters set apart ("T H E  E N D"): the wider gaps are the ones between words. */
function setApart(parts: Piece[], h: number): string | null {
  // Nearly every line has a word in it, and that is seen at once.
  if (parts.some((p) => /[^\s]{3}/.test(p.s))) return null;
  const signs = parts.flatMap((p) => p.s.trim().split(/\s+/));
  if (signs.length < 4 || signs.some((c) => [...c].length > 1) || !signs.every((c) => /[\p{Lu}\p{Ll}\p{N}\p{P}]/u.test(c)) || signs.filter((c) => /\p{L}/u.test(c)).length < 4) return null;
  const gaps = parts.slice(1).map((p, i) => p.x - parts[i].x - parts[i].w), single = parts.every((p) => [...p.s.trim()].length === 1);
  const usual = single ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 0;
  if (single && usual < h * 0.05) return null;
  return parts.map((p, i) => (i && gaps[i - 1] > (single ? usual * 1.6 : 0) ? " " : "") + p.s.replace(/\s+/g, "")).join("");
}

const NUMBER_JOINT = /^[.,:;/%+\-–]+$/;
/** The words of a line from its pieces, which are put in reading order. `y` and `h` are those of the line. */
export function wordsOf(parts: Piece[], y: number, h: number): string {
  const back = runsLeft(parts.map((p) => p.s).join(""));
  parts.sort((a, b) => a.x - b.x);
  // Printed twice at the same place to look bold.
  for (let i = parts.length - 1; i > 0; i--) for (let k = Math.max(0, i - 4); k < i; k++) if (parts[k].s === parts[i].s && Math.abs(parts[k].x - parts[i].x) < h * 0.2 && Math.abs(parts[k].w - parts[i].w) < 1) { parts.splice(i, 1); break; }
  if (!back) return setApart(parts, h) ?? inOrder(parts, y, h);
  // From the right. Latin words and figures between them keep going to the right.
  const from = [...parts].sort((a, b) => b.x + b.w - a.x - a.w), runs: Piece[][] = [];
  const isLatin = (p?: Piece) => !!p && !RTL.test(p.s) && /[\p{L}0-9]/u.test(p.s), hasWord = (p: Piece) => /\p{L}/u.test(p.s);
  for (let i = 0; i < from.length; i++) {
    const p = from[i], run = runs.at(-1), last = run?.[0], tight = !!last && last.x - p.x - p.w < h * 0.15;
    if (run && isLatin(last) && isLatin(p) && (tight || hasWord(p) || hasWord(last!))) run.unshift(p);
    else if (run && isLatin(last) && tight && NUMBER_JOINT.test(p.s) && isLatin(from[i + 1]) && p.x - from[i + 1].x - from[i + 1].w < h * 0.15) run.unshift(p, from[++i]);
    else runs.push([p]);
  }
  let t = "";
  runs.forEach((run, i) => {
    const gap = i ? runs[i - 1][0].x - Math.max(...run.map((p) => p.x + p.w)) : 0, s = run.length > 1 ? inOrder(run, y, h) : run[0].s;
    t += (i && gap > h * 0.15 && !/^\p{M}/u.test(s) ? " " : "") + s;
  });
  // Letters are stretched to fill a line; the stretch isn't part of the word.
  return t.replace(/(?<=[\p{L}\p{M}])\s*\u0640(?:\s*\u0640)*\s*(?=[\p{L}\p{M}])/gu, "");
}
function inOrder(parts: Piece[], y: number, h: number): string {
  let t = "";
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], prev = parts[i - 1], level = levelOf(p, y, h), gap = prev ? p.x - prev.x - prev.w : 0;
    let s = p.s;
    while (level && parts[i + 1] && levelOf(parts[i + 1], y, h) === level && parts[i + 1].x - parts[i].x - parts[i].w < h * 0.15) s += parts[++i].s;
    if (level) s = besideLine(s, level > 0, t);
    // A vowel sign never starts a word, however far to the side it is drawn. The number of a note stands apart from the note.
    const apart = gap > h * 0.15 && !(/^\p{M}/u.test(s) && gap < h * 0.6), note = /^[⁰¹²³⁴-⁹]+$/.test(t) && /^\p{L}/u.test(s);
    if (prev && (apart || note) && !t.endsWith(" ") && !s.startsWith(" ")) t += " ";
    t += s;
  }
  return t;
}

const CLUSTER = "(?:[क-ह]\u093c?\u094d)*[क-ह]\u093c?";
/** Some makers write the signs of Hindi as they are drawn: the short i before its letter. Tells how to put a line right. */
export function hindiOrder(lines: string[]): (line: string) => string {
  const all = lines.join("\n");
  if (!all.includes("\u093f")) return (line) => line;
  const first = count(all, /(?<![\p{L}\p{M}])\u093f(?=[क-ह])/gu), last = count(all, /[क-ह]\u093c?\u093f(?![\p{L}\p{M}])/gu), stray = count(all, /\u093f(?=[\u093e-\u094d])/gu);
  // A sign that stands before another vowel sign is a wrong letter altogether, and moving it would only hide that.
  if (!first || stray > first / 4) return (line) => line;
  if (first <= last) return (line) => line.replace(new RegExp(`(?<![\\p{L}\\p{M}])\u093f(${CLUSTER})`, "gu"), "$1\u093f");
  return (line) => line.replace(new RegExp(`\u093f(${CLUSTER})`, "g"), "$1\u093f").replace(new RegExp(`(${CLUSTER}[\u093e-\u094c\u0901-\u0903]*)र\u094d(?![क-ह])`, "g"), "र\u094d$1");
}

/** Did letters of this text come out wrong, more than here and there? `lost` are the signs that meant nothing. */
export function lettersWrong(text: string, lost: number): boolean {
  // Signs of a private alphabet, and vowel signs of Indian scripts without a letter before them.
  const wrong = lost + count(text, /[\ue000-\uf8ff\ufffd]+/g) + count(text, /(?<![\p{L}\p{M}\u200c\u200d\u25cc])[\u0900-\u0903\u093a-\u094f\u0981-\u0983\u09be-\u09cd\u0a3e-\u0a4d\u0abe-\u0acd\u0b3e-\u0b4d\u0bbe-\u0bcd\u0c3e-\u0c4d\u0cbe-\u0ccd\u0d3e-\u0d4d]/gu);
  return wrong >= 3 && wrong > 0.01 * count(text, /(?<=^|\s)(?=\S*[\p{L}\p{M}])\S+/gu);
}

const HAN = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** Words that keep their hyphen, whatever else the text says. */
const KEEPS = /^(?:self|well|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)$/i;
// What stands around a word. Splitting at spaces first is several times quicker than looking for the words of a book.
const AROUND = /^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu;
/** Puts two lines together. `lines` is the whole text: it shows which words are written with a hyphen elsewhere. */
export function joiner(lines: string[]): (a: string, b: string) => string {
  let known: Set<string> | undefined;
  /** The words of the whole text, looked for when the first line with a hyphen at its end asks. */
  const words = () => {
    if (known) return known;
    known = new Set();
    const seen = new Set<string>();
    for (const l of lines) {
      // The parts of an address count, too: "rfc-editor.org" is written with its hyphen.
      const all = l.split(/[\s/.:<>()[\]]+/).filter(Boolean);
      // The first and the last word of a line may be only a part of one.
      for (let i = 1; i < all.length - 1; i++) seen.add(all[i]);
    }
    for (const w of seen) known.add(w.replace(AROUND, "").toLowerCase().replace(/[\u2010\u2011]/g, "-"));
    return known;
  };
  return (a, b) => {
    // `a` is the whole paragraph so far: only its end is looked at, or a long book takes several times as long.
    const last = a.charAt(a.length - 1);
    if (last === "\u00ad") return a.slice(0, -1) + b;
    const cut = last === "-" || last === "\u2010" ? /([\p{L}\p{M}\p{N}\-\u2010\u2011]*[\p{L}\p{M}\p{N}])[-\u2010]$/u.exec(a.slice(-60)) : null, rest = cut && /^[\p{L}\p{M}\p{N}]+/u.exec(b)?.[0];
    if (!cut || !rest) return a + (last === "—" || (HAN.test(last) && HAN.test(b[0] ?? "")) ? "" : " ") + b;
    // "Ein- und Ausgabe", "two- or three-day"
    if (/^(?:und|oder|bzw|bis|and|or|to|et|ou|y|o|e|и|или)$/i.test(rest)) return `${a} ${b}`;
    const start = cut[1].split(/[-\u2010\u2011]/).at(-1)!, chain = start !== cut[1], small = /^\p{Ll}/u.test(rest) || (/^\p{Lu}{2}/u.test(start) && /^\p{Lu}{2}/u.test(rest)) || /^\p{Lo}/u.test(rest);
    if (!small || !/^[\p{L}\p{M}]+$/u.test(start)) return a + b;
    const s = start.toLowerCase(), r = rest.toLowerCase(), whole = `${cut[1].toLowerCase().replace(/[\u2010\u2011]/g, "-")}-${r}`;
    const has = (w: string) => words().has(w);
    const keep = has(whole) || has(`${s}-${r}`) || (!has(s + r) && (chain || KEEPS.test(s) || (s.length > 3 && r.length > 3 && has(s) && has(r))));
    return (keep ? a.replace(/\u2010$/, "-") : a.slice(0, -1)) + b;
  };
}
