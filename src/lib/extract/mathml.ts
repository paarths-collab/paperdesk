// MathML that is safe to draw. A formula is built anew from a short list of elements and settings, so nothing else in
// it survives: no links, no scripts or handlers, no styles or pictures, and nothing from another language tucked into
// an "annotation-xml".

const NS = "http://www.w3.org/1998/Math/MathML";

/** Elements that hold words. They keep their words and nothing else. */
const TOKENS = new Set(["mi", "mn", "mo", "mtext", "ms"]);
const LAYOUT = new Set(["math", "mrow", "mfrac", "msqrt", "mroot", "msub", "msup", "msubsup", "munder", "mover", "munderover", "mmultiscripts", "mprescripts", "none", "mtable", "mtr", "mtd", "mstyle", "mpadded", "mphantom", "menclose", "merror", "mspace"]);
export const MATH_TAGS = [...TOKENS, ...LAYOUT];

/** How things are set out. Colours are left out: they could hide words, and wouldn't suit the page's own. */
export const MATH_ATTR = ["display", "alttext", "mathvariant", "displaystyle", "scriptlevel", "stretchy", "symmetric", "largeop", "movablelimits", "accent", "accentunder", "form", "fence", "separator", "lspace", "rspace", "minsize", "maxsize", "columnalign", "rowalign", "columnspan", "rowspan", "linethickness", "width", "height", "depth", "voffset", "notation"];

/** What an element of a formula becomes: usually itself, sometimes only what is in it, or nothing at all. */
function rebuild(el: Element, doc: Document): Node[] {
  const name = el.localName;
  if (name === "annotation" || name === "annotation-xml") return [];
  const kids = () => [...el.children].flatMap((c) => rebuild(c, doc));
  // Of several ways to write the same thing, the first is the one to show.
  if (name === "semantics" || name === "maction") return el.firstElementChild ? rebuild(el.firstElementChild, doc) : [];
  // An old way of writing brackets that browsers no longer draw.
  if (name === "mfenced") {
    const sign = (s: string) => { const o = doc.createElementNS(NS, "mo"); o.textContent = s; return o; };
    const between = [...(el.getAttribute("separators") ?? ",").replace(/\s/g, "")];
    const row = doc.createElementNS(NS, "mrow");
    row.append(sign(el.getAttribute("open") ?? "("), ...[...el.children].flatMap((c, i) => [...(i && between.length ? [sign(between[Math.min(i, between.length) - 1])] : []), ...rebuild(c, doc)]), sign(el.getAttribute("close") ?? ")"));
    return [row];
  }
  if (!TOKENS.has(name) && !LAYOUT.has(name)) return kids();
  const out = doc.createElementNS(NS, name);
  for (const a of MATH_ATTR) if (el.hasAttribute(a)) out.setAttribute(a, el.getAttribute(a)!);
  if (TOKENS.has(name)) out.textContent = (el.textContent ?? "").replace(/\s+/g, " ").trim() || (name === "mtext" ? el.textContent : "");
  else out.append(...kids());
  return [out];
}

/** The formula made safe, or null when nothing would be left to see. */
export function cleanMath(math: Element, doc: Document): Element | null {
  if (math.namespaceURI !== NS) return null;
  const [out] = rebuild(math, doc) as Element[];
  if (!out?.textContent?.trim()) return null;
  // Footnotes and "equation 3" lead here.
  if (math.id) out.setAttribute("id", math.id);
  return out;
}
