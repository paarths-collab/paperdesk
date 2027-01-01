// A saved web page → a reading item. Pages from a site go through the article extractor, as links do: it tells the text
// from the menus around it. A page that is a text of its own (a book from Project Gutenberg, a document saved as a web
// page) is taken whole, like a chapter of a book.
import { extractArticle } from "../extract/article";
import { isTrackingPixel } from "../extract/images";
import { flat, normalizeDate, textOfNode } from "../extract/text";
import { ReaderError, type ExtractResult } from "../types";
import { absolutize, hostOf } from "../extract/url";
import { blockHtml, escAttr, SAME_IDS, walk, type Block, type How } from "./blocks";
import { tagsFrom } from "./book";
import { boldHeadings, loose, scenes, titleWords } from "./chapters";
import { collector, type Converted } from "./collect";
import { dropContents } from "./contents";
import { isEnd, isStart, readNotice, sourceLine } from "./gutenberg";
import { languageOf, languageTag } from "./language";
import { looksOf, preparePage } from "./page";
import { coverOf, PICTURES, picturesIn, type Pictures, type Source } from "./pictures";
import type { Work } from "./steps";
import { authorUnder, dropRepeats, firstHeading, firstTitle, saidName, saidTitle } from "./title";
import { asHtml, titleFromName } from "./xml";

/** The extractor would take too long over pages longer than this. */
const LONG = 1_500_000;
/** Stands for a picture that was written into the page itself. */
const HERE = "https://picture.invalid/";
/** Stands in for the address of a page that names none. Without one, its links would be read as Paperdesk's own. */
const NOWHERE = "https://page.invalid/";
/** Smaller ones only keep the place of a picture that comes later. */
const TINY = 1500;
/** What pages on a site have around their text. */
const FURNITURE = 'nav:not([id*="toc" i]):not([role="doc-toc"]), footer, form, button, iframe, [role="navigation"], [role="banner"], [role="search"]';

/** Pages saved in one file have their pictures inside, often many megabytes of letters. They wait here until the text is found. */
function setApart(html: string): { html: string; source: Source } {
  const pictures: string[] = [], seen = new Map<string, number>();
  const rest = html.replace(/data:image\/[\w.+-]+;base64,([\w+/=%]+)/gi, (all, data: string) => {
    if (data.length < TINY) return all;
    if (!seen.has(data)) seen.set(data, pictures.push(data) - 1);
    return HERE + seen.get(data);
  });
  return { html: rest, source: { bytes: async (name) => Uint8Array.from(atob(decodeURIComponent(pictures[Number(name)])), (c) => c.charCodeAt(0)) } };
}
const nameIn = (src: string | null | undefined): string => (src?.startsWith(HERE) ? /^\d+/.exec(src.slice(HERE.length))?.[0] ?? "" : "");

/** The page's address on the web, where the saved file says it. */
export function addressIn(html: string, page: Document): string {
  const head = html.slice(0, 5000), named = (query: string, name: string) => page.querySelector(query)?.getAttribute(name)?.trim();
  const said = [
    /<!--\s*saved from url=\(\d+\)(\S+)/i.exec(head)?.[1], /<!--[^>]{0,300}?SingleFile[^>]{0,300}?\burl:\s*(\S+)/i.exec(head)?.[1],
    named('link[rel~="canonical" i]', "href"), named('meta[property="og:url" i]', "content"),
  ];
  return said.find((u) => u && /^https?:\/\/[^/\s]+\.[^/\s]+/i.test(u)) ?? "";
}

/** A page with no address of its own: what led to another file keeps its words only, and no site is named. */
function unplaced(r: ExtractResult): ExtractResult {
  const page = new DOMParser().parseFromString(r.html, "text/html"), there = `^="${NOWHERE}"`;
  page.body.querySelectorAll(`a[href${there}]`).forEach((a) => a.replaceWith(...a.childNodes));
  page.body.querySelectorAll(`img[src${there}]`).forEach((img) => img.remove());
  const at = (value: string) => value.startsWith(NOWHERE);
  return { ...r, url: "", siteName: r.siteName === hostOf(NOWHERE) ? "" : r.siteName, leadImage: at(r.leadImage) ? "" : r.leadImage, html: page.body.innerHTML };
}

/** The extractor's result, with the pictures from the page in their places again. */
async function fromSite(html: string, address: string, pics: Pictures, work: Work): Promise<ExtractResult> {
  const found = await extractArticle(html, address || NOWHERE, true), result = address ? found : unplaced(found), tags = new Map<string, string>();
  await work.step();
  for (const [tag] of result.html.matchAll(PICTURES)) {
    const name = nameIn(/ src="([^"]*)"/.exec(tag)?.[1]);
    if (name && !tags.has(tag)) tags.set(tag, (await pics.tag(name, "")).replace(/ alt=""/, () => / alt="[^"]*"/.exec(tag)?.[0] ?? ' alt=""'));
  }
  return { ...result, html: result.html.replace(PICTURES, (tag) => tags.get(tag) ?? tag) };
}

/** What a page says about itself in its head. */
const about = (page: Document, ...names: string[]): string => flat(names.map((n) => page.querySelector(`meta[name="${n}" i], meta[property="${n}" i]`)?.getAttribute("content")).find((v) => v?.trim()));
/** "Emma | Project Gutenberg" and "The Project Gutenberg eBook of Emma, by Jane Austen" → "Emma". */
const plainTitle = (s: string) => flat(s).replace(/^(?:the )?project gutenberg(?:['’]s)?(?: e-?(?:book|text))?(?: of)?[:,]? (.+?)(?:,? by .+)?$/i, "$1").replace(/\s*[|–—-]\s*Project Gutenberg$/i, "");

/** The whole page, in blocks. */
async function wholePage(html: string, page: Document, address: string, pics: Pictures, file: File, work: Work): Promise<ExtractResult> {
  const notice = page.querySelector("#pg-header, .pg-boilerplate"), number = /gutenberg\.org\/(?:ebooks|files|cache\/epub)\/(\d+)/.exec(html)?.[1] ?? "", said = languageTag(page.documentElement.lang);
  const first = notice ?? [...page.body.children].slice(0, 5).find((e) => isStart(e.textContent ?? "")), known = first ? readNotice(textOfNode(first)) : null;
  preparePage(page);
  const pictures = new Map<Element, string>();
  for (const el of page.querySelectorAll("img")) {
    if (isTrackingPixel(el)) continue;
    const src = el.getAttribute("src") ?? "", name = nameIn(src), alt = flat(el.getAttribute("alt")), at = /^data:image\//i.test(src) ? (src.length > 400 ? src : "") : absolutize(src, address);
    if (name) pictures.set(el, await pics.tag(name, alt)); else if (/^(https?|data):/i.test(at)) pictures.set(el, `<img src="${escAttr(at)}" alt="${escAttr(alt)}">`);
    await work.step();
  }
  const how: How = {
    id: SAME_IDS.id, lang: said, picture: (el) => pictures.get(el) ?? "", ...looksOf([...page.querySelectorAll("style")].map((s) => s.textContent).join("\n")),
    link: (href) => (href.trim().startsWith("#") ? href.trim() : /^(https?|mailto):/i.test(absolutize(href, address)) ? absolutize(href, address) : ""),
  };
  let blocks: Block[] = [];
  for (const b of walk(page.body, how, [])) { blocks.push(b); if (blocks.length % 25 === 0) await work.step(); }
  const start = blocks.findIndex((b) => isStart(b.text)), end = blocks.findIndex((b) => isEnd(b.text)), gutenberg = !!notice || start >= 0;
  blocks = blocks.slice(start + 1, end > start ? end : undefined);
  const heads = blocks.filter((b) => b.kind === "h");
  blocks = dropContents(blocks, new Set(heads.flatMap((b) => b.ids)), new Set(heads.map((b) => titleWords(b.text).join(" "))));

  const top = firstTitle(blocks), author = known?.author || saidName(about(page, "author", "dc.creator", "dcterms.creator", "article:author").replace(/^https?:.*/, "")) || authorUnder(blocks, top);
  const title = known?.title || saidTitle(plainTitle(about(page, "dc.title", "dcterms.title", "og:title") || page.title)) || top?.text || firstHeading(blocks) || titleFromName(file.name);
  if (page.title.trim() || top) blocks = dropRepeats(blocks, title, author);
  // A cover is shown in the library.
  const cover = blocks.findIndex((b) => b.kind !== "gap");
  if (cover >= 0 && !blocks[cover].text && / alt="cover\b/i.test(blocks[cover].html)) blocks.splice(cover, 1);
  boldHeadings(blocks);
  const out = collector(work);
  for (const b of loose(scenes(blocks), 0, true).blocks) await out.add(blockHtml(b, SAME_IDS));
  if (gutenberg) await out.add(`<p>${sourceLine(known?.number || number)}</p>`);
  const { html: clean, text, words } = await out.finish();
  return {
    title, author, siteName: gutenberg ? "Project Gutenberg" : about(page, "og:site_name") || hostOf(address) || file.name, published: gutenberg ? "" : normalizeDate(about(page, "article:published_time", "dcterms.created", "dc.date", "date")),
    url: address, html: clean, text, words, leadImage: about(page, "og:image").replace(/^(?!https?:).*/i, ""), previewOnly: false, extractor: "html", notes: [],
  };
}

const lostNote = (n: number) => (n === 1 ? "One picture is in a file of its own, so it couldn’t come along." : `${n} pictures are in files of their own, so they couldn’t come along.`);
const bigNote = (n: number) => (n === 1 ? "One picture was too big to come along." : `${n} pictures were too big to come along.`);

export async function htmlToResult(raw: string, file: File, work: Work): Promise<Converted> {
  work.say("Reading the page");
  const { html, source } = setApart(/^\s*<\?xml/.test(raw) ? asHtml(raw) : raw), pics = picturesIn(source), page = new DOMParser().parseFromString(html, "text/html"), address = addressIn(html, page), said = page.documentElement.lang;
  await work.step();
  // Saving a whole page puts its pictures into a folder beside it, and only the one file was chosen.
  let apart = 0;
  for (const img of page.querySelectorAll("img[src]")) {
    const src = img.getAttribute("src")!, elsewhere = `${img.getAttribute("srcset")} ${img.getAttribute("data-src")}`;
    if (/^\s*(https?:|data:|\/\/)/i.test(src) || (address && !/_files\//i.test(src))) continue;
    img.removeAttribute("src");
    if (!/https?:/.test(elsewhere)) { apart++; img.remove(); }
  }
  const own = /gutenberg\.org|project gutenberg/i.test(html.slice(0, 20_000)) || (!address && !page.querySelector(FURNITURE)), whole = () => wholePage(html, page, address, pics, file, work);
  let result: ExtractResult;
  if (own || html.length > LONG) result = await whole();
  else {
    try { result = await fromSite(page.documentElement.outerHTML, address, pics, work); } catch (e) {
      if (!(e instanceof ReaderError) || e.code !== "no-article") throw e;
      result = await whole();
    }
  }
  if (!result.words) throw new ReaderError("no-article", "There is no text in this page. If it builds itself while it loads, open it in your browser, copy the text, and use Paste.");
  const { html: filled, left } = await pics.fill(result.html, result.text, work), cover = nameIn(result.leadImage);
  const kept = left ? filled.replace(PICTURES, (tag) => (/ data-asset="\d/.test(tag) && !/ src=/.test(tag) ? "" : tag)).replace(/<figure>(?:<figcaption>[\s\S]*?<\/figcaption>)?<\/figure>\n?/g, "") : filled;
  return {
    result: {
      ...result, title: result.title === "Untitled" ? titleFromName(file.name) : result.title, siteName: result.siteName || file.name, html: kept, leadImage: cover ? await coverOf(source, cover) : result.leadImage,
      lang: languageOf(said, result.text) || undefined, notes: [...result.notes, ...(apart ? [lostNote(apart)] : []), ...(left ? [bigNote(left)] : [])],
    },
    summary: "", tags: result.siteName === "Project Gutenberg" ? tagsFrom([...page.querySelectorAll('meta[name="dc.subject" i]')].map((m) => m.getAttribute("content") ?? "")) : [], genre: "", left: 0,
  };
}
