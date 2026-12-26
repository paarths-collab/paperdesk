// Pasted articles and plain text.
import { ReaderError, type ExtractResult } from "../types";
import { removeHiddenLabels, unwrapSponsoredLinks } from "./clean";
import { revealImages } from "./images";
import { languageOf } from "../import/language";
import { sanitizeArticle } from "./sanitize";
import { countWords, flat, textOfHtml, textToHTML } from "./text";
import { hostOf, parseWebUrl } from "./url";

const web = (s: string | null | undefined) => /^(https?:)?\/\//i.test(s || "");

/** The prototype's cleanPasted: reveal lazy images but keep a working web src, fix protocol-relative ones. */
export function cleanPasted(html: string, base = ""): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const was = new Map(Array.from(doc.querySelectorAll("img")).map((i) => [i, i.getAttribute("src")] as const));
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

/** Title from the first heading when it opens the text (it is taken out), else the first sentence. */
function takeTitle(html: string, given?: string): { title: string; html: string } {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  let title = flat(given);
  if (!title) {
    const first = doc.body.firstElementChild;
    if (first && /^H[1-4]$/.test(first.tagName) && flat(first.textContent).length <= 200) {
      title = flat(first.textContent);
      first.remove();
    }
  }
  if (!title) title = (flat(doc.body.textContent).split(/(?<=[.!?。！？])\s/)[0] || "").slice(0, 80).trim();
  return { title: title || "Untitled", html: doc.body.innerHTML.trim() };
}

/** `said` is the language the copied page names, if any. */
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
  const t = takeTitle(clean);
  return build(t.html, t.title, link || "", "paste", /<html\b[^>]*\slang\s*=\s*["']?([\w-]+)/i.exec(html.slice(0, 2000))?.[1]);
}

/** Plain text (typed or pasted) → a result. */
export function textToResult(text: string, title?: string): ExtractResult {
  const t = takeTitle(sanitizeArticle(textToHTML(text)), title);
  return build(t.html, t.title, "", "paste");
}
