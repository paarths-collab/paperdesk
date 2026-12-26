// One reader for book catalogues: OPDS 1.2 (Atom) and 2.0 (JSON), one record for both. What an entry is gets
// decided by its links, not by the kind the catalogue declares. Real catalogues break the rules in small ways,
// which are accepted here.
import { baseAt, kid, kids, langAt, NS, parseXml, plain, resolve, textOf } from "../feeds/xml";

export type GetKind = "open" | "general" | "borrow" | "buy" | "sample" | "subscribe";
export interface Get { href: string; type: string; kind: GetKind; title: string; length: number }

export interface Entry {
  type: "folder" | "book";
  id: string;
  title: string;
  authors: string[];
  summary: string;
  language: string;
  rights: string;
  /** A picture: an address or a "data:" one. */
  cover: string;
  /** Where a folder leads, or where a book's full record is. */
  href: string;
  /** The book's page on their site, for people. */
  page: string;
  gets: Get[];
  /** The address of the catalogue this came from, set once it has been asked. */
  at?: string;
}

export interface Facet { group: string; title: string; href: string; active: boolean; count: number }
export type Search = { kind: "file" | "template"; href: string } | null;
export interface Catalogue { title: string; entries: Entry[]; next: string; search: Search; facets: Facet[] }

export class NotACatalogue extends Error {
  constructor() { super("That isn’t a book catalogue Paperdesk can read."); this.name = "NotACatalogue"; }
}

const ACQ = "http://opds-spec.org/acquisition";
const KINDS: Record<string, GetKind> = {
  [ACQ]: "general", [`${ACQ}/open-access`]: "open", [`${ACQ}/borrow`]: "borrow", [`${ACQ}/buy`]: "buy", [`${ACQ}/sample`]: "sample", [`${ACQ}/subscribe`]: "subscribe",
  acquisition: "general", download: "open", borrow: "borrow", buy: "buy", preview: "sample", subscribe: "subscribe",
};
const getKind = (rel: string): GetKind | undefined => KINDS[rel];
const isCatalogueType = (type: string) => /opds|atom\+xml/.test(type) && !/type=entry/.test(type);
/** Gutenberg's lists call each book a folder ("subsection") that leads to the book's own page. */
const GUTENBERG_BOOK = /^https?:\/\/(?:www\.)?gutenberg\.org\/ebooks\/(\d+)\.opds$/;
const GUTENBERG_SEARCH = "https://www.gutenberg.org/ebooks/search.opds/?query={searchTerms}";

const blank = (type: Entry["type"]): Entry => ({ type, id: "", title: "", authors: [], summary: "", language: "", rights: "", cover: "", href: "", page: "", gets: [] });
const picture = (href: string | null | undefined, base: string) => (href?.startsWith("data:image/") ? href : resolve(href, base));
/** A language as a two-letter code where the catalogue gives three. */
const THREE: Record<string, string> = { eng: "en", hin: "hi", fre: "fr", fra: "fr", ger: "de", deu: "de", spa: "es", ita: "it" };
const code = (l: string) => THREE[l.toLowerCase()] ?? l;

/** A long description is cut between words. */
const short = (s: string) => (s.length <= 1200 ? s : `${s.slice(0, s.lastIndexOf(" ", 1200))}…`);

// ── OPDS 1.2 ──

function atomEntry(el: Element, url: string): Entry | null {
  const base = baseAt(el, url);
  const links = kids(el, "link", NS.atom).map((l) => ({ el: l, rel: l.getAttribute("rel") ?? "alternate", type: l.getAttribute("type") ?? "", href: resolve(l.getAttribute("href"), base), raw: l.getAttribute("href") ?? "" }));
  const e = blank("folder");
  e.id = textOf(kid(el, "id", NS.atom));
  e.title = plain(textOf(kid(el, "title", NS.atom)));
  e.authors = kids(el, "author", NS.atom).map((a) => plain(textOf(kid(a, "name", NS.atom)))).filter(Boolean);
  const content = kid(el, "summary", NS.atom) ?? kid(el, "content", NS.atom);
  const paragraphs = Array.from(content?.getElementsByTagName("p") ?? []).map((p) => plain(p.textContent ?? "")).filter(Boolean);
  // Gutenberg's list of one book says which of its two files it is about, which would mislead here.
  e.summary = short((content?.getAttribute("type") !== "html" && paragraphs.join("\n\n") || plain(textOf(content))).replace(/^This edition (had all images removed|has images)\.\s*/, ""));
  e.language = code(textOf(kid(el, "language", NS.dcterms, NS.dc)) || langAt(el));
  e.rights = plain(textOf(kid(el, "rights", NS.atom)));
  const cover = links.find((l) => l.rel === "http://opds-spec.org/image") ?? links.find((l) => /opds-spec\.org\/(image\/)?thumbnail|opds-spec\.org\/image/.test(l.rel));
  const thumb = links.find((l) => /opds-spec\.org\/(image\/)?thumbnail/.test(l.rel));
  const media = Array.from(el.getElementsByTagName("*")).find((c) => c.localName === "thumbnail" && c.namespaceURI?.startsWith("http://search.yahoo.com/mrss"));
  e.cover = picture((thumb ?? cover)?.raw || media?.getAttribute("url"), base);
  e.page = links.find((l) => l.rel === "alternate" && /html/.test(l.type))?.href ?? "";
  for (const l of links) {
    // Standard Ebooks' open list gives the books as enclosures.
    const kind = getKind(l.rel) ?? (l.rel === "enclosure" && /epub|pdf/.test(l.type) ? "open" : undefined);
    if (kind && l.href) e.gets.push({ href: l.href, type: l.type, kind, title: l.el.getAttribute("title") ?? "", length: Number(l.el.getAttribute("length")) || 0 });
  }
  if (e.gets.length) return { ...e, type: "book" };
  const detail = links.find((l) => l.rel === "alternate" && /type=entry/.test(l.type));
  if (detail) return { ...e, type: "book", href: detail.href };
  const into = links.find((l) => isCatalogueType(l.type) && !/^(self|start|up|search)$/.test(l.rel) && l.rel !== "related" && l.href);
  if (!into) return null;
  const gutenberg = GUTENBERG_BOOK.exec(into.href);
  if (gutenberg) return { ...e, type: "book", href: into.href, page: `https://www.gutenberg.org/ebooks/${gutenberg[1]}`, authors: e.authors.length ? e.authors : e.summary && !/^\d[\d,]* downloads$/.test(e.summary) ? [e.summary] : [], summary: "" };
  return { ...e, href: into.href };
}

/** Two entries for one book (Gutenberg: with and without pictures) become one with both files. */
function together(entries: Entry[]): Entry[] {
  const out: Entry[] = [];
  const books = new Map<string, Entry>();
  for (const e of entries) {
    const key = e.type === "book" && e.gets.length ? `${e.title}\n${e.authors.join()}\n${/^urn:gutenberg:(\d+):/.exec(e.id)?.[1] ?? e.id}` : "";
    const same = key ? books.get(key) : undefined;
    if (!same) { out.push(e); if (key) books.set(key, e); continue; }
    same.gets.push(...e.gets.filter((g) => !same.gets.some((h) => h.href === g.href)));
    same.cover ||= e.cover;
  }
  return out;
}

function atom(root: Element, url: string): Catalogue {
  const base = baseAt(root, url);
  const links = kids(root, "link", NS.atom);
  const rel = (name: string) => links.filter((l) => l.getAttribute("rel") === name);
  const file = rel("search").find((l) => /opensearchdescription/.test(l.getAttribute("type") ?? ""));
  const template = rel("search").find((l) => (l.getAttribute("href") ?? "").includes("{searchTerms}"));
  const at = (l: Element) => resolve(l.getAttribute("href"), base);
  // A template's braces must survive being made into a whole address.
  const whole = (l: Element) => at(l).replace(/%7B/gi, "{").replace(/%7D/gi, "}");
  const gutenberg = /^https?:\/\/(www\.)?gutenberg\.org\//.test(url);
  const entries = root.localName === "entry" ? [root] : kids(root, "entry", NS.atom);
  return {
    title: plain(textOf(kid(root, "title", NS.atom))),
    entries: together(entries.flatMap((el) => atomEntry(el, base) ?? [])),
    next: rel("next").map(at)[0] ?? "",
    // Gutenberg's search description is missing, so its pattern is built in.
    search: template ? { kind: "template", href: whole(template) } : gutenberg ? { kind: "template", href: GUTENBERG_SEARCH } : file ? { kind: "file", href: at(file) } : null,
    facets: rel("http://opds-spec.org/facet").map((l) => ({
      group: l.getAttributeNS(NS.opds, "facetGroup") ?? "", title: l.getAttribute("title") ?? "", href: at(l),
      active: l.getAttributeNS(NS.opds, "activeFacet") === "true", count: Number(l.getAttributeNS(NS.thr, "count")) || 0,
    })),
  };
}

/** The address to search at, from an OpenSearch description file. */
export function openSearchTemplate(xml: string, url: string): string {
  const root = parseXml(xml)?.documentElement;
  const urls = Array.from(root?.getElementsByTagName("*") ?? []).filter((c) => c.localName === "Url" && /atom|opds/.test(c.getAttribute("type") ?? ""));
  const best = urls.find((u) => /opds/.test(u.getAttribute("type") ?? "")) ?? urls[0];
  const template = best?.getAttribute("template");
  if (!template) return "";
  return resolve(template, url).replace(/%7B/gi, "{").replace(/%7D/gi, "}");
}

/** A search template (OpenSearch "{searchTerms}" or OPDS 2.0 "{?query,…}") with the words put in. */
export function fillSearch(template: string, words: string, extra: Record<string, string> = {}): string {
  const q = encodeURIComponent(words);
  const values: Record<string, string> = { searchTerms: words, query: words, ...extra };
  return template
    // "[^{}]": a run of "{" that is never closed is not gone through once for each of them.
    .replace(/\{([?&])([^{}]+)\}/g, (_all, lead: string, names: string) => {
      const pairs = names.split(",").filter((n) => values[n] !== undefined).map((n) => `${n}=${encodeURIComponent(values[n])}`);
      return pairs.length ? lead + pairs.join("&") : "";
    })
    .replace(/\{searchTerms\??\}/g, q)
    .replace(/\{(?:startIndex|startPage)\??\}/g, "1")
    .replace(/\{count\??\}/g, "25")
    .replace(/\{(?:inputEncoding|outputEncoding)\??\}/g, "UTF-8")
    .replace(/\{language\??\}/g, "*")
    .replace(/\{[^{}]*\?\}/g, "");
}

// ── OPDS 2.0 ──

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : []);
const many = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);
const rels = (link: Json) => many(link.rel).map(str);
/** "properties" is meant to be an object, and is sometimes a list of them. */
const props = (link: Json): Json => Object.assign({}, ...many(link.properties).filter((p) => !!p && typeof p === "object"));
const names = (v: unknown): string[] => many(v).map((a) => (typeof a === "string" ? a : str((a as Json)?.name))).filter(Boolean);

function publication(p: Json, url: string): Entry {
  const m = (p.metadata ?? {}) as Json;
  const e = blank("book");
  e.id = str(m.identifier);
  e.title = plain(str(m.title));
  e.authors = names(m.author).map(plain);
  e.summary = short(plain(str(m.description)));
  e.language = code(str(many(m.language)[0]));
  e.rights = plain(str(m.rights));
  let free = false, lent = false;
  for (const l of objects(p.links)) {
    const href = resolve(str(l.href), url), type = str(l.type);
    if (!href) continue;
    const kind = rels(l).map(getKind).find(Boolean);
    if (kind) {
      const offer = ((props(l).indirectAcquisition ?? []) as Json[])[0];
      e.gets.push({ href, type: type || str(offer?.type), kind, title: str(l.title), length: Number(l.length ?? l.size) || 0 });
    } else if (/opds-publication\+json/.test(type) && (rels(l).includes("alternate") || rels(l).includes("self"))) {
      // Open Library's search results have no file link, only records to follow: one for each edition, and the
      // free one is wanted before the one that is lent.
      const offered = getKind(str((((props(l).edition as Json | undefined)?.offer ?? {}) as Json).rel));
      if (offered === "open" && !free) { e.href = href; free = true; }
      else if (offered === "borrow") lent = true;
      else if (!free && (rels(l).includes("alternate") || !e.href)) e.href = href;
    } else if (type === "text/html" && (rels(l).includes("alternate") || rels(l).includes("self"))) e.page = href;
  }
  if (lent && !free) e.gets.push({ href: "", type: "", kind: "borrow", title: "", length: 0 });
  const images = objects(p.images).sort((a, b) => Number(a.width || 0) - Number(b.width || 0));
  e.cover = picture(str((images.find((i) => Number(i.width || 0) >= 200) ?? images.at(-1))?.href), url);
  // A web reader is the only "file" of some books: their page.
  e.page ||= e.gets.find((g) => g.type === "text/html")?.href ?? "";
  return e;
}

function folder(link: Json, url: string): Entry | null {
  const href = resolve(str(link.href), url);
  return href && str(link.title) ? { ...blank("folder"), id: href, title: plain(str(link.title)), href } : null;
}

function json(data: Json, url: string): Catalogue {
  const meta = (data.metadata ?? {}) as Json;
  const links = objects(data.links);
  // A single book's record.
  if (!data.publications && !data.navigation && !data.groups) {
    if (!links.some((l) => rels(l).some((r) => getKind(r))) && !data.images) throw new NotACatalogue();
    return { title: str(meta.title), entries: [publication(data, url)], next: "", search: null, facets: [] };
  }
  const entries: Entry[] = [];
  const add = (part: Json) => {
    entries.push(...objects(part.navigation).flatMap((l) => folder(l, url) ?? []));
  };
  const books = (part: Json) => entries.push(...objects(part.publications).map((p) => publication(p, url)));
  add(data);
  for (const g of objects(data.groups)) {
    // A group becomes one line that leads to all of it, then what it shows.
    const more = objects(g.links).find((l) => rels(l).includes("self"));
    const title = str((g.metadata as Json | undefined)?.title);
    if (more && title) entries.push(...[folder({ ...more, title }, url)].filter((x): x is Entry => !!x));
    else { add(g); books(g); }
  }
  books(data);
  for (const g of objects(data.groups)) if (objects(g.links).some((l) => rels(l).includes("self"))) books(g);
  const search = links.find((l) => rels(l).includes("search"));
  const href = search ? str(search.href) : "";
  const template = href.includes("{") ? resolve(href, url).replace(/%7B/gi, "{").replace(/%7D/gi, "}") : "";
  return {
    title: str(meta.title), entries,
    next: resolve(str(links.find((l) => rels(l).includes("next"))?.href), url),
    search: template ? { kind: "template", href: template } : href ? { kind: "file", href: resolve(href, url) } : null,
    facets: objects(data.facets).flatMap((f) => objects(f.links).map((l) => ({
      group: str((f.metadata as Json | undefined)?.title), title: str(l.title), href: resolve(str(l.href), url),
      active: rels(l).includes("self") || !!props(l).active, count: Number(props(l).numberOfItems) || 0,
    }))),
  };
}

export function parseCatalogue(text: string, url: string): Catalogue {
  const start = text.replace(/^\uFEFF/, "").trimStart();
  if (start.startsWith("{")) {
    let data: unknown;
    try { data = JSON.parse(start); } catch { throw new NotACatalogue(); }
    return json(data as Json, url);
  }
  const root = parseXml(start)?.documentElement;
  if (root && root.namespaceURI === NS.atom && (root.localName === "feed" || root.localName === "entry")) return atom(root, url);
  throw new NotACatalogue();
}

// ── Getting a book ──

const rank = (g: Get) => (/epub/.test(g.type) && !/kepub/.test(g.type) ? 0 : /pdf/.test(g.type) ? 1 : 9);
const noPictures = (g: Get) => /noimages/.test(g.href) || /no images/i.test(g.title);

/** The file to bring in (EPUB before PDF), the smaller one without pictures when there is one, and what else is offered. */
export function choose(entry: Entry): { file?: Get; plain?: Get; elsewhere?: Get } {
  const free = entry.gets.filter((g) => (g.kind === "open" || g.kind === "general") && g.href && rank(g) < 9);
  const best = free.filter((g) => !noPictures(g)).sort((a, b) => rank(a) - rank(b) || Number(/advanced|azw/i.test(a.title)) - Number(/advanced|azw/i.test(b.title)))[0];
  const small = free.filter((g) => noPictures(g) && rank(g) === 0)[0];
  return { file: best ?? small, plain: best && small && rank(best) === 0 ? small : undefined, elsewhere: entry.gets.find((g) => g.kind === "borrow" || g.kind === "buy" || g.kind === "subscribe") };
}
