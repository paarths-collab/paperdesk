// Formulas as one line people can read: a fraction is "(a+b)/2", a power "x²", a sum "∑(i=1…n) i". Web pages and
// books write them in MathML, Word in a kind of its own. Without this only their letters would be left, and ½ would
// read 12.

/** A part of a formula. `is` says what it needs beside others: a fraction brackets, a word ("sin") a space. */
interface Part { text: string; is?: "fraction" | "word" }

/** A name without its prefix, in small letters. */
const nameOf = (el: Element) => el.tagName.replace(/^.*:/, "").toLowerCase();
const own = (el: Element | undefined, name: string) => [...(el?.children ?? [])].filter((c) => nameOf(c) === name);
const setting = (el: Element, name: string): string | undefined => {
  const found = own(own(el, `${nameOf(el)}pr`)[0], name)[0];
  return found && ([...found.attributes].find((a) => /(^|:)val$/.test(a.name))?.value ?? "");
};

const RAISED: Record<string, string> = Object.fromEntries([..."0123456789+-−=ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼ⁿⁱ"][i]]));
const LOWERED: Record<string, string> = Object.fromEntries([..."0123456789+-−=nijkm"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₋₌ₙᵢⱼₖₘ"][i]]));
/** Signs over a letter, as the mark that joins it. */
const OVER: Record<string, string> = { "^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "¯": "\u0304", "‾": "\u0304", "ˉ": "\u0304", "_": "\u0304", "˙": "\u0307", ".": "\u0307", "¨": "\u0308", "→": "\u20d7", "⃗": "\u20d7" };
const BIG = /^(?:[∏∐∑∫-∳⋀-⋃⨀-⨌]|lim|limsup|liminf|max|min|sup|inf|argmax|argmin|arg max|arg min)$/;
const BRACKETED = /^(?:\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}|\|[^|]*\|)$/;

/** In brackets, unless it is one number, one letter, one word or in brackets already. */
const grouped = ({ text, is }: Part): string => ((is === "word" && !/\s/.test(text)) || BRACKETED.test(text) || /^(?:[\d.,]*|\p{L}\p{M}*[′″₀-₉]*|.)$/u.test(text) ? text : `(${text})`);
/** What a power or an index stands on: brackets only where it would seem to belong to the last part alone. */
const base = ({ text }: Part): string => (/[+\-−=<>*/·×√ ]/.test(text) && text.length > 1 && !BRACKETED.test(text) ? `(${text})` : text);

function small(p: Part, signs: Record<string, string>, mark: string): string {
  const all = [...p.text];
  if (!all.length) return "";
  if (mark === "^" && /^[′″‴'*†‡°∘]+$/.test(p.text)) return p.text.replace(/∘/g, "°").replace(/'/g, "′");
  return all.length < 5 && all.every((c) => c in signs) ? all.map((c) => signs[c]).join("") : mark + grouped(p);
}
/** Something with an index, a power or both. Sums and limits say from where to where: "∑(i=1…n)". */
function scripts(on: Part, low: Part = { text: "" }, high: Part = { text: "" }): Part {
  if (BIG.test(on.text) && low.text) return { text: `${on.text}(${low.text}${high.text && `…${high.text}`})`, is: "word" };
  return { text: base(on) + small(low, LOWERED, "_") + small(high, RAISED, "^"), is: BIG.test(on.text) || on.is === "word" ? "word" : undefined };
}
function over(on: Part, sign: string): Part {
  const mark = OVER[sign] ?? (/^\p{M}$/u.test(sign) ? sign : "");
  if (!mark) return scripts(on, undefined, { text: sign });
  const last = [...on.text].length === 1 || !/[\u0304\u0305]/.test(mark);
  return { text: (last ? on.text + mark : on.text.replace(/[\p{L}\p{N}]/gu, "$&\u0305")).normalize("NFC") };
}
const fraction = (top: Part, under: Part): Part => ({ text: `${grouped(top)}/${grouped(under)}`, is: "fraction" });
function root(of: Part, degree = ""): Part {
  const n = degree === "2" ? "" : degree;
  return { text: (n === "3" ? "∛" : n === "4" ? "∜" : (n && small({ text: n }, RAISED, "^")) + "√") + grouped(of) };
}

/** Parts beside each other. */
function row(parts: Part[]): Part {
  const list = parts.filter((p) => p.text);
  if (list.length < 2) return list[0] ?? { text: "" };
  let text = "";
  list.forEach((p, i) => {
    // Only the end is looked at: going through all of a long line again for each part would take seconds.
    const end = text.slice(-8), before = list[i - 1], after = list[i + 1], touches = /[\p{L}\p{M}\p{N})\]²³¹⁰-⁹₀-₉ⁿ′]$/u.test(end), goesOn = !!after && /^[\p{L}\p{N}([√∛∜∑∏∫]/u.test(after.text);
    // "10" beside "1/2" is ten and a half; other fractions get brackets where they touch something.
    if (p.is === "fraction" && /\d$/.test(end) && /^[\d/]+$/.test(p.text) && !goesOn) text += ` ${p.text}`;
    else if (p.is === "fraction" && (touches || goesOn)) text += `(${p.text})`;
    else text += ((p.is === "word" && touches) || (before?.is === "word" && /^[\p{L}\p{N}√∛∜∑∏∫]/u.test(p.text)) ? " " : "") + p.text;
  });
  return { text };
}

/** Rows and columns: "[1, 2; 3, 4]". Equations under each other have their sign in a column of its own. */
function matrix(lines: Part[][]): Part {
  const equations = lines.some((l) => l.slice(1).some((c) => /^[=<>≤≥≈≠≡∼→⇒⇔]/.test(c.text)));
  return { text: lines.map((l) => l.map((c) => c.text).filter(Boolean).join(equations ? "" : ", ")).filter(Boolean).join("; ") };
}
const inBrackets = (p: Part, i: number, all: Part[]): Part => (/[([{|‖]$/.test(all[i - 1]?.text ?? "") ? p : { text: `[${p.text}]` });

const read = (el: Element | undefined): Part => (el ? part(el) : { text: "" });
function inside(el: Element | undefined): Part {
  const kids = [...(el?.children ?? [])].filter((c) => !/pr$/.test(nameOf(c))), parts = kids.map(part);
  return row(parts.map((p, i) => (/^(mtable|m)$/.test(nameOf(kids[i])) && /, /.test(p.text) ? inBrackets(p, i, parts) : p)));
}

function part(el: Element): Part {
  const name = nameOf(el), kids = [...el.children], at = (i: number) => read(kids[i]), named = (n: string) => inside(own(el, n)[0]);
  const words = () => (el.textContent ?? "").replace(/\s+/g, " ");
  switch (name) {
    // MathML
    case "mi": { const text = words().trim(); return { text, is: [...text].length > 1 && /^[\p{L} ]+$/u.test(text) ? "word" : undefined }; }
    case "mn": return { text: words().trim() };
    case "mo": return { text: words().trim().replace(/^-$/, "−").replace(/^\u2061$/, "").replace(/^\u2062$/, "").replace(/^\u2063$/, ",").replace(/^\u2064$/, "") };
    case "mtext": { const text = words(); return { text, is: /\p{L}{2}/u.test(text) ? "word" : undefined }; }
    case "ms": return { text: `"${words()}"` };
    case "mspace": return { text: /^(?!0(?:\D|$))[\d.]+/.test(el.getAttribute("width") ?? "") || /thick|em$/.test(el.getAttribute("width") ?? "") ? " " : "" };
    case "mphantom": case "annotation": case "annotation-xml": case "none": case "mprescripts": return { text: "" };
    case "semantics": case "maction": return at(0);
    case "mfrac": return /^0(\D|$)/.test(el.getAttribute("linethickness") ?? "") ? { text: `${at(0).text}; ${at(1).text}` } : fraction(at(0), at(1));
    case "msup": return scripts(at(0), undefined, at(1));
    case "msub": return scripts(at(0), at(1));
    case "msubsup": case "munderover": return scripts(at(0), at(1), at(2));
    // Each child is read once: reading one twice doubles the work at every level of a formula nested in itself.
    case "mover": { const mark = at(1); return /^[⏞︷]$/.test(mark.text) ? at(0) : over(at(0), mark.text); }
    case "munder": { const mark = at(1); return /^[⏟︸]$/.test(mark.text) ? at(0) : scripts(at(0), mark); }
    case "msqrt": return root(inside(el));
    case "mroot": return root(at(0), at(1).text);
    case "mfenced": {
      const between = [...(el.getAttribute("separators") ?? ",").replace(/\s/g, "")], parts = kids.map(part);
      return { text: (el.getAttribute("open") ?? "(") + parts.map((p, i) => p.text + (i < parts.length - 1 ? between[Math.min(i, between.length - 1)] ?? "" : "")).join("") + (el.getAttribute("close") ?? ")") };
    }
    case "mtable": return matrix(kids.map((r) => [...r.children].map(inside)));
    case "mmultiscripts": {
      const cut = kids.findIndex((k) => nameOf(k) === "mprescripts"), after = kids.slice(1, cut < 0 ? undefined : cut).map(part), before = cut < 0 ? [] : kids.slice(cut + 1).map(part);
      const every = (list: Part[], n: number) => row(list.filter((_, i) => i % 2 === n));
      return { text: small(every(before, 1), RAISED, "^") + small(every(before, 0), LOWERED, "_") + scripts(at(0), every(after, 0), every(after, 1)).text };
    }
    // Word
    case "t": return { text: words() };
    case "omathpara": return { text: own(el, "omath").map((m) => inside(m).text).join("; ") };
    case "f": return setting(el, "type") === "noBar" ? { text: `${named("num").text}; ${named("den").text}` } : fraction(named("num"), named("den"));
    case "ssup": return scripts(named("e"), undefined, named("sup"));
    case "ssub": return scripts(named("e"), named("sub"));
    case "ssubsup": return scripts(named("e"), named("sub"), named("sup"));
    case "spre": return { text: small(named("sup"), RAISED, "^") + small(named("sub"), LOWERED, "_") + named("e").text };
    case "rad": return root(named("e"), named("deg").text);
    case "d": return { text: (setting(el, "begchr") ?? "(") + own(el, "e").map((e) => inside(e).text.replace(/^\[(.*; .*)\]$/, "$1")).join(setting(el, "sepchr") || "|") + (setting(el, "endchr") ?? ")") };
    case "nary": return row([{ ...scripts({ text: setting(el, "chr") || "∫" }, named("sub"), named("sup")), is: "word" }, named("e")]);
    case "func": return { ...row([{ ...named("fname"), is: "word" }, named("e")]), is: "word" };
    case "limlow": return scripts(named("e"), named("lim"));
    case "limupp": return scripts(named("e"), undefined, named("lim"));
    case "acc": return over(named("e"), setting(el, "chr") || "^");
    case "bar": return setting(el, "pos") === "bot" ? named("e") : over(named("e"), "¯");
    case "phant": return setting(el, "show") === "0" ? { text: "" } : named("e");
    case "m": return matrix(own(el, "mr").map((r) => own(r, "e").map(inside)));
    case "eqarr": return { text: own(el, "e").map((e) => inside(e).text).join("; ") };
    default: return kids.length ? inside(el) : { text: "" };
  }
}

/** Past this a formula is no longer read or drawn: a page could nest one so far, or make one so long, that it stops the app. */
const DEEPEST = 50, MOST = 2000, LONGEST = 2000;

export function tooBig(el: Element): boolean {
  const left: [Element, number][] = [[el, 1]];
  let seen = 0;
  for (let next; (next = left.pop()); ) {
    const [at, depth] = next;
    if (depth > DEEPEST || ++seen > MOST) return true;
    // Word's settings for a part ("rPr") are many and are never read as parts.
    for (const child of at.children) if (!/pr$/.test(nameOf(child))) left.push([child, depth + 1]);
  }
  return false;
}

/** The letters of a formula that is too big to set out, a space between its parts, and only so many of them. */
function plain(el: Element): string {
  const left = [el], out: string[] = [];
  for (let at, length = 0; length <= LONGEST && (at = left.pop()); ) {
    if (/^annotation/.test(nameOf(at))) continue;
    if (at.children.length) { for (let i = at.children.length - 1; i >= 0; i--) left.push(at.children[i]); continue; }
    const words = (at.textContent ?? "").replace(/\s+/g, " ").trim();
    if (words) { out.push(words); length += words.length + 1; }
  }
  return clipped(out.join(" "));
}
const clipped = (s: string) => (s.length > LONGEST ? `${s.slice(0, LONGEST)}…` : s);

/** A formula as a line of text. What the page itself gives as its text (TeX, or an alternative text) comes first. */
export function formulaText(el: Element): string {
  const big = tooBig(el);
  const said = el.getAttribute("alttext") || (big ? "" : [...el.getElementsByTagName("*")].find((a) => nameOf(a) === "annotation" && /\btex\b/i.test(a.getAttribute("encoding") ?? ""))?.textContent) || el.getAttribute("data-latex");
  if (said?.trim()) return clipped(said.replace(/^\{\\displaystyle\s*(.*)\}$/s, "$1").trim());
  // A page may put plain words in a formula, without any marks.
  return flatFormula(el);
}

/** The same from the marks alone, for reading aloud: the page's own text for a formula is often TeX. */
export const flatFormula = (el: Element): string => (tooBig(el) ? plain(el) : (part(el).text || el.textContent || "").replace(/\s+/g, " ").trim());
