// What an EPUB says about itself: its title and author, the order of its files, its contents list and its cover.
import { flat, normalizeDate, textOfHtml } from "../extract/text";
import { fold } from "../search";
import { ReaderError } from "../types";
import { all, attr, parsePage, parseXml, resolve, textIn } from "./xml";
import { damaged, type Zip } from "./zip";

/** One line of the contents. `depth` is 0 for chapters, more for what is nested under them. */
export interface Entry { title: string; path: string; hash: string; depth: number }

export interface Book {
  title: string; author: string; lang: string; published: string; publisher: string; summary: string; tags: string[]; fiction: boolean;
  /** Everyone named in it: writers, translators, artists. */
  people: string;
  /** Its number at Project Gutenberg, if it comes from there. */
  gutenberg: string;
  /** The files to read, in order. */
  files: string[];
  /** The file that is the book's own contents page, if there is one among them. */
  contentsPage: string;
  contents: Entry[];
  /** The cover picture. */
  cover: string;
  styles: string[];
  /** How many parts of the reading order have no file in the book. */
  missing: number;
}

const FONT_ONLY = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/i;

/** Copy-protected books are left alone. Fonts are often scrambled too, but that locks nothing. */
export async function checkLock(zip: Zip): Promise<void> {
  const list = all(parseXml(await textIn(zip, "META-INF/encryption.xml")), "encrypteddata");
  const scrambled = list.filter((e) => !FONT_ONLY.test(attr(all(e, "encryptionmethod")[0], "Algorithm")) && !/\.(ttf|otf|ttc|woff2?|dfont)$/i.test(attr(all(e, "cipherreference")[0], "URI")));
  const rights = await textIn(zip, "META-INF/rights.xml"), adobe = /adobe\.com\/adept/i.test(rights), kobo = /<kdrm\b/i.test(rights);
  const apple = !!zip.find("META-INF/sinf.xml"), lcp = !!zip.find("META-INF/license.lcpl");
  if (!scrambled.length && !adobe && !kobo && !apple && !lcp) return;
  const where = apple ? "Apple Books" : kobo ? "the Kobo app" : adobe ? "the shop’s own app or Adobe Digital Editions" : lcp ? "the app your library or shop names" : "the shop’s own app";
  throw new ReaderError("not-html", `This book is copy-protected. The shop it comes from doesn’t allow other apps to open it, so please read it in ${where}. Highlights and notes you make there can still come to Paperdesk later.`);
}

/** Tidy text, without the invisible marks some shops leave in it. */
const tidy = (s: string | null | undefined) => flat((s ?? "").replace(/[\u00ad\u200b\u2060\ufeff]/g, ""));
/** Names as people write them: "Austen, Jane" → "Jane Austen". */
const nameOf = (s: string) => tidy(s).replace(/^(\p{Lu}[\p{L}'’-]+), (?!(?:jr|sr|ph\.?d|m\.?d|esq|i{2,3}|iv)\b)(\p{Lu}[\p{L}.'’ -]*)$/iu, "$2 $1");

function authorOf(meta: Element, about: (id: string, property: string) => string): string {
  const names = all(meta, "creator").filter((c) => {
    const role = attr(c, "role") || about(attr(c, "id"), "role");
    return !role || role === "aut";
  }).map((c) => nameOf(c.textContent ?? "")).filter((n) => n && !/^(unknown|anonymous author|n\/?a)$/i.test(n));
  const each = [...new Set(names)];
  return each.length > 4 ? `${each.slice(0, 3).join(", ")} and others` : each.join(", ");
}

/** The description, often HTML inside XML, as at most a few sentences. */
export function shorten(text: string, most = 400): string {
  const t = tidy(/<\/?[a-z][^>]*>/i.test(text) ? textOfHtml(text) : text);
  if (t.length <= most) return t;
  const cut = t.slice(0, most), end = Math.max(...[...cut.matchAll(/[.!?…।]["”’»)]*(?=\s)/g)].map((m) => m.index + m[0].length), 0);
  return end > most / 3 ? cut.slice(0, end) : `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:–—-]$/, "")}…`;
}

/** "FICTION / Classics", "England -- Social life" and "Holmes, Sherlock (Fictitious character)" → short tags. */
export function tagsFrom(subjects: string[]): string[] {
  const parts = subjects.flatMap((s) => s.split(/\s+--\s+|\s*[/>;]\s*/)).map((s) => {
    const [last, first] = tidy(s).toLowerCase().replace(/\s*\([^)]*\)/g, "").replace(/[.,]+$/, "").split(/,\s+/);
    return first && /\(fictitious/i.test(s) ? `${first} ${last}` : last;
  });
  return [...new Set(parts)].filter((s) => s.length > 2 && s.length < 32 && !/^(general|fiction|ebooks?|books?|unknown|other|etc)$|\d{4}|[_:]/.test(s)).slice(0, 5);
}

async function contentsOf(zip: Zip, nav: string, ncx: string): Promise<Entry[]> {
  const out: Entry[] = [];
  const add = (label: string | null | undefined, target: { path: string; hash: string } | null, depth: number) => {
    const title = tidy(label), path = target ? zip.find(target.path) : "";
    if (title && path && target) out.push({ title, path, hash: target.hash, depth });
  };
  if (nav) {
    const doc = parsePage(await textIn(zip, nav)), lists = [...doc.querySelectorAll("nav")], list = lists.find((n) => /\btoc\b/.test(n.getAttribute("epub:type") ?? "")) ?? lists[0];
    const read = (ol: Element, depth: number) => {
      for (const li of ol.children) {
        const sub = [...li.children].find((c) => /^[OU]L$/.test(c.tagName)), own = [...li.querySelectorAll("a[href]")].find((a) => !sub?.contains(a));
        // A heading without a link stands for where its first entry is.
        const label = own ?? [...li.children].find((c) => c !== sub), to = own ?? sub?.querySelector("a[href]");
        add(label?.textContent, to ? resolve(nav, to.getAttribute("href")!) : null, depth);
        if (sub) read(sub, depth + 1);
      }
    };
    const top = list?.querySelector("ol, ul");
    if (top) read(top, 0);
  }
  if (out.length || !ncx) return out;
  const read = (points: Element[], depth: number) => {
    for (const p of points) {
      const kids = [...p.children], label = all(kids.find((k) => /navlabel$/i.test(k.tagName)), "text")[0];
      add(label?.textContent, resolve(ncx, attr(kids.find((k) => /content$/i.test(k.tagName)), "src")), depth);
      read(kids.filter((k) => /navpoint$/i.test(k.tagName)), depth + 1);
    }
  };
  read([...(all(parseXml(await textIn(zip, ncx)), "navmap")[0]?.children ?? [])].filter((k) => /navpoint$/i.test(k.tagName)), 0);
  return out;
}

/** The first picture on a page (or the path itself when it is a picture). */
async function pictureOn(zip: Zip, path: string): Promise<string> {
  if (!/\.x?html?$/i.test(path)) return path;
  const el = parsePage(await textIn(zip, path)).querySelector("img, image"), at = resolve(path, attr(el, "src") || attr(el, "href"));
  return at && el ? zip.find(at.path) : "";
}

export async function readBook(zip: Zip): Promise<Book> {
  const named = attr(all(parseXml(await textIn(zip, "META-INF/container.xml")), "rootfile")[0], "full-path");
  const opf = zip.find(named) || zip.names.find((n) => /\.opf$/i.test(n)) || "", pack = parseXml(await textIn(zip, opf));
  const meta = all(pack, "metadata")[0], spine = all(pack, "spine")[0];
  if (!meta || !spine) throw damaged();
  const items = new Map(all(pack, "item").map((i) => {
    const at = resolve(opf, attr(i, "href"));
    return [attr(i, "id"), { path: at ? zip.find(at.path) : "", type: attr(i, "media-type"), is: attr(i, "properties").split(/\s+/) }];
  }));
  const metas = all(meta, "meta"), about = (id: string, property: string) => (id ? flat(metas.find((m) => attr(m, "refines") === `#${id}` && attr(m, "property").endsWith(property))?.textContent) : "");
  const said = (name: string) => all(meta, name).map((e) => tidy(e.textContent)).filter(Boolean);
  const titles = all(meta, "title"), main = titles.find((t) => about(attr(t, "id"), "title-type") === "main") ?? titles[0], more = titles.find((t) => about(attr(t, "id"), "title-type") === "subtitle");
  const title = tidy(main?.textContent), subtitle = tidy(more?.textContent), subjects = said("subject");
  const order = all(spine, "itemref").map((r) => ({ path: items.get(attr(r, "idref"))?.path ?? "", aside: attr(r, "linear") === "no" }));
  const files = order.filter((f) => f.path && !/\.(jpe?g|png|gif|svg|ncx)$/i.test(f.path)), missing = order.filter((f) => !f.path && !f.aside).length;
  const list = [...items.values()], nav = list.find((i) => i.is.includes("nav"))?.path ?? "";
  const ncx = items.get(attr(spine, "toc"))?.path || list.find((i) => i.type === "application/x-dtbncx+xml")?.path || "";
  // The cover is a picture, or a page with the picture on it.
  const guide = all(pack, "reference").find((r) => /cover/i.test(attr(r, "type"))), page = resolve(opf, attr(guide, "href"));
  const cover = list.find((i) => i.is.includes("cover-image"))?.path || items.get(attr(metas.find((m) => attr(m, "name") === "cover"), "content"))?.path ||
    [...items].find(([id, i]) => /^image\//.test(i.type) && /cover/i.test(id + i.path.replace(/^.*\//, "")))?.[1].path || await pictureOn(zip, page ? zip.find(page.path) : "");
  const dates = all(meta, "date"), date = dates.find((d) => /publication/i.test(attr(d, "event"))) ?? dates.find((d) => !attr(d, "event"));
  const gutenberg = /gutenberg\.org\/(?:ebooks\/)?(\d+)/.exec([...said("identifier"), ...said("source")].join(" "))?.[1] ?? "", published = gutenberg ? "" : normalizeDate(date?.textContent).slice(0, 10);
  return {
    title: subtitle && !fold(title).includes(fold(subtitle)) ? `${title}: ${subtitle}` : title,
    author: authorOf(meta, about), people: [...said("creator"), ...said("contributor")].join(" "), lang: said("language")[0] ?? "", published: Number(published.slice(0, 4)) > 1000 ? published : "",
    publisher: gutenberg ? "Project Gutenberg" : said("publisher")[0] ?? "", summary: shorten(all(meta, "description")[0]?.textContent ?? ""),
    tags: tagsFrom(subjects), fiction: subjects.some((s) => /\bfiction\b|\bnovels?\b|\bpoetry\b|\bdrama\b/i.test(s) && !/non-?\s?fiction/i.test(s)), gutenberg,
    missing, files: [...new Set([...files.filter((f) => !f.aside), ...files.filter((f) => f.aside)].map((f) => f.path))],
    contentsPage: nav, contents: await contentsOf(zip, nav, ncx), cover, styles: list.filter((i) => i.type === "text/css" && i.path).map((i) => i.path),
  };
}
