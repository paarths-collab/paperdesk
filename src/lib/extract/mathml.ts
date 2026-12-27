// MathML that is safe to draw. A formula is built anew from a short list of elements and settings, so nothing else in
// it survives: no links, no scripts or handlers, no styles or pictures, and nothing from another language tucked into
// an "annotation-xml".

import { tooBig } from "./formula";

const NS = "http://www.w3.org/1998/Math/MathML";

/** Elements that hold words. They keep their words and nothing else. */
const TOKENS = new Set(["mi", "mn", "mo", "mtext", "ms"]);
const LAYOUT = new Set(["math", "mrow", "mfrac", "msqrt", "mroot", "msub", "msup", "msubsup", "munder", "mover", "munderover", "mmultiscripts", "mprescripts", "none", "mtable", "mtr", "mtd", "mstyle", "mpadded", "mphantom", "menclose", "merror", "mspace"]);
export const MATH_TAGS = [...TOKENS, ...LAYOUT];

/** How things are set out. Colours are left out: they could hide words, and wouldn't suit the page's own. */
export const MATH_ATTR = ["display", "alttext", "mathvariant", "displaystyle", "scriptlevel", "stretchy", "symmetric", "largeop", "movablelimits", "accent", "accentunder", "form", "fence", "separator", "lspace", "rspace", "minsize", "maxsize", "columnalign", "rowalign", "columnspan", "rowspan", "linethickness", "width", "height", "depth", "notation"];

// A formula must stay in its own place: sizes are a few letters at the most and never below nothing, or it could be
// drawn over the words around it.
const LENGTHS = new Set(["lspace", "rspace", "minsize", "maxsize", "linethickness", "width", "height", "depth"]);
const MOST: Record<string, number> = { "": 4, em: 4, ex: 8, px: 64, pt: 48, "%": 400 };
const NAMED = /^(?:(?:veryvery|very)?(?:thin|thick)mathspace|mediummathspace|thin|medium|thick|infinity)$/;

/** May this setting stay, on this element? `grown` says that something around it is already set larger. */
function fits(el: string, name: string, value: string, grown: boolean): boolean {
  // Cut down to nothing, or moved, a "padded" part lies on top of its neighbours.
  if (el === "mpadded" && (name === "width" || name === "height" || name === "depth")) return false;
  if (name === "scriptlevel") return /^\+?[0-3]$/.test(value) || (!grown && value === "-1");
  if (!LENGTHS.has(name)) return true;
  const size = /^\+?(\d*\.?\d+)(em|ex|px|pt|%|)$/.exec(value.trim());
  return size ? Number(size[1]) <= MOST[size[2]] : NAMED.test(value.trim()) && value.trim() !== "infinity";
}

/** What an element of a formula becomes: usually itself, sometimes only what is in it, or nothing at all. */
function rebuild(el: Element, doc: Document, grown = false): Node[] {
  const name = el.localName;
  if (name === "annotation" || name === "annotation-xml") return [];
  const larger = grown || el.getAttribute("scriptlevel") === "-1";
  const kids = () => [...el.children].flatMap((c) => rebuild(c, doc, larger));
  // Of several ways to write the same thing, the first is the one to show.
  if (name === "semantics" || name === "maction") return el.firstElementChild ? rebuild(el.firstElementChild, doc, grown) : [];
  // An old way of writing brackets that browsers no longer draw.
  if (name === "mfenced") {
    const sign = (s: string) => { const o = doc.createElementNS(NS, "mo"); o.textContent = s; return o; };
    const between = [...(el.getAttribute("separators") ?? ",").replace(/\s/g, "")];
    const row = doc.createElementNS(NS, "mrow");
    row.append(sign(el.getAttribute("open") ?? "("), ...[...el.children].flatMap((c, i) => [...(i && between.length ? [sign(between[Math.min(i, between.length) - 1])] : []), ...rebuild(c, doc, grown)]), sign(el.getAttribute("close") ?? ")"));
    return [row];
  }
  if (!TOKENS.has(name) && !LAYOUT.has(name)) return kids();
  const out = doc.createElementNS(NS, name);
  for (const a of MATH_ATTR) if (el.hasAttribute(a) && fits(name, a, el.getAttribute(a)!, grown)) out.setAttribute(a, el.getAttribute(a)!);
  // A no-break space is meant: only what the HTML source puts between words is tidied away.
  if (TOKENS.has(name)) out.textContent = (el.textContent ?? "").replace(/[ \t\r\n\f]+/g, " ").replace(/^ | $/g, "") || (name === "mtext" ? el.textContent : "");
  else out.append(...kids());
  return [out];
}

/** The formula made safe, or null when nothing would be left to see. */
export function cleanMath(math: Element, doc: Document): Element | null {
  if (math.namespaceURI !== NS || tooBig(math)) return null;
  const [out] = rebuild(math, doc) as Element[];
  if (!out?.textContent?.trim()) return null;
  // All of it in one row: then the formula can be put in a box of its own that scrolls (reader/text.css).
  if (out.children.length > 1) {
    const row = doc.createElementNS(NS, "mrow");
    row.append(...out.childNodes);
    out.append(row);
  }
  // Footnotes and "equation 3" lead here.
  if (math.id) out.setAttribute("id", math.id);
  return out;
}
