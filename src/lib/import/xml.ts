// Reading the XML and XHTML inside EPUB and Word files, also when it is a little broken.
import { escText } from "./blocks";
import { decodeText, namedEncoding } from "./decode";
import type { Zip } from "./zip";

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;

/**
 * XHTML as HTML. The HTML parser forgives much, but there <title/> or <a/> would swallow what comes after it. Each
 * pattern takes an unfinished opening with what follows it, and leaves it: one tried again at every opening inside
 * would take for ever on a file made of them.
 */
export const asHtml = (s: string): string => (/<\/title\s*>/i.test(s) ? s : s.replace(/<title\b[^>]*(>[^<]*)?/i, (all, closed) => (closed ? "" : all)))
  .replace(/<\?xml[^>]*>?/, (all) => (all.endsWith("?>") ? "" : all))
  .replace(/<!\[CDATA\[([\s\S]*?)(\]\]>|$)/g, (all, t: string, closed: string) => (closed ? escText(t) : all))
  .replace(/<([a-zA-Z][\w:.-]*)((?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/>/g, (all, tag: string, rest: string) => (VOID.test(tag) ? all : `<${tag}${rest}></${tag}>`))
  .replace(/<\/(?:br|hr|img)\s*>/gi, "");
export const parsePage = (s: string): Document => new DOMParser().parseFromString(asHtml(s), "text/html");

export function parseXml(s: string): Document {
  const doc = new DOMParser().parseFromString(s.replace(/^[\ufeff\s]+/, ""), "application/xml");
  return doc.getElementsByTagName("parsererror").length ? parsePage(s) : doc;
}

/** A name without its prefix, in small letters: "dc:title" and "title" are the same. */
export const plainName = (el: Element): string => el.tagName.replace(/^.*:/, "").toLowerCase();
/** Everything called `name` below an element. */
export const all = (root: Element | Document | null | undefined, name: string): Element[] => (root ? [...root.getElementsByTagName("*")].filter((e) => plainName(e) === name) : []);
/** The value of an attribute, whatever its prefix ("w:val" or "val"). */
export function attr(el: Element | null | undefined, name: string): string {
  for (const a of el?.attributes ?? []) if (a.name.replace(/^.*:/, "") === name) return a.value;
  return "";
}

/** The text of an entry, or "" when it isn't there. */
export async function textIn(zip: Zip, path: string): Promise<string> {
  if (!path || !zip.find(path)) return "";
  const b = await zip.bytes(path);
  return decodeText(b, namedEncoding(b));
}

const encode = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Where an address in `from` leads inside the archive, or null when it leads outside. */
export function resolve(from: string, href: string): { path: string; hash: string } | null {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href.trim())) return null;
  const [, rest, hash = ""] = /^([^#]*)(?:#(.*))?$/s.exec(href.trim())!;
  if (!rest) return { path: from, hash: decode(hash) };
  try { return { path: decode(new URL(rest, `http://file/${encode(from)}`).pathname.slice(1)), hash: decode(hash) }; } catch { return null; }
}

/** A title made from a file's name: "Emma_by_Jane-Austen.epub" → "Emma by Jane-Austen". */
export const titleFromName = (name: string): string => name.replace(/\.[a-z\d]{1,8}$/i, "").replace(/[_+]+|(?<=\S)\.(?=[^\s.]{2})/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
