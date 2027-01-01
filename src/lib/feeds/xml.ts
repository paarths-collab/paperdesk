// XML as it is really found: named entities of HTML, a lone "&" and stray control characters are put right once
// before giving up. Namespaces are matched by their address, never by their prefix.

export const NS = {
  atom: "http://www.w3.org/2005/Atom",
  atom03: "http://purl.org/atom/ns#",
  content: "http://purl.org/rss/1.0/modules/content/",
  dc: "http://purl.org/dc/elements/1.1/",
  dcterms: "http://purl.org/dc/terms/",
  media: "http://search.yahoo.com/mrss/",
  itunes: "http://www.itunes.com/dtds/podcast-1.0.dtd",
  rss1: "http://purl.org/rss/1.0/",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  opds: "http://opds-spec.org/2010/catalog",
  opensearch: "http://a9.com/-/spec/opensearch/1.1/",
  thr: "http://purl.org/syndication/thread/1.0",
  xml: "http://www.w3.org/XML/1998/namespace",
  xhtml: "http://www.w3.org/1999/xhtml",
} as const;

const XML_OWN = new Set(["amp", "lt", "gt", "quot", "apos"]);
let box: HTMLTextAreaElement | null = null;

/** "&hellip;" and "&#8230;" as the letters they stand for. A textarea reads entities and runs nothing. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  box ??= document.createElement("textarea");
  box.innerHTML = s.replace(/</g, "&lt;");
  return box.value;
}

const BAD = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

const fix = (part: string): string => part.replace(/&(#\d+;|#x[0-9a-f]+;|[a-z][a-z0-9]*;)?/gi, (all, name: string | undefined) => {
  if (!name) return "&amp;";
  if (name.startsWith("#") || XML_OWN.has(name.slice(0, -1))) return all;
  const letter = decodeEntities(all);
  return letter === all ? "&amp;" + name : letter === "<" ? "&lt;" : letter === "&" ? "&amp;" : letter;
});

export function repair(text: string): string {
  // Inside CDATA everything is allowed as it is, so those stretches are left alone. Found one after the other: a
  // pattern for both ends would go through the rest again for every opening that is never closed.
  const clean = text.replace(BAD, "");
  let out = "", from = 0;
  for (;;) {
    const open = clean.indexOf("<![CDATA[", from), close = open < 0 ? -1 : clean.indexOf("]]>", open + 9);
    if (close < 0) return out + fix(clean.slice(from));
    out += fix(clean.slice(from, open)) + clean.slice(open, close + 3);
    from = close + 3;
  }
}

function parsed(text: string): Document | null {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

/** The document, or null when it is not XML even after one repair. */
export function parseXml(text: string): Document | null {
  const clean = text.replace(/^\uFEFF/, "").trimStart();
  return parsed(clean) ?? parsed(repair(clean));
}

export const kids = (el: Element, name: string, ...spaces: (string | null)[]): Element[] =>
  Array.from(el.children).filter((c) => c.localName === name && (spaces.length ? spaces : [null]).includes(c.namespaceURI));
export const kid = (el: Element, name: string, ...spaces: (string | null)[]): Element | undefined => kids(el, name, ...spaces)[0];
export const textOf = (el: Element | undefined): string => (el?.textContent ?? "").trim();

/** An address made whole against a base, or "" when it can't be. Only web addresses come through. */
export function resolve(href: string | null | undefined, base: string): string {
  const h = (href ?? "").trim();
  if (!h) return "";
  try {
    const u = new URL(h, base || undefined);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch { return ""; }
}

/** The base that holds at this element (xml:base on it or above it). */
export function baseAt(el: Element, fallback: string): string {
  const chain: string[] = [];
  for (let e: Element | null = el; e; e = e.parentElement) { const b = e.getAttributeNS(NS.xml, "base"); if (b) chain.unshift(b); }
  return chain.reduce((base, b) => resolve(b, base) || base, fallback);
}

export const langAt = (el: Element): string => {
  for (let e: Element | null = el; e; e = e.parentElement) { const l = e.getAttributeNS(NS.xml, "lang"); if (l) return l; }
  return "";
};

const PLAIN_MAX = 100_000;

/** Words that are meant to be plain text but arrive with entities (some twice over) and tags. */
export function plain(value: string): string {
  // No title or description needs more, and "[^<>]" keeps a run of "<" from being gone through for each of them.
  return decodeEntities(value.slice(0, PLAIN_MAX).replace(/<[^<>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
