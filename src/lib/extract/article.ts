// Web page → article: Defuddle and Readability both run, and the better result wins on quality.
import { allShown, isSentence } from "./byline";
import Defuddle from "defuddle";
import { languageOf } from "../import/language";
import { formulaText } from "./formula";
import { Readability } from "@mozilla/readability";
import { ReaderError, type ExtractResult } from "../types";
import { isBlockPage } from "./blocked";
import {
  blocksOf, bylineIn, collectCaptions, fixCaptions, isJunkBlock, removeHiddenLabels, removeTitleHeading, trimJunk, unwrapSponsoredLinks,
  type Captions,
} from "./clean";
import { revealImages, unwrapNoscriptImages } from "./images";
import { cleanByline, readMeta, type PageMeta } from "./meta";
import { absolutizeTree, sanitizeArticle } from "./sanitize";
import { countWords, esc, flat, normalizeDate, textOfHtml, textToHTML } from "./text";
import { absolutize, hostOf } from "./url";

export const DEFUDDLE = "defuddle@0.19.6";
export const READABILITY = "readability@0.6.0";

export type ExtractorName = "defuddle" | "readability";

/** One extractor's raw output. */
export interface RawResult {
  name: ExtractorName;
  html: string;
  title: string;
  author: string;
  published: string;
  siteName: string;
  image: string;
}

export interface Quality {
  words: number;
  /** Words in blocks whose text isn't repeated ("View Article" ×200 counts once). */
  uniqueWords: number;
  paragraphs: number;
  linkDensity: number;
  /** Boilerplate blocks left in the first two and last two blocks. */
  edgeJunk: number;
  /** Share of the JSON-LD articleBody found in the text (null without one). */
  coverage: number | null;
  tables: number;
  headings: number;
  images: number;
  score: number;
}

export interface Candidate extends RawResult {
  /** The name in the author's line that was left out, or "". */
  byline?: string;
  text: string;
  words: number;
  quality: Quality;
  embeds: number;
}

// ── Running the extractors ───────────────────────────────────────────

/** Parses page HTML with one <base>: the page's own <base href> when it has a usable one, else the page address. */
export function parsePage(html: string, pageUrl: string): Document {
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (pageUrl) {
    const own = absolutize(doc.querySelector("base[href]")?.getAttribute("href"), pageUrl);
    doc.querySelectorAll("base").forEach((b) => b.remove());
    const base = doc.createElement("base");
    base.setAttribute("href", /^https?:/i.test(own) ? own : pageUrl);
    doc.head.prepend(base);
  }
  return doc;
}

/** The address relative links on a parsed page resolve against. */
const baseOf = (doc: Document, pageUrl: string) => doc.querySelector("base[href]")?.getAttribute("href") || pageUrl;

/** Shared preparation before either extractor: hidden labels, lazy and <noscript> images, sponsored links. */
export function preparePage(doc: Document): void {
  removeHiddenLabels(doc);
  unwrapNoscriptImages(doc);
  revealImages(doc);
  unwrapSponsoredLinks(doc);
  namedAnchorsToIds(doc);
}

/** What a link can lead to in an article. */
const PLACES = "h2, h3, h4, h5, h6, p, li, dt, blockquote, figure, table, pre";
const lettersOf = (el: Element) => (el.textContent ?? "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

/**
 * The extractors drop the ids that a page's own links lead to (its list of contents, footnote targets such as
 * <a name="f1n">1</a>). For each "#rd-…" link without a target, look up the original one in the page. When it is just
 * a number N, give the id to the first later paragraph that starts with "[N]", "N." or "N)"; otherwise to the block
 * with the same words (see placeOf). A link whose place can't be found is left as words: pressing it would do nothing.
 */
export function restoreTargets(html: string, source: Document): string {
  if (!html.includes('href="#rd-')) return html;
  const out = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, "text/html");
  let changed = false;
  out.body.querySelectorAll('a[href^="#rd-"]').forEach((a) => {
    const id = (a.getAttribute("href") || "").slice(1);
    if (out.getElementById(id)) return;
    changed = true;
    let from: Element | null = source.getElementById(id.slice(3));
    // An empty anchor stands right before what it names, or inside it.
    if (from && !lettersOf(from)) from = from.nextElementSibling ?? from.parentElement;
    const n = (from?.textContent || "").trim(), blocks = [...out.body.querySelectorAll(PLACES)];
    let target: Element | undefined;
    if (/^\d{1,3}$/.test(n)) {
      const starts = new RegExp(`^\\s*(\\[${n}\\]|${n}[.)])\\s`);
      target = blocks.find((p) => !p.id && (a.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING) && starts.test(p.textContent || ""));
    } else if (from) {
      target = placeOf(a, from.matches(`h1, ${PLACES}`) ? from : from.querySelector(`h1, ${PLACES}`) ?? from, blocks);
    }
    if (!target) return a.replaceWith(...a.childNodes);
    if (target.id) a.setAttribute("href", `#${target.id}`); else target.id = id;
  });
  return changed ? out.body.innerHTML.trim() : html;
}

/** Is this block only a way to somewhere else, like an entry in a list of contents? A heading may link to itself. */
const onlyLinks = (b: Element) => !/^H\d$/.test(b.tagName) && [...b.querySelectorAll('a[href^="#"]')].map(lettersOf).join("") === lettersOf(b);

/**
 * The block with the words of `original` that the link `a` means. The entry that holds the link, and other entries like
 * it, often have the very same words, so they don't count. A heading is sought for a heading, and what comes after the
 * link before what comes before it.
 */
function placeOf(a: Element, original: Element, blocks: Element[]): Element | undefined {
  const words = lettersOf(original), kind = (e: Element) => (/^H\d$/.test(e.tagName) ? "H" : e.tagName);
  if (!words) return;
  const rank = (b: Element) => (kind(b) === kind(original) ? 2 : 0) + (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : 0);
  return blocks.filter((b) => lettersOf(b) === words && !b.contains(a) && !onlyLinks(b)).sort((x, y) => rank(y) - rank(x))[0];
}

/** Old-style footnote targets (<a name="f1n">) become ids, so "#f1n" links still have somewhere to land. */
export function namedAnchorsToIds(doc: Document): void {
  doc.querySelectorAll("a[name]:not([id])").forEach((a) => {
    const name = a.getAttribute("name") || "";
    if (name && !doc.getElementById(name)) a.setAttribute("id", name);
  });
}

type DefuddleCtor = new (doc: Document, opts: object) => { parse(): Record<string, unknown> };
const DefuddleClass = ((Defuddle as unknown as { default?: DefuddleCtor }).default ?? Defuddle) as unknown as DefuddleCtor;

const s = (v: unknown) => (typeof v === "string" ? v : "");

export function runDefuddle(doc: Document, pageUrl: string): RawResult | null {
  try {
    const r = new DefuddleClass(doc.cloneNode(true) as Document, { url: pageUrl, useAsync: false, markdown: false }).parse();
    return { name: "defuddle", html: s(r.content), title: s(r.title), author: s(r.author), published: s(r.published), siteName: s(r.site), image: s(r.image) };
  } catch {
    return null;
  }
}

export function runReadability(doc: Document): RawResult | null {
  try {
    const copy = doc.cloneNode(true) as Document, base = baseOf(copy, "");
    // Readability asks the document for its base, and in the app that is the app: its policy (base-uri 'self') lets no page set one.
    if (base) absolutizeTree(copy.body, base);
    const r = new Readability(copy, { charThreshold: 300, keepClasses: false }).parse();
    if (!r || !r.content) return null;
    return { name: "readability", html: r.content, title: s(r.title), author: s(r.byline), published: s(r.publishedTime), siteName: s(r.siteName), image: "" };
  } catch {
    return null;
  }
}

// ── Quality ──────────────────────────────────────────────────────────

type Seg = { segment(s: string): Iterable<{ segment: string; isWordLike?: boolean }> };
let seg: Seg | null | undefined;
function tokens(text: string): string[] {
  if (seg === undefined) {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Seg }).Segmenter;
    seg = S ? new S(undefined, { granularity: "word" }) : null;
  }
  const t = text.toLowerCase();
  if (!seg) return t.match(/[\p{L}\p{N}]+/gu) || [];
  const out: string[] = [];
  for (const p of seg.segment(t)) if (p.isWordLike) out.push(p.segment);
  return out;
}

function shingles(text: string, n = 4): Set<string> {
  const w = tokens(text);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

/** Share of `reference`'s 4-word runs found in `text` (0..1). */
export function recall(reference: string, text: string): number {
  const ref = shingles(reference);
  if (!ref.size) return 0;
  const have = shingles(text);
  let hit = 0;
  for (const k of ref) if (have.has(k)) hit++;
  return hit / ref.size;
}

/** Quality of one cleaned result. `ref` is the JSON-LD articleBody ("" when none). */
export function measure(html: string, text: string, ref: string): Quality {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  const body = doc.body;
  const words = countWords(text);
  const blocks = blocksOf(body);
  const seen = new Set<string>();
  let uniqueWords = 0;
  let paragraphs = 0;
  let repeats = 0;
  let textBlocks = 0;
  for (const b of blocks) {
    const t = flat(b.textContent);
    if (!t) continue;
    textBlocks++;
    const w = countWords(t);
    // Numbers don't make a label unique: "22. View Article PubMed" and "23. View Article PubMed" are the same.
    const key = t.replace(/[\d\s.,:;()[\]-]+/g, "");
    if (!seen.has(key)) { seen.add(key); uniqueWords += w; } else repeats++;
    if (/^(P|BLOCKQUOTE|UL|OL)$/.test(b.tagName) && w >= 15) paragraphs++;
  }
  const all = flat(body.textContent).length;
  let linkChars = 0;
  body.querySelectorAll("a").forEach((a) => (linkChars += flat(a.textContent).length));
  const linkDensity = all ? Math.min(1, linkChars / all) : 0;
  const edges = blocks.length > 4 ? [...blocks.slice(0, 2), ...blocks.slice(-2)] : blocks;
  const edgeJunk = edges.filter((b, i) => flat(b.textContent) && isJunkBlock(b, i < 2 && blocks.length > 4 ? "start" : "end")).length;
  const refWords = ref ? countWords(ref) : 0;
  const coverage = refWords >= 50 ? recall(ref, text) : null;
  const tables = body.querySelectorAll("table").length;
  const headings = body.querySelectorAll("h2, h3, h4").length;
  const images = body.querySelectorAll("img").length;

  let score = Math.log2(1 + uniqueWords * (1 - linkDensity));
  score += 0.3 * Math.log2(1 + paragraphs);
  score -= 0.75 * edgeJunk;
  // Many repeated blocks (link labels, "[edit]") mean chrome instead of text.
  if (textBlocks) score -= 2 * (repeats / textBlocks);
  if (linkDensity > 0.3) score -= 5 * (linkDensity - 0.3);
  if (coverage !== null) {
    score += 4 * coverage;
    const ratio = words / Math.max(1, refWords);
    if (ratio > 2) score -= 0.5 * Math.log2(ratio / 2);
  }
  // Ending on a heading with nothing under it ("References", "Footnotes") means text was lost.
  const last = blocks[blocks.length - 1];
  if (last && /^H[2-6]$/.test(last.tagName)) score -= 1;
  score += 0.2 * Math.min(4, tables) + 0.03 * Math.min(20, headings) + 0.05 * Math.min(6, images);
  return { words, uniqueWords, paragraphs, linkDensity, edgeJunk, coverage, tables, headings, images, score };
}

// ── Cleaning one result ──────────────────────────────────────────────

/** Absolute links, the page's real captions, no repeated title, junk trimmed, sanitized. */
export function cleanResult(raw: RawResult, pageUrl: string, caps: Captions, title: string, ref: string, base = pageUrl, known = ""): Candidate {
  const doc = parsePage(`<!doctype html><html><head></head><body>${raw.html}</body></html>`, base);
  const body = doc.body;
  absolutizeTree(body, base, pageUrl);
  fixCaptions(body, caps);
  removeTitleHeading(body, title || raw.title);
  // The author's line goes only when its name is the one that is shown.
  const line = bylineIn(body), goes = !!line && allShown(line.name, known || cleanByline(line.name));
  trimJunk(body, goes ? line.at : null);
  const byline = goes && !line.at.isConnected ? line.name : "";
  const embeds = body.querySelectorAll("iframe, video, embed, object").length;
  const html = sanitizeArticle(body.innerHTML, pageUrl);
  const text = textOfHtml(html);
  return { ...raw, byline, html, text, words: countWords(text), quality: measure(html, text, ref), embeds };
}

/** Defuddle wins ties: it keeps tables, headings, images and metadata better. Readability must be clearly better. */
export const DEFUDDLE_MARGIN = 0.35;

export function pickBetter(d: Candidate | null, r: Candidate | null): Candidate | null {
  if (!d || !d.words) return r && r.words ? r : d;
  if (!r || !r.words) return d;
  return r.quality.score > d.quality.score + DEFUDDLE_MARGIN ? r : d;
}

// ── Teasers ──────────────────────────────────────────────────────────

const PAYWALL_TEXT = /to continue reading|subscribers? only|already a subscriber|unlock (this|the) (article|story)|this (article|story|content) is (for|only for|reserved for) (subscribers|members)|subscribe (now )?to (read|continue|keep reading)|become a (member|subscriber) to|keep reading with|create a free account to (continue|read)|log in to (continue|read)|il vous reste \d+ ?% de cet article|réservée? aux abonnés|suscr[ií]bete para (seguir|continuar)|jetzt weiterlesen mit|this content is for paying|the rest of this (article|story) is/i;

/**
 * Only a real teaser counts: the page says it isn't free AND the text is clearly short next to the page's own
 * articleBody/wordCount (or, with neither, very short), or the text ends with paywall wording.
 */
export function isPreviewOnly(meta: Pick<PageMeta, "notFree" | "articleBodyWords" | "wordCount">, text: string, words: number): boolean {
  const tail = text.slice(-400);
  const paywallEnd = PAYWALL_TEXT.test(tail);
  if (paywallEnd && words < 1500) return true;
  if (!meta.notFree) return false;
  const ref = Math.max(meta.articleBodyWords, meta.wordCount);
  return ref >= 50 ? words < ref * 0.6 : words < 250;
}

// ── The whole pipeline ───────────────────────────────────────────────

function cleanTitle(t: string, site: string): string {
  let v = flat(t);
  if (site) {
    const re = new RegExp(`\\s*[|–—:·-]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    v = v.replace(re, "");
  }
  return v;
}

/** Page text from <noscript> (JS-rendered pages like Bluesky keep their post there). */
function noscriptText(doc: Document): string {
  let best = "";
  doc.querySelectorAll("noscript").forEach((n) => {
    const d = new DOMParser().parseFromString(`<!doctype html><body>${n.innerHTML}`, "text/html");
    d.querySelectorAll("script, style, a:only-child").forEach((x) => x.remove());
    const t = flat(d.body.textContent);
    if (t.length > best.length && !/enable javascript|javascript (is )?(required|disabled)|turn on javascript/i.test(t)) best = t;
  });
  return best;
}

export interface Extracted extends ExtractResult {
  /** Both candidates, for tests and diagnostics. */
  candidates?: { defuddle: Candidate | null; readability: Candidate | null };
}

/** Extracts the article from downloaded page HTML. Throws ReaderError("blocked" | "no-article"). */
export async function extractArticle(html: string, pageUrl: string, own = false): Promise<ExtractResult> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { candidates, ...result } = extractArticleDetailed(html, pageUrl, own);
  return result;
}

export function extractArticleDetailed(html: string, pageUrl: string, own = false): Extracted {
  const doc = parsePage(html, pageUrl);
  if (isBlockPage(doc, html, own)) throw new ReaderError("blocked", "The site showed a bot check instead of the article. Try opening it in your browser and pasting the text.");
  const meta = readMeta(doc);
  preparePage(doc);
  // Wikipedia hides its MathML and shows a picture of the formula from another server: the MathML is what we draw.
  doc.querySelectorAll(".mwe-math-element").forEach((el) => { const m = el.querySelector("math"); if (m) el.replaceWith(m); });
  // The extractors keep of a formula only its letters, unless it says itself how it reads.
  doc.querySelectorAll("math").forEach((m) => { const said = formulaText(m); if (said) m.setAttribute("data-latex", said); });
  const base = baseOf(doc, pageUrl);
  const caps = collectCaptions(doc, base);
  const ref = meta.articleBodyWords >= 50 ? meta.articleBody : "";

  const rawD = runDefuddle(doc, pageUrl);
  const rawR = runReadability(doc);
  const title0 = flat(rawD?.title) || meta.title || flat(rawR?.title);
  const found = [rawD, rawR].map((raw) => cleanByline(raw?.author)).find((name) => name && !isSentence(name));
  const known = cleanByline(meta.author) || found || "";
  const d = rawD ? cleanResult(rawD, pageUrl, caps, title0, ref, base, known) : null;
  const r = rawR ? cleanResult(rawR, pageUrl, caps, title0, ref, base, known) : null;
  let best = pickBetter(d, r);

  const notes: string[] = [];
  let extractor = best ? (best.name === "defuddle" ? DEFUDDLE : READABILITY) : "";
  let htmlOut = best?.html || "";
  let text = best?.text || "";
  let words = best?.words || 0;

  // JS-rendered pages: fall back to the post text, <noscript> or the page description.
  if (words < 30) {
    const fallback = [meta.postText, noscriptText(doc), meta.description].map(flat).find((t) => countWords(t) > Math.max(words, 12)) || "";
    if (fallback) {
      htmlOut = sanitizeArticle(textToHTML(fallback).replace(/<h2>/g, "<p>").replace(/<\/h2>/g, "</p>"), pageUrl);
      text = textOfHtml(htmlOut);
      words = countWords(text);
      extractor = "page-metadata";
      best = null;
      notes.push("This page builds itself with JavaScript, so only its summary text could be saved.");
    }
  }
  if (!words) throw new ReaderError("no-article", "Couldn’t find an article on that page. Try copying the article and using Paste.");

  const host = hostOf(pageUrl);
  const siteName = flat(meta.siteName || rawD?.siteName || rawR?.siteName) || host;
  const title = cleanTitle(flat(rawD?.title) || meta.title || flat(rawR?.title) || flat(doc.title), siteName) || host || "Untitled";
  const author = known || cleanByline(best?.byline);
  const published = meta.published || normalizeDate(rawD?.published) || normalizeDate(rawR?.published);
  const leadImage = absolutize(meta.image || rawD?.image || "", base) || (htmlOut.match(/<img[^>]+src="([^"]+)"/i)?.[1] || "").replace(/&amp;/g, "&");

  if (leadImage && meta.isArticle && !/<img/i.test(htmlOut) && /^https?:/i.test(leadImage)) {
    htmlOut = sanitizeArticle(`<figure><img src="${esc(leadImage)}" alt=""></figure>\n` + htmlOut, pageUrl);
  }
  htmlOut = restoreTargets(htmlOut, doc);
  const previewOnly = isPreviewOnly(meta, text, words);
  if (previewOnly) notes.push("This looks like a preview: the site only sent the start of the article.");
  if (best && best.embeds > 0) notes.push("Videos and embedded content are shown as links.");

  return {
    title,
    author,
    siteName,
    published,
    url: pageUrl,
    html: htmlOut,
    text,
    words,
    leadImage: /^https?:/i.test(leadImage) ? leadImage.replace(/^http:/i, "https:") : "",
    previewOnly,
    extractor,
    lang: languageOf(doc.documentElement.getAttribute("lang"), text) || undefined,
    notes,
    candidates: { defuddle: d, readability: r },
  };
}
