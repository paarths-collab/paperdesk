// A page of a book, or a saved web page → a flat list of clean blocks: headings, paragraphs, lists, tables, pictures.
// Wrappers are dropped (the reader cuts long items between blocks), but links into them still find their place: a
// block carries the ids that were on it or on a wrapper that began with it. Spaces are tidied here once and for all,
// because highlights count letters.
import { formulaText } from "../extract/formula";
import { flat } from "../extract/text";
import { guessLanguage } from "./language";

/**
 * Where the run of `blanks` that ends at `end` begins. Counted from the end: a pattern such as /(<br>)+$/ is tried
 * again at every break in the text, and takes for ever on a file made of them.
 */
export function beforeBlanks(html: string, end: number, blanks: string[]): number {
  for (let blank; (blank = blanks.find((b) => end >= b.length && html.startsWith(b, end - b.length))); ) end -= blank.length;
  return end;
}

export interface Block {
  /** For "h" and "p", `html` goes between their tags. Anything else is "whole". A "gap" is an empty line. */
  kind: "h" | "p" | "whole" | "gap";
  /** 1 to 6 for headings, else 0. */
  level: number;
  html: string;
  text: string;
  ids: string[];
  /** The language of a passage in another one than the whole ("" says it is in the same, inside such a passage). */
  lang?: string;
  /** The title of the whole document, where a file says so. */
  title?: boolean;
}

export interface How {
  /** The id something gets in the item. */
  id(id: string): string;
  /** Where a link goes in the item. "" drops the link and keeps its words. */
  link(href: string): string;
  /** The <img> for a picture ("" leaves it out). */
  picture(el: Element): string;
  /** The tags a class stands for: ["em"] for one the style sheet slants. */
  styled(el: Element): string[];
  /** The heading level of a paragraph that is set as a heading, else 0. */
  heading(el: Element): number;
  /** What the style sheet does with an element: not shown, on a line of its own, or placed by itself. */
  layout?(el: Element): "" | "hidden" | "block" | "apart";
  /** The language of the whole, so that only words in another one are marked. */
  lang: string;
}

const words = (s: string) => new Set(s.split(" "));
const INLINE = words("A ABBR ACRONYM B BDI BDO BIG BR CITE CODE DEL DFN EM FONT I IMG INS KBD LABEL MARK MATH NOBR Q RB RP RT RTC RUBY S SAMP SMALL SPAN STRIKE STRONG SUB SUP SVG TIME TT U VAR WBR");
const KEEP = words("ABBR B CITE CODE DEL DFN EM I INS KBD MARK Q S SAMP SMALL STRONG SUB SUP U VAR");
const SAME: Record<string, string> = { TT: "code", STRIKE: "s", ACRONYM: "abbr" };
const DROP = words("AUDIO BUTTON CANVAS HEAD IFRAME INPUT LINK META NAV NOSCRIPT OBJECT SCRIPT SELECT STYLE TEMPLATE TEXTAREA TITLE VIDEO");
const BLOCKS = "p, div, h1, h2, h3, h4, h5, h6, ul, ol, dl, table, blockquote, pre, figure, section, article, aside, header, footer, main, hr, center";
/** A "quote" longer than this is only a wrapper, perhaps around a whole chapter. */
const QUOTE_MAX = 6000;

export const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escAttr = (s: string) => escText(s).replace(/"/g, "&quot;");
const isEl = (n: Node): n is Element => n.nodeType === 1;
const nameOf = (n: Element) => n.tagName.toUpperCase();
/** What a book says an element is for: "footnote", "pagebreak", "epigraph"… */
export const roleOf = (el: Element) => `${el.getAttribute("epub:type") ?? ""} ${(el.getAttribute("role") ?? "").replace("doc-", "")}`.trim();
const isInline = (n: Node) => n.nodeType === 3 || (isEl(n) && (INLINE.has(nameOf(n)) || /[:-]/.test(n.tagName)) && !n.querySelector(BLOCKS));
const isHidden = (el: Element, how: How) =>
  (el.hasAttribute("hidden") || /display\s*:\s*none/i.test(el.getAttribute("style") ?? "") || how.layout?.(el) === "hidden") && !/note/.test(`${roleOf(el)} ${el.getAttribute("class") ?? ""}`);
const idsOf = (el: Element) => (el.getAttribute("id") ? [el.getAttribute("id")!] : []);
const anchors = (ids: string[], how: Pick<How, "id">) => ids.map((id) => `<a id="${escAttr(how.id(id))}"></a>`).join("");

export const whole = (html: string, text: string, ids: string[] = []): Block => ({ kind: "whole", level: 0, html, text, ids });
export const GAP: Block = { kind: "gap", level: 0, html: "", text: "", ids: [] };
/** The ids of files that need no changing: the sanitiser puts "rd-" before them. */
export const SAME_IDS: Pick<How, "id"> = { id: (id) => id };

/** The words of a piece of clean HTML. */
export const plain = (html: string): string => html.replace(/<br>/g, "\n").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").trim();

/** The list of notes at the end, each with a way back to where it belongs ("" when there are none). */
export function notesHtml(notes: { html: string; back?: boolean }[]): string {
  const items = notes.map(({ html, back = true }, i) => {
    const link = back ? ` <a href="#ref${i + 1}">↩</a>` : "";
    return `<li id="note${i + 1}">${html.endsWith("</p>") ? html.replace(/<\/p>$/, () => `${link}</p>`) : html + link}</li>`;
  });
  return items.length ? `<h2>Notes</h2>\n<ol>${items.join("")}</ol>` : "";
}
/** The small number in the text that leads to note `n`. `first` is false when the text has led there before. */
export const noteMark = (n: number, first = true): string => `<sup><a${first ? ` id="ref${n}"` : ""} href="#note${n}">${n}</a></sup>`;

const base = (lang: string) => lang.split("-")[0].toLowerCase();
const saidLang = (el: Element) => (el.getAttribute("lang") || el.getAttribute("xml:lang") || "").replace(/_/g, "-");
/** The language an element is marked with: "" when that is the whole's own, nothing when it isn't marked. */
export const langOf = (el: Element, how: How): string | undefined => { const said = saidLang(el); return said ? (base(said) === base(how.lang) ? "" : said) : undefined; };
/** A mark on a passage that plainly is in the language of the whole is a slip of whatever made the file. */
export const marked = (b: Block, lang: string | undefined, how: Pick<How, "lang">): Block =>
  (b.lang !== undefined || lang === undefined ? b : { ...b, lang: lang && how.lang && guessLanguage(b.text) === base(how.lang) ? "" : lang });
const langAttr = (lang: string | undefined) => (lang ? ` lang="${escAttr(lang)}"` : "");

interface Run { html: string; text: string; ids: string[] }

/** The number or star of a note, which some books set apart only by its style. */
const NOTE = /^[[(]?(\d{1,3}|[*†‡§]{1,3}|[a-z])[\])]?$/i;

/** Words with their emphasis, links and pictures. Spaces are single, with none at the ends. Headings keep no links but notes. */
function runOf(nodes: Iterable<Node>, how: How, heading = false): Run {
  const out: string[] = [], text: string[] = [], ids: string[] = [];
  let space = true;
  const put = (html: string, plain = "") => { out.push(html); if (plain) text.push(plain); space = false; };
  const wrap = (open: string, el: Element, close: string) => {
    const at = out.push(open);
    el.childNodes.forEach(visit);
    if (out.length === at) out.pop(); else out.push(close);
  };
  function visit(n: Node): void {
    if (n.nodeType === 3) {
      // Soft hyphens and invisible marks would get in the way of searching and reading aloud.
      let t = (n.nodeValue ?? "").replace(/[\u00ad\u200b\u2060\ufeff]/g, "").replace(/[ \t\r\n\f]+/g, " ");
      if (space) t = t.replace(/^[ \u00a0]+/, "");
      if (t) { put(escText(t), t); space = /[ \u00a0]$/.test(t); }
      return;
    }
    if (!isEl(n) || DROP.has(nameOf(n)) || isHidden(n, how)) return;
    // A line break or a picture "shown as a block", which Calibre says of all of them, stays what it is.
    const layout = /^(BR|IMG|SVG)$/.test(nameOf(n)) ? "" : how.layout?.(n);
    // A line or a word the style sheet sets apart has no space of its own in the file.
    const apart = () => {
      if (space || (layout !== "block" && layout !== "apart")) return;
      if (layout === "block" && !heading) { put("<br>", "\n"); space = true; } else { put(" ", " "); space = true; }
    };
    apart();
    element(n);
    apart();
  }
  function element(n: Element): void {
    const tag = nameOf(n), id = n.getAttribute("id") || (tag === "A" && n.getAttribute("name")) || "";
    if (id && !text.length) ids.push(id); else if (id) out.push(anchors([id], how));
    if (/\bpagebreak\b/.test(roleOf(n)) || tag === "RP") return;
    if (tag === "BR") { if (!heading) put("<br>", "\n"); else if (!space) put(" ", " "); space = true; return; }
    if (tag === "IMG" || tag === "SVG") { picture(n); return; }
    // The sanitiser writes the formula out; under a prefix ("m:math") it wouldn't find it.
    if (tag === "MATH") { put(n.outerHTML, formulaText(n)); return; }
    if (tag.endsWith(":MATH")) { const t = formulaText(n); if (t) put(`<code>${escText(t)}</code>`, t); return; }
    if (tag === "RT") { const t = flat(n.textContent); if (t) put(`(${escText(t)})`, `(${t})`); return; }
    if (tag === "A") { link(n); return; }
    if (n.matches(BLOCKS) && !space) { put(" ", " "); space = true; }
    const tags = KEEP.has(tag) ? [tag.toLowerCase()] : SAME[tag] ? [SAME[tag]] : how.styled(n);
    const said = saidLang(n), title = tag === "ABBR" && n.getAttribute("title"), other = said && how.lang && base(said) !== base(how.lang);
    // Words in another language keep a mark even where nothing else is special about them.
    if (!tags.length) { if (other) wrap(`<span lang="${escAttr(said)}">`, n, "</span>"); else n.childNodes.forEach(visit); return; }
    wrap(`<${tags[0]}${other ? ` lang="${escAttr(said)}"` : ""}${title ? ` title="${escAttr(title)}"` : ""}>${tags.slice(1).map((t) => `<${t}>`).join("")}`, n, [...tags].reverse().map((t) => `</${t}>`).join(""));
  }
  function picture(el: Element): void {
    const alt = flat(el.getAttribute("alt")), next = el.nextSibling?.textContent ?? el.parentElement?.nextSibling?.textContent ?? "";
    // A drawn first letter with the rest of its word behind it is a letter.
    if (/^\p{L}$/u.test(alt) && /^\p{L}/u.test(next)) { put(alt, alt); return; }
    const html = how.picture(el);
    if (html) put(html);
  }
  function link(a: Element): void {
    const href = a.getAttribute("href"), to = href ? how.link(href) : "", note = !!to && !space && to.startsWith("#") && NOTE.test(flat(a.textContent));
    if (!to || (heading && !note)) { a.childNodes.forEach(visit); return; }
    const raise = note && !a.closest("sup") && !a.querySelector("sup");
    wrap(`${raise ? "<sup>" : ""}<a href="${escAttr(to)}">`, a, `</a>${raise ? "</sup>" : ""}`);
  }
  for (const n of nodes) visit(n);
  // Spaces and breaks before the closing tags at the end go, and spaces before any break.
  const all = out.join("");
  let tags = all.length;
  for (let open; tags && (open = all.lastIndexOf("</", tags - 1)) >= 0 && /^<\/\w+>$/.test(all.slice(open, tags)); ) tags = open;
  const html = (all.slice(0, beforeBlanks(all, tags, [" ", "\u00a0", "<br>"])) + all.slice(tags)).replace(/[ \u00a0]+(<br>)?/g, (run, br?: string) => br ?? run);
  return { html, text: text.join("").replace(/[ \u00a0]+\n/g, "\n").trim(), ids };
}

/** What goes inside a list item, a cell, a quote or a note. A paragraph on its own loses its tags, more of them are kept. */
export function inner(blocks: Block[], how: Pick<How, "id">): { html: string; text: string } {
  const list = blocks.filter((b) => b.kind !== "gap"), text = list.map((b) => b.text).filter(Boolean).join("\n");
  const [first, ...rest] = list, alone = first?.kind === "p" && rest.every((b) => /^<[uo]l\b/.test(b.html));
  return { html: alone ? anchors(first.ids, how) + first.html + rest.map((b) => blockHtml(b, how)).join("") : list.map((b) => blockHtml(b, how)).join(""), text };
}
const insideOf = (el: Element, how: How) => inner([...walk(el, how, [])], how);

const LETTERS: Record<string, string> = { "lower-alpha": "a", "lower-latin": "a", "upper-alpha": "A", "upper-latin": "A", "lower-roman": "i", "upper-roman": "I" };
/** "a" for a list that counts a, b, c, "i" for i, ii, iii: the text refers to its items that way. Nothing for 1, 2, 3. */
const countsIn = (el: Element): string => /^[aAiI]$/.exec(el.getAttribute("type") ?? "")?.[0] ?? LETTERS[/list-style(?:-type)?\s*:[^;]*?\b((?:lower|upper)-(?:alpha|latin|roman))/i.exec(el.getAttribute("style") ?? "")?.[1].toLowerCase() ?? ""] ?? "";

/** The items of a numbered list. A numbered list inside it would count a, b, c in the reader: where the file has 1, 2, 3 there too, it says so. */
export const numbered = (items: string): string => items.replace(/<ol(?! type=)/g, '<ol type="1"');

function listOf(el: Element, how: How, ids: string[]): Block | null {
  const tag = nameOf(el).toLowerCase(), items: string[] = [], text: string[] = [], own = [...el.children].filter((c) => !isHidden(c, how));
  // A list around nothing but another list only moves it to the right.
  if (own.length === 1 && /^[UO]L$/.test(nameOf(own[0]))) return listOf(own[0], how, [...ids, ...idsOf(own[0])]);
  for (const li of own) {
    const name = nameOf(li), sub = name === "UL" || name === "OL" ? listOf(li, how, idsOf(li)) : null, inside = sub ? { html: blockHtml(sub, how), text: sub.text } : insideOf(li, how);
    if (!inside.html) continue;
    const lang = sub ? "" : langAttr(langOf(li, how));
    text.push(inside.text);
    // A list straight inside a list belongs to the item before it.
    if (sub && items.length) { items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, () => `${inside.html}</li>`); continue; }
    const as = tag === "dl" ? (name === "DT" || name === "DD" ? name.toLowerCase() : "") : "li", [id] = idsOf(li);
    // A number the book gives one item of its own.
    const value = as === "li" && tag === "ol" && /^\d+$/.test(li.getAttribute("value") ?? "") ? ` value="${li.getAttribute("value")}"` : "";
    items.push(as ? `<${as}${id && !sub ? ` id="${escAttr(how.id(id))}"` : ""}${value}${lang}>${inside.html}</${as}>` : inside.html);
  }
  const start = /^\d+$/.test(el.getAttribute("start") ?? "") ? ` start="${el.getAttribute("start")}"` : "", type = tag === "ol" ? countsIn(el) : "";
  return items.length ? whole(`<${tag}${type && ` type="${type}"`}${start}>${tag === "ol" ? numbered(items.join("")) : items.join("")}</${tag}>`, text.join("\n"), ids) : null;
}

const cellsOf = (row: Element) => [...row.children].filter((c) => /^T[HD]$/i.test(c.tagName));
function tableOf(el: Element, rows: Element[], how: How, ids: string[]): Block {
  const text: string[] = [];
  const row = (r: Element) => {
    const cells = cellsOf(r).map((c) => ({ c, ...insideOf(c, how) }));
    text.push(cells.map((c) => c.text).join("\t"));
    return `<tr>${cells.map(({ c, html }) => {
      const spans = ["colspan", "rowspan"].map((a) => (Number(c.getAttribute(a)) > 1 ? ` ${a}="${Number(c.getAttribute(a))}"` : "")).join("");
      return `<${nameOf(c).toLowerCase()}${spans}${langAttr(langOf(c, how))}>${html}</${nameOf(c).toLowerCase()}>`;
    }).join("")}</tr>`;
  };
  const caption = [...el.children].find((c) => nameOf(c) === "CAPTION"), title = caption && insideOf(caption, how).html;
  const isHead = (r: Element) => nameOf(r.parentElement!) === "THEAD", head = rows.filter(isHead).map(row).join(""), body = rows.filter((r) => !isHead(r)).map(row).join("");
  return whole(`<table>${title ? `<caption>${title}</caption>` : ""}${head ? `<thead>${head}</thead>` : ""}<tbody>${body}</tbody></table>`, text.join("\n"), ids);
}

/** Pictures with the words that belong to them, or null when none of them can be shown. */
function figureOf(el: Element, how: How, ids: string[]): Block | null {
  const pictures = [...el.querySelectorAll("img, svg")].map((p) => how.picture(p)).join("");
  if (!pictures) return null;
  const said = [...el.childNodes].filter((n) => flat(n.textContent)).map((n) => (isEl(n) ? insideOf(n, how) : runOf([n], how))).filter((x) => x.text);
  const caption = said.map((x) => x.html.replace(/<img\b[^>]*>/g, "")).join(" ");
  return whole(`<figure>${pictures}${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure>`, said.map((x) => x.text).join("\n"), ids);
}
/** A picture inside a heading, with its caption: taken out, to stand below it. A drawn first letter stays. */
function pictureInHeading(h: Element, how: How): Block | null {
  const pictures = [...h.querySelectorAll("img, svg")].filter((p) => flat(p.getAttribute("alt")).length !== 1);
  if (!pictures.length) return null;
  const said = h.querySelector('[class*="caption" i]'), caption = said && flat(said.textContent).length < flat(h.textContent).length ? insideOf(said, how) : null;
  if (caption) said!.remove();
  const html = pictures.map((p) => { p.remove(); return how.picture(p); }).join("");
  return html || caption?.html ? whole(`<figure>${html}${caption?.html ? `<figcaption>${caption.html}</figcaption>` : ""}</figure>`, caption?.text ?? "") : null;
}
const isFigure = (el: Element) => !!el.querySelector("img, svg") && !el.querySelector("table, ul, ol, pre, h1, h2, h3, h4, h5, h6") && flat(el.textContent).length < 600 &&
  (nameOf(el) === "FIGURE" || /(^|[\s_-])(fig|figure|image|img|illus\w*|photo|picture|plate)([\s_\d-]|$)/i.test(el.className) || !!el.querySelector('[class*="caption" i]'));
const isQuote = (el: Element) => (nameOf(el) === "BLOCKQUOTE" || /(^|[\s_-])(block-?quotes?|extract|epigraph)([\s_\d-]|$)/i.test(el.className) || /\bepigraph\b/.test(roleOf(el))) && (el.textContent ?? "").length < QUOTE_MAX;

/** A quote, or null when there is nothing in it. */
function quoteOf(el: Element, how: How, ids: string[]): Block | null {
  const own = nameOf(el) === "P" ? runOf(el.childNodes, how) : { ...insideOf(el, how), ids: [] };
  if (!own.html) return null;
  // Quotes in quotes are often there for the indent alone: one is enough.
  if (/^<blockquote>(?:(?!<blockquote)[\s\S])*<\/blockquote>$/.test(own.html)) return whole(own.html, own.text, [...ids, ...own.ids]);
  return whole(`<blockquote>${/^<(p|ul|ol|dl|h\d|figure|pre|table|blockquote)\b/.test(own.html) ? own.html : `<p>${own.html}</p>`}</blockquote>`, own.text, [...ids, ...own.ids]);
}

/** The blocks in an element, in order. `ids` are those of wrappers still waiting for their first block. */
export function* walk(root: Element, how: How, ids: string[]): Generator<Block> {
  const waiting = () => ids.splice(0);
  /** A run of words between blocks, or a paragraph's own. */
  function runBlock(nodes: Iterable<Node>, level = 0): Block {
    const r = runOf(nodes, how, level > 0);
    ids.push(...r.ids);
    if (!r.text && /<img\b/.test(r.html)) return whole(`<figure>${r.html}</figure>`, "", waiting());
    return r.text ? { kind: level ? "h" : "p", level, html: r.html, text: level ? flat(r.text) : r.text, ids: waiting() } : GAP;
  }
  let run: Node[] = [];
  const flush = (): Block[] => {
    const nodes = run.splice(0);
    if (!nodes.some((n) => isEl(n) || flat(n.nodeValue))) return [];
    const block = runBlock(nodes);
    // Only a line break leaves an empty line, not a place to link to or a picture that can't be shown.
    return block.kind === "gap" && !nodes.some((n) => isEl(n) && (nameOf(n) === "BR" || n.querySelector("br"))) ? [] : [block];
  };
  /** The blocks of one element that stands among others. */
  function* element(n: Element, tag: string): Generator<Block> {
    if (/^H[1-6]$/.test(tag)) {
      // A heading that is a picture: its description is the heading.
      const alt = flat(n.textContent) ? "" : flat(n.querySelector("img")?.getAttribute("alt")), picture = alt ? null : pictureInHeading(n, how);
      yield alt ? { kind: "h", level: Number(tag[1]), html: escText(alt), text: alt, ids: waiting() } : runBlock(n.childNodes, Number(tag[1]));
      if (picture) yield picture;
      return;
    }
    if (tag === "UL" || tag === "OL" || tag === "DL") { const b = listOf(n, how, waiting()); if (b) yield b; return; }
    if (tag === "HR") { yield whole("<hr>", "", waiting()); return; }
    if (tag === "PRE") {
      const t = (n.textContent ?? "").replace(/^\n/, "").trimEnd();
      if (t) yield whole(`<pre>${escText(t)}</pre>`, t, waiting());
      return;
    }
    if (tag === "TABLE") {
      const rows = [...n.querySelectorAll("tr")].filter((r) => r.closest("table") === n);
      if (rows.some((r) => cellsOf(r).length > 1)) { yield tableOf(n, rows, how, waiting()); return; }
      // Tables of one column only place things: what is in them reads better as ordinary paragraphs.
      for (const cell of rows.flatMap(cellsOf)) { ids.push(...idsOf(cell)); yield* walk(cell, how, ids); }
      return;
    }
    const special = isFigure(n) ? figureOf(n, how, [...ids]) : isQuote(n) ? quoteOf(n, how, [...ids]) : null;
    if (special) { waiting(); yield special; } else if (tag === "P") yield runBlock(n.childNodes, how.heading(n)); else yield* walk(n, how, ids);
  }
  for (const n of root.childNodes) {
    if (isInline(n)) { run.push(n); continue; }
    if (!isEl(n)) continue;
    yield* flush();
    const tag = nameOf(n);
    if (DROP.has(tag) || isHidden(n, how)) continue;
    ids.push(...idsOf(n));
    const lang = langOf(n, how);
    for (const b of element(n, tag)) yield marked(b, lang, how);
  }
  yield* flush();
}

/** A block as HTML. Its first id goes on it, any others on small anchors at the start of its words. */
export function blockHtml(b: Block, how: Pick<How, "id">): string {
  if (b.kind === "gap") return "";
  const [first, ...more] = b.ids, id = first ? ` id="${escAttr(how.id(first))}"` : "";
  if (b.kind !== "whole") { const tag = b.kind === "h" ? `h${b.level}` : "p"; return `<${tag}${id}${langAttr(b.lang)}>${anchors(more, how)}${b.html}</${tag}>`; }
  const html = more.length ? b.html.replace(/^(?:<(?:ul|ol|dl|blockquote|table|thead|tbody|tr)\b[^>]*>)*<(?:li|dt|dd|p|td|th|h\d|pre|figure|caption)\b[^>]*>/, (open) => open + anchors(more, how)) : b.html;
  return html.replace(/^<\w+/, (open) => open + id + langAttr(b.lang));
}
