import DOMPurify, { type Config } from "dompurify";
import { formulaText } from "./formula";
import { isTrackingPixel } from "./images";
import { cleanMath, MATH_ATTR, MATH_TAGS } from "./mathml";
import { esc } from "./text";
import { absolutize } from "./url";

// A strict profile for article HTML: text structure, links, images, tables, footnotes and formulas, nothing active.
const ALLOWED_TAGS = [
  "p", "br", "hr", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "dl", "dt", "dd", "blockquote", "q", "pre", "code",
  "kbd", "samp", "var", "em", "strong", "b", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup", "abbr", "cite",
  "time", "dfn", "a", "img", "figure", "figcaption", "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot",
  "tr", "th", "td", "div", "section", "details", "summary",
  // Only for words in another language than the rest, so that they can be said right; without "lang" it is unwrapped.
  "span",
  ...MATH_TAGS,
];
/** Pictures from a file: where one is in the original (reader/assets.ts fills it in from there) and the space it needs. */
const PICTURE_ATTR = ["data-asset", "width", "height"];
const ALLOWED_ATTR = ["href", "src", "alt", "title", "id", "colspan", "rowspan", "scope", "headers", "start", "value", "reversed", "type", "lang", "dir", "datetime", ...PICTURE_ATTR];
const MATHML = "http://www.w3.org/1998/Math/MathML";
const CONFIG: Config = {
  ALLOWED_TAGS,
  ALLOWED_ATTR: [...ALLOWED_ATTR, ...MATH_ATTR],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#)/i,
  // DOMPurify tests every other attribute's value against the URI rule unless it is marked URI-safe.
  ADD_URI_SAFE_ATTR: ["colspan", "rowspan", "scope", "headers", "start", "value", "reversed", "type", "lang", "dir", "datetime", ...PICTURE_ATTR, ...MATH_ATTR],
  FORBID_TAGS: ["script", "style", "iframe", "form", "object", "embed", "svg", "input", "button", "textarea", "select", "video", "audio", "source", "track", "canvas", "noscript", "template", "link", "meta", "base"],
  KEEP_CONTENT: true,
};

const IMG_SRC = /^(?:https?:\/\/|data:image\/(?:png|jpe?g|gif|webp|avif|bmp);)/i;
/** Drawings (SVG) only as the picture of an imported file, where scripts and outside links in them do nothing. */
const DRAWING = /^data:image\/svg\+xml[;,]/i;
const HREF = /^(?:https?:\/\/|mailto:|#)/i;
const ID_PREFIX = "rd-";

let purifier: ReturnType<typeof DOMPurify> | null = null;
function purify() {
  if (purifier) return purifier;
  const p = DOMPurify(window);
  p.addHook("uponSanitizeAttribute", (node, ev) => {
    const v = ev.attrValue || "";
    // What sets out a formula means nothing anywhere else.
    if ((node as Element).namespaceURI === MATHML) { if (ev.attrName !== "id" && !MATH_ATTR.includes(ev.attrName)) ev.keepAttr = false; if (ev.attrName !== "id") return; }
    else if (MATH_ATTR.includes(ev.attrName) && !ALLOWED_ATTR.includes(ev.attrName)) ev.keepAttr = false;
    if (PICTURE_ATTR.includes(ev.attrName)) {
      const own = (node as Element).tagName === "IMG" && (node as Element).hasAttribute("data-asset");
      ev.keepAttr = own && (ev.attrName === "data-asset" || /^\d{1,5}$/.test(v));
    }
    // Lists that count a, b, c or i, ii, iii: the text refers to them that way.
    if (ev.attrName === "type") ev.keepAttr = (node as Element).tagName === "OL" && /^[1aAiI]$/.test(v);
    // Footnote anchors: ids are prefixed so they can't clash with the app's own ids.
    if (ev.attrName === "id") ev.attrValue = v && !v.startsWith(ID_PREFIX) ? ID_PREFIX + v : v;
    if (ev.attrName === "href" && v.startsWith("#") && v.length > 1 && !v.startsWith("#" + ID_PREFIX)) ev.attrValue = "#" + ID_PREFIX + v.slice(1);
  });
  p.addHook("afterSanitizeAttributes", (node) => {
    const el = node as Element;
    if (!el.tagName) return;
    const tag = el.tagName.toUpperCase();
    if (tag === "A") {
      const href = el.getAttribute("href") || "";
      if (href && !HREF.test(href)) el.removeAttribute("href");
      if (/^https?:/i.test(el.getAttribute("href") || "")) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      }
    } else if (tag === "IMG") {
      const src = el.getAttribute("src") || "", asset = el.hasAttribute("data-asset");
      if (!IMG_SRC.test(src) && !(asset && DRAWING.test(src))) {
        if (!asset) { el.remove(); return; }
        el.removeAttribute("src");
      }
      // A secure page asks for https by itself. Elsewhere the security policy would leave an empty frame.
      else if (/^http:/i.test(src)) el.setAttribute("src", src.replace(/^http:/i, "https:"));
      el.setAttribute("loading", "lazy");
      el.setAttribute("decoding", "async");
      el.setAttribute("referrerpolicy", "no-referrer");
    }
  });
  purifier = p;
  return p;
}

const VIDEO_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com|wistia\.(com|net)|jwplayer\.com|jwplatform\.com|brightcove\.(net|com)|twitch\.tv|tiktok\.com|loom\.com|ted\.com|streamable\.com|rumble\.com|bilibili\.com|nicovideo\.jp)$/i;

/** A watchable page for an embed address (YouTube and Vimeo players become their normal pages). */
export function embedLink(src: string): string {
  let u: URL;
  try { u = new URL(src); } catch { return ""; }
  if (!/^https?:$/.test(u.protocol)) return "";
  const yt = u.hostname.match(/(^|\.)youtube(-nocookie)?\.com$/i) && u.pathname.match(/^\/embed\/([\w-]{6,})/);
  if (yt) return `https://www.youtube.com/watch?v=${yt[1]}`;
  const vm = /(^|\.)player\.vimeo\.com$/i.test(u.hostname) && u.pathname.match(/^\/video\/(\d+)/);
  if (vm) return `https://vimeo.com/${vm[1]}`;
  return u.href;
}

function isVideo(el: Element, link: string): boolean {
  if (/^(VIDEO)$/i.test(el.tagName)) return true;
  try { return VIDEO_HOST.test(new URL(link).hostname); } catch { return false; }
}

/** Structural clean-up DOMPurify can't do: embeds become links, math becomes a line of text, h1 becomes h2. */
function prepare(doc: Document, base: string): void {
  const body = doc.body;
  // Old-style footnote targets (<a name="f1n">): keep them as ids so "#f1n" links still land.
  body.querySelectorAll("a[name]:not([id])").forEach((a) => {
    const name = a.getAttribute("name") || "";
    if (name && !doc.getElementById(name) && !doc.getElementById("rd-" + name)) a.setAttribute("id", name);
  });
  body.querySelectorAll("nav, form, button, input, select, textarea, label, script, style, noscript, template, svg").forEach((n) => n.remove());
  // Only imported files have pictures of their own; on a page from the web the same name means something else.
  if (base) body.querySelectorAll("[data-asset]").forEach((n) => n.removeAttribute("data-asset"));

  // Pictures that are only there to tell their site who is reading. Here their sizes can still be seen.
  body.querySelectorAll("img:not([data-asset])").forEach((img) => { if (isTrackingPixel(img)) img.remove(); });

  // "value" is let through for the number of one item in a numbered list, and for nothing else.
  body.querySelectorAll("[value]").forEach((el) => { if (el.tagName !== "LI" || !/^\d+$/.test(el.getAttribute("value")!)) el.removeAttribute("value"); });

  // Math: a formula is drawn from a safe copy of its MathML. Where there is nothing to draw, it stays a line of
  // text (its TeX source when there is one).
  body.querySelectorAll("math").forEach((m) => {
    if (m.parentElement?.closest("math")) return;
    const safe = cleanMath(m, doc);
    if (safe) {
      // One set on a line of its own gets a paragraph, unless it is inside one already.
      if (safe.getAttribute("display") === "block" && !m.parentElement!.closest("p, li, td, th, dd, figcaption, h1, h2, h3, h4, h5, h6")) {
        const p = doc.createElement("p");
        p.append(safe);
        m.replaceWith(p);
      } else m.replaceWith(safe);
      return;
    }
    const text = formulaText(m);
    if (!text) { m.remove(); return; }
    const code = doc.createElement("code");
    code.textContent = text;
    if (m.getAttribute("display") === "block") {
      const p = doc.createElement("p");
      p.append(code);
      m.replaceWith(p);
    } else m.replaceWith(code);
  });

  // Videos and embeds: a plain paragraph with a link, so nothing is silently lost.
  body.querySelectorAll("iframe, video, embed, object, audio").forEach((el) => {
    if (el.parentElement?.closest("iframe, video, embed, object, audio")) return;
    const raw = el.getAttribute("src") || el.getAttribute("data-src") || el.getAttribute("data") ||
      el.querySelector("source[src]")?.getAttribute("src") || "";
    const link = embedLink(absolutize(raw, base));
    if (!link || el.tagName === "AUDIO" && !link) { el.remove(); return; }
    const p = doc.createElement("p");
    const a = doc.createElement("a");
    a.setAttribute("href", link);
    a.textContent = link;
    p.append(doc.createTextNode(isVideo(el, link) ? "Video: " : el.tagName === "AUDIO" ? "Audio: " : "Embedded content: "), a);
    // A paragraph can't sit inside a paragraph: put it after the enclosing one.
    const holder = el.closest("p");
    if (holder && holder !== p) { holder.after(p); el.remove(); } else el.replaceWith(p);
  });

  body.querySelectorAll("h1").forEach((h) => {
    const h2 = doc.createElement("h2");
    h2.append(...Array.from(h.childNodes));
    h.replaceWith(h2);
  });
  // Containers DOMPurify would unwrap become divs, so their text doesn't run together.
  body.querySelectorAll("article, main, header, footer, aside, center, hgroup, address").forEach((el) => {
    const d = doc.createElement("div");
    d.append(...Array.from(el.childNodes));
    el.replaceWith(d);
  });
}

const BLOCKS = "p, h2, h3, h4, h5, h6, ul, ol, dl, blockquote, pre, table, figure, div, section, details, hr";

const INLINE = new Set(["A", "ABBR", "B", "CITE", "CODE", "DEL", "DFN", "EM", "I", "INS", "KBD", "MARK", "Q", "S", "SAMP", "SMALL", "SPAN", "STRONG", "SUB", "SUP", "TIME", "U", "VAR", "IMG", "BR", "FONT", "math"]);
const isInline = (n: Node) => n.nodeType === 3 || (n.nodeType === 1 && INLINE.has((n as Element).tagName));
const isBr = (n: Node | null) => !!n && n.nodeType === 1 && (n as Element).tagName === "BR";

/** Text and inline elements sitting between blocks (or split by <br><br>) become paragraphs. */
export function paragraphize(doc: Document): void {
  const containers = [doc.body, ...Array.from(doc.body.querySelectorAll("div, section, blockquote, details, dd, td, th, li"))];
  for (const c of containers) {
    const kids = Array.from(c.childNodes);
    const mixed = kids.some((k) => k.nodeType === 1 && !INLINE.has((k as Element).tagName));
    const brbr = kids.some((k, i) => isBr(k) && kids.slice(i + 1).find((n) => !(n.nodeType === 3 && !(n.nodeValue || "").trim())) && isBr(kids.slice(i + 1).find((n) => !(n.nodeType === 3 && !(n.nodeValue || "").trim())) || null));
    if (!mixed && !(brbr && c.tagName !== "LI" && c.tagName !== "TD" && c.tagName !== "TH")) continue;
    let run: Node[] = [];
    const flush = () => {
      while (run.length && (isBr(run[0]) || (run[0].nodeType === 3 && !(run[0].nodeValue || "").trim()))) run.shift();
      while (run.length && (isBr(run[run.length - 1]) || (run[run.length - 1].nodeType === 3 && !(run[run.length - 1].nodeValue || "").trim()))) run.pop();
      const text = run.map((n) => n.textContent || "").join("").trim();
      if (text) {
        const p = doc.createElement("p");
        run[0].parentNode!.insertBefore(p, run[0]);
        for (const n of run) p.append(n);
      }
      run = [];
    };
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k.nodeType === 8) continue;
      if (!isInline(k)) { flush(); continue; }
      if (isBr(k)) {
        let j = i + 1;
        while (j < kids.length && kids[j].nodeType === 3 && !(kids[j].nodeValue || "").trim()) j++;
        if (isBr(kids[j] || null)) { flush(); i = j; continue; }
      }
      run.push(k);
    }
    flush();
  }
}

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "DL", "BLOCKQUOTE", "PRE", "FIGURE", "TABLE", "DIV", "SECTION", "DETAILS", "HR"]);
const blank = (n: Node | null) => !!n && n.nodeType === 3 && !(n.nodeValue || "").trim();
const sibling = (n: Node, dir: "previousSibling" | "nextSibling") => { let x = n[dir]; while (x && (blank(x) || x.nodeType === 8)) x = x[dir]; return x; };
const isBlockEl = (n: Node | null) => !n || (n.nodeType === 1 && BLOCK_TAGS.has((n as Element).tagName));

/** <br> between or around blocks (paulgraham.com puts one after every paragraph) is dropped; 2+ <br> in a paragraph split it. */
export function fixLineBreaks(doc: Document): void {
  doc.body.querySelectorAll("br").forEach((br) => {
    const parent = br.parentElement;
    if (!parent || !(parent === doc.body || BLOCK_TAGS.has(parent.tagName) || /^(LI|TD|TH|DD|FIGURE|BLOCKQUOTE)$/.test(parent.tagName)) || parent.tagName === "P" || parent.tagName === "PRE") return;
    if (isBlockEl(sibling(br, "previousSibling")) || isBlockEl(sibling(br, "nextSibling"))) br.remove();
  });
  for (const p of Array.from(doc.body.querySelectorAll("p"))) {
    if (!p.querySelector(":scope > br")) continue;
    const parts: Node[][] = [[]];
    const kids = Array.from(p.childNodes);
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (isBr(k)) {
        let j = i + 1;
        while (j < kids.length && blank(kids[j])) j++;
        if (isBr(kids[j] || null)) {
          while (j < kids.length && (isBr(kids[j]) || blank(kids[j]))) j++;
          parts.push([]);
          i = j - 1;
          continue;
        }
      }
      parts[parts.length - 1].push(k);
    }
    const trim = (run: Node[]) => {
      while (run.length && (isBr(run[0]) || blank(run[0]))) run.shift();
      while (run.length && (isBr(run[run.length - 1]) || blank(run[run.length - 1]))) run.pop();
      return run;
    };
    const runs = parts.map(trim).filter((r) => r.some((n) => (n.textContent || "").trim() || (n.nodeType === 1 && (n as Element).querySelector?.("img")) || (n as Element).tagName === "IMG"));
    if (runs.length < 2 && runs.length === parts.length) { if (runs[0]) { p.replaceChildren(...runs[0]); } continue; }
    const out = runs.map((r) => { const q = doc.createElement("p"); q.append(...r); return q; });
    if (out.length) p.replaceWith(...out); else p.remove();
  }
}

function tidy(doc: Document): void {
  const body = doc.body;
  paragraphize(doc);
  fixLineBreaks(doc);
  // Layout divs holding only inline text become paragraphs.
  Array.from(body.querySelectorAll("div, section")).reverse().forEach((d) => {
    if (d.querySelector(BLOCKS) || !(d.textContent || "").trim()) return;
    if (d.closest("li, td, th, figcaption, blockquote, dd, summary")) return;
    const p = doc.createElement("p");
    p.append(...Array.from(d.childNodes));
    d.replaceWith(p);
  });
  body.querySelectorAll("p, figure, figcaption, h2, h3, h4, h5, h6, li, blockquote, div, section").forEach((el) => {
    if (!(el.textContent || "").trim() && !el.querySelector("img, hr, br, table")) el.remove();
  });
  body.querySelectorAll("span:not([lang])").forEach((s) => s.replaceWith(...Array.from(s.childNodes)));
  body.querySelectorAll("a:not([href])").forEach((a) => { if (!a.getAttribute("id")) a.replaceWith(...Array.from(a.childNodes)); });
}

/**
 * Cleans article HTML for storage and display. Safe to run again on its own output (it is also run at render time).
 * `base` (the page address) makes relative links and images absolute; without it they are dropped.
 */
export function sanitizeArticle(html: string, base = ""): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${html}</body></html>`, "text/html");
  if (base) absolutizeTree(doc.body, base);
  prepare(doc, base);
  const clean = purify().sanitize(doc.body.innerHTML, { ...CONFIG, RETURN_DOM: false }) as unknown as string;
  const out = new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${clean}</body></html>`, "text/html");
  tidy(out);
  return out.body.innerHTML.trim();
}

/** Makes src/href absolute against `base`; links to a spot on the same page (`pageUrl`) become "#id". */
export function absolutizeTree(root: Element, base: string, pageUrl = base): void {
  let page = "";
  try { const u = new URL(pageUrl); u.hash = ""; page = u.href; } catch { /* no base */ }
  root.querySelectorAll("img[src], iframe[src], video[src], source[src], embed[src], audio[src]").forEach((el) => {
    const v = el.getAttribute("src") || "";
    if (/^data:/i.test(v)) return;
    const abs = absolutize(v, base);
    if (abs) el.setAttribute("src", abs);
    else el.removeAttribute("src");
  });
  root.querySelectorAll("a[href]").forEach((a) => {
    const v = (a.getAttribute("href") || "").trim();
    if (v.startsWith("#")) return;
    if (/^(javascript|vbscript|data):/i.test(v)) { a.removeAttribute("href"); return; }
    const abs = absolutize(v, base);
    if (!abs) { a.removeAttribute("href"); return; }
    try {
      const u = new URL(abs);
      if (u.hash && page) {
        const h = u.hash;
        u.hash = "";
        if (u.href === page) { a.setAttribute("href", h); return; }
      }
    } catch { /* keep */ }
    a.setAttribute("href", abs);
  });
}

/** Escaped text in a paragraph (used for fallbacks). */
export const para = (s: string): string => `<p>${esc(s)}</p>`;
