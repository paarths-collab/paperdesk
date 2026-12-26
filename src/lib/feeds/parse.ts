// One reader for RSS 0.9x, 1.0 and 2.0, Atom 0.3 and 1.0 and JSON Feed 1.x. Everything comes out as one record.
// All HTML is cleaned with the same cleaner the article view uses.
import { sanitizeArticle } from "../extract/sanitize";
import { countWords, esc, textOfHtml } from "../extract/text";
import { baseAt, kid, kids, langAt, NS, parseXml, plain, resolve, textOf } from "./xml";

export interface FeedItem {
  /** What the item is known by inside its own feed. */
  key: string;
  link: string;
  title: string;
  authors: string[];
  published: number;
  updated: number;
  summary: string;
  html: string;
  /** The feed holds the whole text, not only a teaser. */
  full: boolean;
  words: number;
  picture: string;
  tags: string[];
  lang: string;
}

export interface ParsedFeed {
  title: string;
  siteUrl: string;
  /** Minutes the publisher suggests between checks (0 = no suggestion). */
  ttl: number;
  items: FeedItem[];
}

export const MOST_ITEMS = 100;
/** A lone description this long is the text itself (Buttondown sends the whole letter there). */
const FULL_FROM = 1500;
const SUMMARY_MAX = 240;

export class NotAFeed extends Error {
  constructor() { super("That isn’t a feed Paperdesk can read."); this.name = "NotAFeed"; }
}

/** A time from any of the usual forms; 0 when missing or unreadable, and never in the future. */
export function when(value: string, now = Date.now()): number {
  const v = value.trim();
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > 0 ? Math.min(t, now) : 0;
}

const shorten = (s: string, most = SUMMARY_MAX) => (s.length <= most ? s : s.slice(0, s.lastIndexOf(" ", most) || most).replace(/[.,;:]$/, "") + "…");
const paragraphs = (text: string) => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
const unique = (list: string[]) => [...new Map(list.map((x) => [x.toLowerCase(), x])).values()].filter(Boolean);

interface Raw {
  guid: string; link: string; title: string; authors: string[]; published: string; updated: string;
  /** The longest HTML the feed has, and the short one when there are both. */
  body: string; teaser: string; whole: boolean; base: string; picture: string; tags: string[]; lang: string;
}

function item(r: Raw, now: number): FeedItem {
  const base = r.base;
  const html = sanitizeArticle(r.body, base);
  const text = textOfHtml(html);
  const teaser = r.teaser ? textOfHtml(sanitizeArticle(r.teaser, base)) : "";
  const title = plain(r.title) || shorten(text.replace(/\s+/g, " "), 100) || r.link;
  return {
    key: r.guid || r.link || `${title}\n${text.slice(0, 500)}`,
    link: r.link, title, authors: unique(r.authors.map(plain)),
    published: when(r.published, now), updated: when(r.updated, now),
    summary: shorten((teaser || text).replace(/\s+/g, " ").trim()), html, full: r.whole || text.length > FULL_FROM, words: countWords(text),
    picture: r.picture, tags: unique(r.tags.map(plain)).slice(0, 8), lang: r.lang,
  };
}

/** Two items with the same id: the same entry twice (same link: the later one wins) or a careless feed (both stay). */
function distinct(items: FeedItem[]): FeedItem[] {
  const out = new Map<string, FeedItem>();
  for (const it of items) {
    let key = it.key;
    const same = out.get(key);
    if (same && same.link !== it.link) key = `${it.key}|${it.link}`;
    const held = out.get(key);
    if (!held || it.updated >= held.updated) out.set(key, { ...it, key });
  }
  return [...out.values()].slice(0, MOST_ITEMS);
}

function mediaPicture(el: Element, base: string): string {
  const all = Array.from(el.getElementsByTagName("*")).filter((c) => c.namespaceURI === NS.media || c.namespaceURI === NS.media.slice(0, -1));
  const pick = all.find((c) => c.localName === "thumbnail") ?? all.find((c) => c.localName === "content" && (c.getAttribute("medium") === "image" || /^image\//.test(c.getAttribute("type") ?? "")));
  const enclosure = Array.from(el.children).find((c) => c.localName === "enclosure" && /^image\//.test(c.getAttribute("type") ?? ""));
  return resolve((pick ?? enclosure)?.getAttribute("url"), base);
}

function rssFeed(root: Element, url: string, now: number): ParsedFeed {
  const one = root.localName === "RDF";
  const channel = kid(root, "channel", null, NS.rss1);
  if (!channel) throw new NotAFeed();
  const own = one ? [NS.rss1] : [null];
  const siteUrl = resolve(textOf(kid(channel, "link", ...own)), url);
  const lang = textOf(kid(channel, "language", ...own)) || textOf(kid(channel, "language", NS.dc));
  const author = textOf(kid(channel, "creator", NS.dc));
  const items = kids(one ? root : channel, "item", ...own).map((el) => {
    const t = (name: string, ...spaces: (string | null)[]) => textOf(kid(el, name, ...(spaces.length ? spaces : own)));
    const guidEl = kid(el, "guid", null);
    const guid = textOf(guidEl);
    const base = siteUrl || url;
    const atomLink = kids(el, "link", NS.atom).find((l) => (l.getAttribute("rel") ?? "alternate") === "alternate");
    const permalink = guid && guidEl?.getAttribute("isPermaLink") !== "false" && /^https?:/i.test(guid) ? guid : "";
    const link = resolve(textOf(Array.from(el.children).find((c) => c.localName === "origLink")) || t("link") || atomLink?.getAttribute("href") || permalink, base);
    const encoded = t("encoded", NS.content), description = t("description") || t("summary", NS.itunes);
    const creators = kids(el, "creator", NS.dc).map(textOf);
    const names = [t("author", NS.itunes), ...creators];
    const address = t("author");
    return item({
      guid, link, title: t("title"), authors: names.some(Boolean) ? names : [/\(([^()]+)\)/.exec(address)?.[1] ?? (address.includes("@") ? "" : address), author],
      published: t("date", NS.dc) || t("pubDate"), updated: t("updated", NS.atom),
      body: encoded || description, teaser: encoded ? description : "", whole: !!encoded, base: link || base,
      picture: mediaPicture(el, base), tags: kids(el, "category", ...own).map(textOf), lang,
    }, now);
  });
  return { title: plain(textOf(kid(channel, "title", ...own))), siteUrl, ttl: Number(textOf(kid(channel, "ttl", ...own))) || 0, items: distinct(items) };
}

/** An Atom text construct as HTML: plain text is escaped, XHTML loses its one wrapping div. */
function atomHtml(el: Element | undefined): string {
  if (!el) return "";
  const type = (el.getAttribute("type") ?? "text").toLowerCase();
  if (type === "xhtml" || type === "application/xhtml+xml") {
    const div = el.firstElementChild;
    if (!div) return "";
    return Array.from(div.childNodes).map((n) => new XMLSerializer().serializeToString(n)).join("");
  }
  if (type === "html" || type === "text/html") return el.textContent ?? "";
  if (type === "text" || type === "text/plain" || type.startsWith("text/")) return paragraphs(el.textContent ?? "");
  return ""; // Base64 and other kinds
}

function atomFeed(root: Element, url: string, now: number): ParsedFeed {
  const ns = root.namespaceURI === NS.atom03 ? NS.atom03 : NS.atom;
  const base = baseAt(root, url);
  const links = (el: Element) => kids(el, "link", ns);
  const page = (el: Element) => {
    const all = links(el).filter((l) => (l.getAttribute("rel") ?? "alternate") === "alternate");
    const best = all.find((l) => /html/.test(l.getAttribute("type") ?? "")) ?? all[0];
    return best ? resolve(best.getAttribute("href"), baseAt(best, base)) : "";
  };
  const names = (el: Element | undefined) => (el ? kids(el, "author", ns).map((a) => textOf(kid(a, "name", ns))).filter(Boolean) : []);
  const fromFeed = names(root);
  const items = kids(root, "entry", ns).map((el) => {
    const t = (name: string) => textOf(kid(el, name, ns));
    const content = kid(el, "content", ns);
    const full = content && !content.getAttribute("src") ? atomHtml(content) : "";
    const summary = atomHtml(kid(el, "summary", ns));
    const own = names(el), source = names(kid(el, "source", ns));
    const at = baseAt(content ?? el, base);
    return item({
      guid: t("id"), link: page(el), title: atomHtml(kid(el, "title", ns)), authors: own.length ? own : source.length ? source : fromFeed,
      published: t("published") || t("issued") || t("updated") || t("modified"), updated: t("updated") || t("modified"),
      body: full || summary, teaser: full ? summary : "", whole: !!full, base: at === url ? page(el) || url : at, picture: mediaPicture(el, at),
      tags: kids(el, "category", ns).map((c) => c.getAttribute("label") || c.getAttribute("term") || ""), lang: langAt(content ?? el),
    }, now);
  });
  return { title: plain(textOf(kid(root, "title", ns))), siteUrl: page(root), ttl: 0, items: distinct(items) };
}

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : []);

function jsonFeed(data: Json, url: string, now: number): ParsedFeed {
  if (!str(data.version).includes("jsonfeed.org") || !Array.isArray(data.items)) throw new NotAFeed();
  const siteUrl = resolve(str(data.home_page_url), url);
  const authorsOf = (x: Json) => (list(x.authors).length ? list(x.authors) : x.author ? list([x.author]) : []).map((a) => str(a.name));
  const fromFeed = authorsOf(data);
  const items = list(data.items).flatMap((x) => {
    const id = str(x.id).trim();
    if (!id) return []; // the specification says to leave it out
    const link = resolve(str(x.url) || str(x.external_url), siteUrl || url);
    const html = str(x.content_html), own = authorsOf(x);
    const body = html || paragraphs(str(x.content_text));
    const summary = str(x.summary);
    return [item({
      guid: id, link, title: str(x.title), authors: own.length ? own : fromFeed, published: str(x.date_published), updated: str(x.date_modified),
      body: body || paragraphs(summary), teaser: body ? paragraphs(summary) : "", whole: !!body, base: link || siteUrl || url,
      picture: resolve(str(x.image) || str(x.banner_image), link || url), tags: Array.isArray(x.tags) ? x.tags.map(str) : [], lang: str(x.language) || str(data.language),
    }, now)];
  });
  return { title: plain(str(data.title)), siteUrl, ttl: 0, items: distinct(items) };
}

/** Is this a feed? Decided by what is inside, not by what the server calls it. Throws NotAFeed. */
export function parseFeed(text: string, url: string, now = Date.now()): ParsedFeed {
  const start = text.replace(/^\uFEFF/, "").trimStart();
  if (start.startsWith("{")) {
    let data: unknown;
    try { data = JSON.parse(start); } catch { throw new NotAFeed(); }
    return jsonFeed(data as Json, url, now);
  }
  const root = parseXml(start)?.documentElement;
  if (root?.localName === "rss" || (root?.localName === "RDF" && root.namespaceURI === NS.rdf)) return rssFeed(root, url, now);
  if (root?.localName === "feed" && (root.namespaceURI === NS.atom || root.namespaceURI === NS.atom03)) return atomFeed(root, url, now);
  throw new NotAFeed();
}
