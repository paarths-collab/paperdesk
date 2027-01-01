// Pasted articles and plain text.
import { languageOf } from "../import/language";
import { ReaderError, type ExtractResult } from "../types";
import { nameAfterBy } from "./byline";
import { removeHiddenLabels, unwrapSponsoredLinks } from "./clean";
import { revealImages } from "./images";
import { sanitizeArticle } from "./sanitize";
import { countWords, flat, isTitleLine, textOfHtml, textToHTML } from "./text";
import { hostOf, parseWebUrl } from "./url";

const web = (s: string | null | undefined) => /^(https?:)?\/\//i.test(s || "");

const BLOCKS = "p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,blockquote,pre,figure";

/** Replaces an element by what is in it. */
const unwrap = (el: Element) => el.replaceWith(...Array.from(el.childNodes));
/** Puts an element around what is in another one. */
function within(el: Element, tag: string): void {
  if (!flat(el.textContent)) return;
  const box = el.ownerDocument.createElement(tag);
  box.append(...Array.from(el.childNodes));
  el.append(box);
}

/** Word writes a list as paragraphs that begin with their own bullet or number. They become a list. */
function wordLists(doc: Document): void {
  const items = Array.from(doc.querySelectorAll("p")).filter((p) => /mso-list\s*:\s*(?!none|ignore)/i.test(p.getAttribute("style") || "") || /^\s*[·•§]\s{2,}/.test(p.textContent || ""));
  let list: Element | null = null;
  for (const p of items) {
    const sign = Array.from(p.querySelectorAll("[style]")).find((e) => /mso-list\s*:\s*ignore/i.test(e.getAttribute("style") || ""));
    const mark = flat(sign ? sign.textContent : p.textContent), tag = /^(\d{1,3}|[a-z]|[ivx]{2,4})[.)]/i.test(mark) ? "OL" : "UL";
    sign?.remove();
    const li = doc.createElement("li");
    li.append(...Array.from(p.childNodes));
    if (!sign) {
      const first = doc.createTreeWalker(li, NodeFilter.SHOW_TEXT).nextNode();
      if (first) first.nodeValue = (first.nodeValue || "").replace(/^\s*[·•§]\s*/, "");
    }
    if (!list || list.tagName !== tag || p.previousElementSibling !== list) {
      list = doc.createElement(tag);
      p.before(list);
    }
    list.append(li);
    p.remove();
  }
}

/** The next node on one side that has something in it, looking past other line breaks. */
function beside(node: Node, side: "previousSibling" | "nextSibling"): Element | null {
  let n = node[side];
  while (n && (n.nodeName === "BR" || n.nodeType === 8 || (n.nodeType === 3 && !n.nodeValue?.trim()))) n = n[side];
  return n?.nodeType === 1 ? (n as Element) : null;
}

/** What writing programs put on the clipboard says bold, slanted and "list" in ways that would otherwise be lost. */
function fromPrograms(doc: Document): void {
  // Google Docs wraps the whole text in a <b> that says it isn't bold.
  doc.querySelectorAll("b, strong").forEach((b) => { if (/font-weight\s*:\s*(normal|[1-5]00)\b/i.test(b.getAttribute("style") || "")) unwrap(b); });
  doc.querySelectorAll("span[style]").forEach((span) => {
    const style = span.getAttribute("style") || "";
    if (/font-style\s*:\s*italic/i.test(style) && !span.closest("em, i")) within(span, "em");
    if (/font-weight\s*:\s*(bold|[6-9]00)\b/i.test(style) && !span.closest("b, strong, h1, h2, h3, h4, h5, h6")) within(span, "strong");
  });
  wordLists(doc);
  // Line breaks right next to a paragraph only make holes. Next to loose words they are what keeps the lines apart.
  Array.from(doc.querySelectorAll("br"))
    .filter((br) => beside(br, "previousSibling")?.matches(BLOCKS) || beside(br, "nextSibling")?.matches(BLOCKS))
    .forEach((br) => br.remove());
}

/** Clipboard HTML with what the program meant written out, ready to be cleaned. */
export function tidyPasted(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  fromPrograms(doc);
  return doc.body.innerHTML;
}

/** The prototype's cleanPasted: reveal lazy images but keep a working web src, fix protocol-relative ones. */
export function cleanPasted(html: string, base = ""): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const was = new Map(Array.from(doc.querySelectorAll("img")).map((i) => [i, i.getAttribute("src")] as const));
  fromPrograms(doc);
  removeHiddenLabels(doc);
  unwrapSponsoredLinks(doc);
  revealImages(doc);
  doc.querySelectorAll("img").forEach((img) => {
    const before = was.get(img);
    if (!web(img.getAttribute("src")) && web(before)) img.setAttribute("src", before as string);
    if (/^\/\//.test(img.getAttribute("src") || "")) img.setAttribute("src", "https:" + img.getAttribute("src"));
  });
  return sanitizeArticle(doc.body.innerHTML, base);
}

/** The id that says a heading was only a short line of plain text. An id stays on it through cleaning and editing. */
const LINE = "plain-line";

/** Plain text as it goes into the Paste box: its headings are marked, so that they don't pass for a page's own. */
export const linesToPaste = (text: string): string => textToHTML(text).replace(/<h2>/g, `<h2 id="${LINE}">`);

const LEAVES = "h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,div,section,article,td,th,dt,dd,figcaption";
/** Words before a heading that still let it open the text: a section's name, who wrote it. */
const BEFORE_HEADING = 120;

/** The words of a block up to its first line break. */
function firstLine(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll("br").forEach((br) => br.replaceWith("\u2028"));
  return flat((copy.textContent || "").trim().split("\u2028")[0]);
}

/** The first sentence, not more than 80 signs of it and never half a word. */
function firstSentence(line: string): string {
  const one = line.split(/(?<=[.!?…।॥؟۔])\s+|(?<=[。！？])/u)[0];
  if (one.length <= 80) return one;
  const space = one.lastIndexOf(" ", 80);
  return one.slice(0, space > 20 ? space : 80).trim();
}

/** A sentence or a greeting: what stands before a title, a section's name or a byline, ends like neither. */
const SAYS = /[.!?,…।॥؟۔。！？，、][”"’)\]」』）]*$/;

/** A heading further down is the title only with little before it. A short line of plain text also comes as a heading
 *  (h2) and may be a sign-off ("Thanks", "Sam"), which would be taken out of a short message. So unless it is one of
 *  the page's own headings (`own`), nothing before it may be a sentence, and more has to follow it than leads up to
 *  it. */
function opens(blocks: Element[], at: number, own: Set<string>): boolean {
  const length = (some: Element[]) => flat(some.map((el) => el.textContent).join(" ")).length;
  const lead = blocks.slice(0, at), before = length(lead);
  if (!before) return true;
  if (before > BEFORE_HEADING) return false;
  return own.has(flat(blocks[at].textContent)) || (!lead.some((el) => SAYS.test(flat(el.textContent))) && length(blocks.slice(at + 1)) > before);
}

/** Title of a pasted text: its first heading; else a short first line (both are taken out); else its first sentence. */
function takeTitle(html: string, given?: string, own = new Set<string>()): { title: string; html: string } {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  let title = flat(given);
  if (!title) {
    const found = Array.from(doc.body.querySelectorAll(LEAVES)).filter((el) => !el.querySelector(LEAVES) && flat(el.textContent));
    const blocks = found.length ? found : [doc.body];
    const at = blocks.findIndex((el) => /^H[1-4]$/.test(el.tagName) && flat(el.textContent).length <= 200);
    if (at >= 0 && opens(blocks, at, own)) {
      title = flat(blocks[at].textContent);
      // A text of one line stays: without it there would be nothing to save.
      if (flat(doc.body.textContent) !== title) blocks[at].remove();
    } else {
      // "By Ann Writer" says who, not what.
      const first = blocks.find((el) => !nameAfterBy(flat(el.textContent))) ?? blocks[0];
      const line = firstLine(first), short = isTitleLine(line);
      title = short ? line : firstSentence(line);
      const rest = flat(doc.body.textContent).length > line.length;
      if (short && rest && /^(P|DIV)$/.test(first.tagName) && flat(first.textContent) === line && !first.querySelector("img")) first.remove();
    }
  }
  return { title: title || "Untitled", html: doc.body.innerHTML.trim() };
}

/** `said`: the language the page or program names, if any. */
function build(html: string, title: string, link: string, extractor: string, said = ""): ExtractResult {
  const text = textOfHtml(html);
  const words = countWords(text);
  if (!words) throw new ReaderError("no-article", "There’s no text to save. Paste an article first.");
  let url = "";
  if (link) {
    try { url = parseWebUrl(link).href; } catch { url = ""; }
  }
  const img = html.match(/<img[^>]+src="([^"]+)"/i)?.[1]?.replace(/&amp;/g, "&") || "";
  return {
    title, author: "", siteName: (url && hostOf(url)) || "Pasted", published: "", url, html, text, words,
    leadImage: /^https?:/i.test(img) ? img : "", previewOnly: false, extractor, notes: [], lang: languageOf(said, text) || undefined,
  };
}

/** A pasted article (clipboard HTML). `link` is where it came from, if the person typed one. */
export async function extractPasted(html: string, link?: string): Promise<ExtractResult> {
  let base = "";
  if (link) {
    try { base = parseWebUrl(link).href; } catch { base = ""; }
  }
  const clean = cleanPasted(html, base);
  // Read before cleaning, which makes every h1 an h2 and renames the mark of plain text.
  const headings = new DOMParser().parseFromString(html, "text/html").querySelectorAll(`h1, h2:not([id$="${LINE}"]), h3, h4`);
  const t = takeTitle(clean, undefined, new Set(Array.from(headings, (h) => flat(h.textContent))));
  const said = /<(?:html|body)\b[^>]*\slang\s*=\s*["']?([\w-]+)/i.exec(html)?.[1];
  return build(t.html.replace(new RegExp(` id="rd-${LINE}"`, "g"), ""), t.title, link || "", "paste", said);
}

/** Plain text (typed or pasted) → a result. */
export function textToResult(text: string, title?: string): ExtractResult {
  const t = takeTitle(sanitizeArticle(textToHTML(text)), title);
  return build(t.html, t.title, "", "paste");
}
