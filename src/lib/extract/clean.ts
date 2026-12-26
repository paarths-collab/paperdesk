// Clean-up around the extractors: before (sponsored links, hidden labels, real captions) and after
// (junk at the start and end of the article, captions put back, a repeated title).
import { nameAfterBy, soleByline } from "./byline";
import { guessLanguage } from "../import/language";
import { flat } from "./text";
import { absolutize } from "./url";

// ── Before extraction ────────────────────────────────────────────────

/** Defuddle deletes rel="sponsored" links together with their words (Wired's product names): keep the words. */
export function unwrapSponsoredLinks(doc: Document | Element): number {
  let n = 0;
  doc.querySelectorAll("a[rel]").forEach((a) => {
    if (!/(^|\s)sponsored(\s|$)/i.test(a.getAttribute("rel") || "")) return;
    a.replaceWith(...Array.from(a.childNodes));
    n++;
  });
  return n;
}

const HIDDEN_LABEL = '[class*="visually-hidden" i], [class*="visuallyhidden" i], [class*="sr-only" i], [class*="screen-reader" i], [class*="screenreader" i]';

/** Screen-reader-only labels ("Image caption, ", "Image source, ") would leak into the text. */
export function removeHiddenLabels(doc: Document | Element): void {
  doc.querySelectorAll(HIDDEN_LABEL).forEach((el) => {
    if ((el.textContent || "").length < 80 && !el.querySelector("img, p")) el.remove();
  });
}

const CAPTION_PREFIX = /^(image|figure|media|video|photo) (caption|source),\s*|^(इमेज कैप्शन|इमेज स्रोत|वीडियो कैप्शन),\s*/i;

/** A caption's text, with spaces between its parts (caption text, credit). */
export function captionText(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll(HIDDEN_LABEL + ", script, style, button, svg").forEach((n) => n.remove());
  c.querySelectorAll("*").forEach((n) => n.after(c.ownerDocument.createTextNode(" ")));
  return flat(c.textContent).replace(CAPTION_PREFIX, "").replace(/\s+([.,;:])/g, "$1").trim();
}

export interface Captions { byUrl: Map<string, string>; byAlt: Map<string, string> }

/** The page's own captions for its figures, by image address (and alt text), so the real ones can be put back. */
export function collectCaptions(doc: Document, base: string): Captions {
  const byUrl = new Map<string, string>();
  const byAlt = new Map<string, string>();
  for (const fig of Array.from(doc.querySelectorAll("figure"))) {
    const imgs = Array.from(fig.querySelectorAll("img"));
    if (!imgs.length) continue;
    let cap: Element | null = fig.querySelector("figcaption");
    if (!cap) cap = Array.from(fig.querySelectorAll('[class*="caption" i], [data-testid*="caption" i]')).find((e) => !e.querySelector("img")) || null;
    if (!cap) continue;
    const text = captionText(cap);
    if (text.length < 3) continue;
    for (const img of imgs) {
      const src = absolutize(img.getAttribute("src"), base);
      if (src) byUrl.set(src, text);
      const alt = flat(img.getAttribute("alt"));
      if (alt && alt !== text) byAlt.set(alt, text);
    }
  }
  return { byUrl, byAlt };
}

// ── After extraction ─────────────────────────────────────────────────

/** Puts the page's real captions back where an extractor used the alt text (or dropped the caption). */
export function fixCaptions(root: Element, caps: Captions): void {
  const doc = root.ownerDocument;
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const alt = flat(img.getAttribute("alt"));
    const cap = caps.byUrl.get(img.getAttribute("src") || "") || (alt ? caps.byAlt.get(alt) : undefined);
    const fig = img.closest("figure");
    const fc = fig?.querySelector("figcaption");
    if (!cap) {
      // An invented caption that only repeats the alt text goes.
      if (fc && alt && flat(fc.textContent) === alt && fig!.querySelectorAll("img").length === 1) fc.remove();
      continue;
    }
    if (fig) {
      if (fc) { if (flat(fc.textContent) !== cap) fc.textContent = cap; }
      else if (!flat(fig.textContent).includes(cap.slice(0, 40))) {
        const f = doc.createElement("figcaption");
        f.textContent = cap;
        fig.append(f);
      }
      continue;
    }
    // A lone image (its block holds nothing else) becomes a figure with its caption.
    const holder = img.parentElement?.tagName === "A" || img.parentElement?.tagName === "PICTURE" ? img.parentElement : img;
    const block = holder.parentElement;
    if (!block || flat(block.textContent)) continue;
    const next = block.nextElementSibling;
    if (next && flat(next.textContent).includes(cap.slice(0, 40))) continue;
    const f = doc.createElement("figure");
    const fcap = doc.createElement("figcaption");
    fcap.textContent = cap;
    holder.replaceWith(f);
    f.append(holder, fcap);
  }
}

/** Removes the first heading when it repeats the title. */
export function removeTitleHeading(root: Element, title: string): void {
  const t = norm(title);
  if (!t) return;
  const first = blocksOf(root)[0];
  if (first && /^H[1-3]$/.test(first.tagName) && norm(first.textContent || "") === t) first.remove();
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Clear calls to action and legal text: promos, sign-up boxes, app ads, cookie/privacy text, "related" lists.
const JUNK = [
  /\bsubscribe (now|today|to|for|here)\b|\bsubscribe\.?$|^subscribe\b|\bsubscriber[- ](only|content|exclusive)|unlimited access|\bsign up (for|to|now|today|here)\b|^sign up\b/i,
  /\bnewsletters?\b|\bdaily digest\b|\bemail \(required\)|enter your email|delivered to your (email )?inbox/i,
  /download (the|our) .{0,30}\bapp\b|get the (\w+ )?app\b/i,
  /privacy (policy|notice|settings)|terms (of (use|service)|&|and) conditions|terms of (use|service)|all rights reserved|©\s*\d{4}|we use cookies|cookie (policy|settings|preferences)/i,
  /\bfollow (us|topics|authors)\b|\bshare this (article|story|post)\b|\bcomment on this\b|\bleave a (comment|reply)\b|^\d+ (comments?|replies)$/i,
  /^(related|more from|more on this|read more|read next|up next|next article|previous article|recommended|you (may|might) also like|most (popular|read)|also in\b|more stories|top stories|latest (news|stories)|trending|editor['’]s picks|watch next)/i,
  /\.\.\.\s*read more$|\bread more$|\bcontinue reading$/i,
  /\b\d[\d,.]*k?\s+(views|reads|claps|likes)$/i,
  /^(advertisement|sponsored( content)?|anzeige|publicité|publicidad|广告|広告|إعلان|विज्ञापन)$/i,
  /suscr[ií]bete|pol[ií]tica de privacidad|protecci[oó]n de datos|abonnez-vous|politique de confidentialit[ée]|inscrivez-vous|jetzt abonnieren|datenschutz/i,
  /会員登録|関連記事|あわせて読みたい|プライバシーポリシー/,
  /اشترك|اقرأ أيضا|سياسة الخصوصية|النشرة البريدية/,
  /सब्सक्राइब|ये भी पढ़ें|यह भी पढ़ें/,
];
// Words that only count as boilerplate in a short line (they also turn up in real sentences).
const WEAK_JUNK = [
  /\blog(ged|ging)?[ -]?(in|out)\b|\bsign(ed)?[ -]in\b|create (a )?(free )?account|more than \d+ devices|\bsubscri/i,
  /\bapps?\b|app store|google play|\bcookies?\b/i,
  /\babonn|anmelden|weiterlesen|inicia sesi[oó]n|se connecter/i,
  /ログイン|アプリ|تطبيق|ऐप|डाउनलोड|शॉर्ट वीडियो|और जानें/,
];
// Labels that come before the article: skip links, reading time, "Listen", dates, video durations, breadcrumbs.
const START_JUNK = [
  /^skip to (main )?content/i,
  /^(listen|listen to (this|the) (article|story)|play|share|save|print|copy link|comments?|on this page|in this article|table of contents|contents|loading metrics|open access|peer-reviewed|research article|from wikipedia, the free encyclopedia)$/i,
  /^\d+\s*(min(ute)?s?|mins?)\.?\s*(read|listen)$|^(reading time|lesezeit|temps de lecture|tiempo de lectura)\b/i,
  /^(published|updated|posted|last updated|updated on)\b.{0,60}$/i,
  /^\d{1,2}:\d{2}(\s*[•·|]\s*source:.*)?$/i,
  /^view (pdf|html)\b/i,
  /^[^.!?]{1,60}\s[>›»]\s[^.!?]{1,80}$/,
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}/i,
  /^\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* \d{4}/i,
  /آخر تحديث|وقت القراءة|^استمع$/,
];
// Headings that open a section which is not the article (comments, author box, related links).
const TAIL_HEADING = /^(comments?|\d+ comments?|reader comments|discussion|join the (discussion|conversation)|responses|replies|leave a (comment|reply)|about the authors?|more from|more on this|related( (articles|stories|posts|content|reading|coverage))?|recommended( for you| reading)?|read (more|next)|up next|you (may|might) also like|most (popular|read)|popular (posts|stories)|newsletter|sign up|subscribe|share this( (article|story|post))?|also in\b|next article|keep reading|trending)/i;
const KEEP_HEADING = /^(references|notes|footnotes|see also|further reading|external links|sources|bibliography|citations|works cited|literature)$/i;
const CHROME = /^(hide caption|toggle caption|enlarge this image|advertisement|skip advertisement|skip to (main )?content|continue reading|image|loading metrics|share|save|copy link|listen)$/i;

const CONTAINER = new Set(["DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "SPAN", "CENTER", "HGROUP"]);
const BLOCKISH = "p, h1, h2, h3, h4, h5, h6, ul, ol, dl, blockquote, pre, table, figure, hr, div, section, article, aside, header, footer, details";

/** The article as a flat list of blocks (paragraphs, headings, lists, figures...), descending into layout containers. */
export function blocksOf(root: Element): Element[] {
  const out: Element[] = [];
  const visit = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (CONTAINER.has(c.tagName) && c.querySelector(BLOCKISH)) visit(c);
      else out.push(c);
    }
  };
  visit(root);
  return out;
}

const textLen = (el: Element) => flat(el.textContent).length;

function linkDensity(el: Element): number {
  const all = textLen(el);
  if (!all) return 0;
  let links = 0;
  el.querySelectorAll("a").forEach((a) => (links += flat(a.textContent).length));
  return Math.min(1, links / all);
}

const isMedia = (el: Element) => !flat(el.textContent) && !!el.querySelector?.("img") || el.tagName === "IMG" || el.tagName === "FIGURE";

/** Boilerplate test for one block. `edge` is "start" or "end". */
export function isJunkBlock(el: Element, edge: "start" | "end"): boolean {
  const text = flat(el.textContent);
  if (!text) return !el.querySelector("img, table, hr") && el.tagName !== "IMG" && el.tagName !== "HR";
  if (/^H[1-6]$/.test(el.tagName) && KEEP_HEADING.test(text)) return false;
  if (!/[\p{L}]/u.test(text) && text.length < 40) return true; // "0 / 0", "1:33"
  const legal = /privacy|privacidad|confidentialit|datenschutz|protecci[oó]n de datos|cookie/i.test(text);
  if (text.length <= (legal ? 900 : 350) && JUNK.some((re) => re.test(text))) return true;
  if (text.length <= 120 && WEAK_JUNK.some((re) => re.test(text))) return true;
  if (edge === "start" && text.length <= 120 && START_JUNK.some((re) => re.test(text))) return true;
  // A list of headline links ("related stories") at the end.
  if (edge === "end" && /^(UL|OL)$/.test(el.tagName)) {
    const items = Array.from(el.children).filter((li) => flat(li.textContent));
    const avg = items.reduce((a, li) => a + textLen(li), 0) / Math.max(1, items.length);
    // Only when a "Related"/"More from" label introduces it: a post's own list of links is content.
    const prev = flat(el.previousElementSibling?.textContent);
    const labelled = !!prev && prev.length < 80 && (TAIL_HEADING.test(prev) || JUNK.some((re) => re.test(prev)));
    if (labelled && items.length >= 2 && avg >= 15 && linkDensity(el) > 0.6) return true;
  }
  return false;
}

/** Removes an element, or its small wrapper (a video module, a promo box) when that holds nothing else of size. */
function removeWithWrapper(el: Element, root: Element): void {
  let target = el;
  while (target.parentElement && target.parentElement !== root && textLen(target.parentElement) < 250 &&
    blocksOf(target.parentElement).length <= 6) target = target.parentElement;
  target.remove();
}

function pruneEmpty(root: Element): void {
  Array.from(root.querySelectorAll("div, section, article, aside, header, footer, span, ul, ol, li, figure")).reverse().forEach((el) => {
    if (!flat(el.textContent) && !el.querySelector("img, table, hr, iframe, video, math, svg")) el.remove();
  });
}

/** The author's line above the text, when there is only one. */
export function bylineIn(root: Element): { at: Element; name: string } | null {
  const lang = guessLanguage(root.textContent ?? ""), line = (b: Element) => (/^(P|DIV|ADDRESS)$/.test(b.tagName) ? flat(b.textContent) : "");
  const at = soleByline(blocksOf(root), line, lang);
  return at ? { at, name: nameAfterBy(line(at), lang) } : null;
}

/**
 * Trims boilerplate at the start and end of an extracted article: newsletter and sign-up boxes, app ads,
 * cookie/privacy text, "related"/"more from" lists, skip links, reading-time and date labels. Never takes
 * more than a third of the text. `byline` is an author's line that is shown elsewhere and can go. Returns how many
 * blocks went.
 */
export function trimJunk(root: Element, byline: Element | null = null): number {
  let removed = 0;
  // Tiny chrome anywhere ("hide caption", "Advertisement").
  root.querySelectorAll("p, div, span, figcaption, li, h2, h3, h4, h5, h6, a, button").forEach((el) => {
    if (el.isConnected && el.children.length <= 1 && CHROME.test(flat(el.textContent))) { el.remove(); removed++; }
  });
  // The same block twice in a row (Readability's duplicated dek). Only at the beginning: further down it is a refrain,
  // or a question asked again.
  const bl = blocksOf(root);
  for (let i = 1; i < Math.min(bl.length, 4); i++) {
    const t = flat(bl[i].textContent);
    if (t.length > 20 && t === flat(bl[i - 1].textContent)) { bl[i].remove(); removed++; }
  }

  const total = textLen(root);
  const budget = Math.max(400, total / 3);

  // A heading in the last part that opens comments, an author box or related links: it and everything after it go.
  {
    const blocks = blocksOf(root);
    let before = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const t = flat(b.textContent);
      if (i > 0 && /^H[2-6]$/.test(b.tagName) && t.length < 80 && TAIL_HEADING.test(t) && !KEEP_HEADING.test(t) && before >= total * 0.55) {
        const rest = blocks.slice(i);
        if (rest.reduce((a, x) => a + textLen(x), 0) <= Math.max(400, total * 0.4)) {
          for (const x of rest.reverse()) if (x.isConnected) { removeWithWrapper(x, root); removed++; }
        }
        break;
      }
      before += t.length;
    }
  }

  // End: the earliest junk block in the last dozen after which there is only junk, short lines, links or images.
  let blocks = blocksOf(root);
  const n = blocks.length;
  for (let i = Math.max(1, n - 12); i < n; i++) {
    if (!isJunkBlock(blocks[i], "end") || !flat(blocks[i].textContent)) continue;
    const rest = blocks.slice(i + 1);
    const ok = rest.every((b) => isJunkBlock(b, "end") || textLen(b) < 160 || linkDensity(b) > 0.6 || isMedia(b));
    const size = blocks.slice(i).reduce((a, b) => a + textLen(b), 0);
    if (ok && size <= budget) {
      for (const b of blocks.slice(i).reverse()) if (b.isConnected) { removeWithWrapper(b, root); removed++; }
      break;
    }
  }
  // Leftover empty or junk blocks at the very end.
  for (let k = 0; k < 6; k++) {
    blocks = blocksOf(root);
    const last = blocks[blocks.length - 1];
    if (!last || blocks.length < 2 || !isJunkBlock(last, "end") || textLen(last) > budget) break;
    removeWithWrapper(last, root);
    removed++;
  }

  // The author's line, above the first long paragraph. It goes by itself: nothing near it goes with it.
  blocks = blocksOf(root);
  const at = byline ? blocks.indexOf(byline) : -1;
  if (at >= 0 && blocks.slice(0, at).every((b) => isMedia(b) || textLen(b) < 160)) { blocks[at].remove(); removed++; }

  // Start: junk labels before the article; short lines between two junk blocks go too. Images stay.
  blocks = blocksOf(root);
  let cut = -1;
  for (let i = 0; i < Math.min(blocks.length - 1, 10); i++) {
    const b = blocks[i];
    if (isJunkBlock(b, "start")) cut = i;
    else if (isMedia(b) || textLen(b) < 160) continue;
    else break;
  }
  if (cut >= 0) {
    const size = blocks.slice(0, cut + 1).reduce((a, b) => a + textLen(b), 0);
    if (size <= budget) {
      let seenJunk = false;
      for (let i = cut; i >= 0; i--) {
        const b = blocks[i];
        const junk = isJunkBlock(b, "start");
        if (junk || (seenJunk && !isMedia(b) && !/[.!?…।]["'”’»)]*$/.test(flat(b.textContent)) && i > 0 && isJunkBlock(blocks[i - 1], "start"))) {
          if (b.isConnected) { removeWithWrapper(b, root); removed++; }
        }
        seenJunk = seenJunk || junk;
      }
    }
  }
  pruneEmpty(root);
  return removed;
}
