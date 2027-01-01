// Markdown → a reading item: headings, lists (nested, with tasks), quotes, code, tables, notes and the block of
// facts ("front matter") at the top. HTML in between is read the way pages of a book are.
import { isTrackingPixel } from "../extract/images";
import { flat, normalizeDate } from "../extract/text";
import { blockHtml, escAttr, escText, inner, noteMark, notesHtml, numbered, plain, SAME_IDS, walk, whole, type Block, type How } from "./blocks";
import { loose, scenes } from "./chapters";
import { collector, type Converted } from "./collect";
import { languageOf } from "./language";
import { inline, nameOf, type Around } from "./markdown-inline";
import { startWork, type Work } from "./steps";
import { authorUnder, dropRepeats, firstTitle } from "./title";
import { parsePage, titleFromName } from "./xml";

// ── The facts at the top ─────────────────────────────────────────────

/** "title: …", "tags: [a, b]" or a list below the name. Only the simple shapes people write by hand. */
export function frontMatter(text: string): { about: Map<string, string[]>; rest: string } {
  const about = new Map<string, string[]>(), found = /^(---|\+\+\+)[ \t]*\n([\s\S]*?)\n(?:\1|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (!found || !/^[\w-]+\s*[:=]/m.test(found[2])) return { about, rest: text };
  const clean = (s: string) => s.trim().replace(/^(["'])(.*)\1$/s, "$2").trim();
  let name = "";
  for (const line of found[2].split("\n")) {
    const key = /^([\w-]+)\s*[:=]\s*(.*)$/.exec(line);
    if (key) {
      name = key[1].toLowerCase();
      const value = key[2].replace(/\s+#\s.*$/, ""), list = /^\[(.*)\]$/.exec(value);
      about.set(name, /^[|>][+-]?$/.test(value) ? [] : (list ? list[1].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/) : [value]).map(clean).filter(Boolean));
    } else if (name && line.trim()) {
      const item = /^\s*-\s+(?:name:\s*)?(.*)$/.exec(line), list = about.get(name)!;
      if (item) list.push(clean(item[1])); else if (!/^\s+[\w-]+:/.test(line)) list.push([list.pop() ?? "", clean(line)].join(" ").trim());
    }
  }
  return { about, rest: text.slice(found[0].length) };
}

// ── Blocks ───────────────────────────────────────────────────────────

const isBlank = (l: string | undefined) => !l?.trim();
/** Tabs at the start of a line as spaces, to the next multiple of four. */
const untab = (l: string) => { const [start] = /^[ \t]*/.exec(l)!; return start.includes("\t") ? " ".repeat([...start].reduce((n, c) => (c === "\t" ? n + 4 - (n % 4) : n + 1), 0)) + l.slice(start.length) : l; };
const indentOf = (l: string) => /^ */.exec(l)![0].length;
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/, HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/, RULE = /^ {0,3}(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/, QUOTE = /^ {0,3}>/;
const HTML = /^ {0,3}<(?:!--|\/?(?:address|article|aside|audio|blockquote|center|details|dialog|div|dl|dt|dd|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|iframe|main|nav|ol|p|pre|script|section|style|summary|table|tbody|td|tfoot|th|thead|tr|ul|li|video)\b)/i;
/** A line of "=" or "-" under a line makes that a heading. */
const UNDER = /^ {0,3}(=+|-{2,})\s*$/;
const DIVIDER = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
/** A formula set on lines of its own, from "$$" or "\[" on. */
const DISPLAY = /^ {0,3}(\$\$|\\\[(?!\[))/;
const NOTE = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/, LINK = /^ {0,3}\[([^\]^][^\]]*)\]:\s*<?([^\s<>]+)>?(?:\s+["'(](.*)["')])?\s*$/;

/** The start of a list item: its sign, and how far its words are in. */
function itemAt(line: string): { indent: number; inside: number; sign: string; n: number; rest: string } | null {
  const m = /^( *)([-*+•]|(\d{1,9})[.)])(?:( +)(.*)|\s*)$/.exec(line);
  if (!m || RULE.test(line)) return null;
  const gap = m[4]?.length ?? 1;
  return { indent: m[1].length, inside: m[1].length + m[2].length + (gap > 4 ? 1 : gap), sign: m[2].slice(-1), n: m[3] === undefined ? -1 : Number(m[3]), rest: (gap > 4 ? " ".repeat(gap - 1) : "") + (m[5] ?? "") };
}
/** Does this line end the paragraph before it? */
const interrupts = (l: string) => /^ {0,3}(\$\$|\\\[)\s*$/.test(l) || HEADING.test(l) || FENCE.test(l) || RULE.test(l) || QUOTE.test(l) || HTML.test(l) || (() => { const it = itemAt(l); return !!it && it.indent < 4 && !!it.rest.trim() && (it.n < 0 || it.n === 1); })();

function cellsOf(line: string): string[] {
  const s = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1"), out = [""];
  let code = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") { out[out.length - 1] += "|"; i++; continue; }
    if (s[i] === "`") code = !code;
    if (s[i] === "|" && !code) out.push(""); else out[out.length - 1] += s[i];
  }
  return out.map((c) => c.trim());
}

/** The id other lines link to: "Getting started!" → "getting-started". */
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

class Markdown {
  lostPictures = 0;
  private links = new Map<string, { to: string; title: string }>();
  private notes = new Map<string, { lines: string[]; n: number }>();
  private order: string[] = [];
  private ids = new Map<string, number>();
  private around: Around;
  private how: How;

  constructor() {
    const link = (href: string) => (/^(https?:|mailto:|#.)/i.test(href.trim()) ? href.trim() : "");
    const picture = (from: string, alt: string, title: string, sized?: Element) => {
      const src = from.replace(/^(?:http:)?\/\//i, "https://"), asked = sized ?? Object.assign(document.createElement("img"), { src });
      // A picture nobody can see only tells its site who is reading.
      if (isTrackingPixel(asked)) return "";
      // Pictures that lie beside the file on someone's computer can't come along.
      if (!/^(https:|data:image\/(png|jpe?g|gif|webp|avif);)/i.test(src)) { this.lostPictures++; return ""; }
      return `<img src="${escAttr(src)}" alt="${escAttr(alt)}"${title ? ` title="${escAttr(title)}"` : ""}>`;
    };
    this.around = { links: this.links, link, picture, note: (name, text) => this.note(name, text) };
    this.how = { ...SAME_IDS, link, picture: (el) => picture(el.getAttribute("src") ?? "", el.getAttribute("alt") ?? "", el.getAttribute("title") ?? "", el), styled: () => [], heading: () => 0, lang: "" };
  }

  private note(name: string, text?: string): string {
    if (text !== undefined && !this.notes.has(name)) this.notes.set(name, { lines: [text], n: 0 });
    const note = this.notes.get(name);
    if (!note) return "";
    const first = !note.n;
    if (first) note.n = this.order.push(name);
    return noteMark(note.n, first);
  }

  /** Takes out the addresses and notes that are given away from where they are used. */
  gather(lines: string[]): string[] {
    const out: string[] = [];
    let fence = "";
    for (let i = 0; i < lines.length; i++) {
      const open = FENCE.exec(lines[i]), note = !fence && NOTE.exec(lines[i]), link = !fence && !note && isBlank(out.at(-1)) && LINK.exec(lines[i]);
      if (open && (!fence || (open[1].startsWith(fence) && !open[2]))) fence = fence ? "" : open[1];
      if (note) {
        const own = [note[2]];
        while (i + 1 < lines.length && (indentOf(lines[i + 1]) > 1 || (!isBlank(lines[i + 1]) && !isBlank(lines[i]) && !NOTE.test(lines[i + 1])) || (isBlank(lines[i + 1]) && indentOf(lines[i + 2] ?? "") > 1))) own.push(lines[++i].replace(/^ {1,4}/, ""));
        this.notes.set(note[1], { lines: own, n: 0 });
        out.push("");
      } else if (link) { if (!this.links.has(nameOf(link[1]))) this.links.set(nameOf(link[1]), { to: link[2], title: link[3] ?? "" }); } else out.push(lines[i]);
    }
    return out;
  }

  private paragraph(lines: string[], level = 0): Block {
    const html = inline(lines.map((l) => l.trimStart()).join("\n").trimEnd(), this.around), text = plain(html);
    if (!level && !text && html.includes("<img")) return whole(`<figure>${html}</figure>`, "");
    if (!level) return { kind: "p", level: 0, html, text, ids: [] };
    const id = slug(text), n = this.ids.get(id) ?? 0;
    this.ids.set(id, n + 1);
    return { kind: "h", level, html, text: flat(text), ids: id ? [n ? `${id}-${n}` : id] : [] };
  }

  /** The lines of one list, from `i` on, and where it ends. */
  private list(lines: string[], i: number): { block: Block[]; end: number } {
    const first = itemAt(lines[i])!, items: string[] = [], text: string[] = [];
    for (let it: typeof first | null = first; it && it.sign === first.sign && it.indent < first.inside; it = i < lines.length ? itemAt(lines[i]) : null) {
      const own = [it.rest], from = it.indent + 2;
      for (i++; i < lines.length; i++) {
        const l = lines[i];
        if (isBlank(l)) {
          let k = i;
          while (k < lines.length && isBlank(lines[k])) k++;
          if (k === lines.length || indentOf(lines[k]) < from) break;
          own.push("");
        } else if (indentOf(l) >= from) own.push(l.slice(Math.min(indentOf(l), it.inside)));
        else if (itemAt(l) || interrupts(l) || isBlank(lines[i - 1])) break;
        else own.push(l.trimStart());
      }
      const task = /^\[([ xX])\]\s+/.exec(own[0]);
      if (task) own[0] = (task[1] === " " ? "☐ " : "☑ ") + own[0].slice(task[0].length);
      const { html, text: words } = inner(this.blocks(own), SAME_IDS);
      items.push(`<li>${html}</li>`); text.push(words);
      let k = i;
      while (k < lines.length && isBlank(lines[k])) k++;
      const next = k < lines.length && itemAt(lines[k]);
      if (next && next.sign === first.sign && next.indent < first.inside && next.indent < 4 + first.indent) i = k;
    }
    const tag = first.n < 0 ? "ul" : "ol";
    return { block: [whole(`<${tag}${first.n > 1 ? ` start="${first.n}"` : ""}>${tag === "ol" ? numbered(items.join("")) : items.join("")}</${tag}>`, text.join("\n"))], end: i };
  }

  private table(rows: string[]): Block {
    const [head, , ...body] = rows.map(cellsOf), row = (cells: string[], tag: string) => `<tr>${head.map((_, i) => `<${tag}>${inline(cells[i] ?? "", this.around)}</${tag}>`).join("")}</tr>`;
    return whole(`<table><thead>${row(head, "th")}</thead><tbody>${body.map((r) => row(r, "td")).join("")}</tbody></table>`, [head, ...body].map((r) => r.join("\t")).join("\n"));
  }

  private code(lines: string[], i: number, fence: string): { block: Block[]; end: number } {
    const own: string[] = [], indent = indentOf(lines[i]), close = new RegExp(`^ {0,3}\\${fence[0]}{${fence.length},}\\s*$`);
    for (i++; i < lines.length && !close.test(lines[i]); i++) own.push(lines[i].slice(Math.min(indent, indentOf(lines[i]))));
    const code = own.join("\n").trimEnd();
    return { block: code.trim() ? [whole(`<pre>${escText(code)}</pre>`, code)] : [], end: i + 1 };
  }

  private quote(lines: string[], i: number): { block: Block[]; end: number } {
    const own: string[] = [];
    for (; i < lines.length && !isBlank(lines[i]) && (QUOTE.test(lines[i]) || !interrupts(lines[i])); i++) own.push(lines[i].replace(/^ {0,3}> ?/, ""));
    // "[!note] Title" opens a coloured box in some apps: here its title is a line of its own.
    const box = /^\[!([\w-]+)\][+-]?\s*(.*)$/.exec(own[0]);
    if (box) own.splice(0, 1, `**${box[2] || box[1][0].toUpperCase() + box[1].slice(1).toLowerCase()}**`, "");
    const { html, text } = inner(this.blocks(own), SAME_IDS);
    return { block: html ? [whole(`<blockquote>${/^<(p|ul|ol|dl|h\d|figure|pre|table|blockquote)\b/.test(html) ? html : `<p>${html}</p>`}</blockquote>`, text)] : [], end: i };
  }

  /** HTML goes on to the next empty line, or to its own end when it is a comment, code or a script. */
  private html(lines: string[], i: number): { block: Block[]; end: number } {
    const from = i, name = /^\s*<(script|style|pre)\b/i.exec(lines[i])?.[1], end = /^\s*<!--/.test(lines[i]) ? /-->/ : name ? new RegExp(`</${name}>`, "i") : null;
    while (i < lines.length - 1 && !(end ? end.test(lines[i]) : isBlank(lines[i + 1]))) i++;
    return { block: [...walk(parsePage(lines.slice(from, i + 1).join("\n")).body, this.how, [])], end: i + 1 };
  }

  /** A formula on lines of its own, kept line by line. A line such as "= x" or "- y" in it is no heading and no list. */
  private math(lines: string[], i: number): { block: Block[]; end: number } | null {
    const open = DISPLAY.exec(lines[i])![1], close = open === "$$" ? "$$" : "\\]";
    for (let k = i; k < lines.length && !isBlank(lines[k]); k++) {
      const line = lines[k].trimEnd();
      if (!line.endsWith(close) || (k === i && line.trim().length < 4)) continue;
      const block = this.paragraph(lines.slice(i, k + 1));
      return { block: [block], end: k + 1 };
    }
    return null;
  }

  /** Lines → blocks, one call for the text and one for each list item and quote inside it. */
  *each(lines: string[]): Generator<Block> {
    for (let i = 0; i < lines.length;) {
      const l = lines[i], from = i, fence = FENCE.exec(l), heading = HEADING.exec(l);
      let math: ReturnType<Markdown["math"]> = null;
      if (isBlank(l)) { i++; continue; }
      if (heading) { i++; if (heading[2]) yield this.paragraph([heading[2]], heading[1].length); continue; }
      if (RULE.test(l)) { i++; yield whole("<hr>", ""); continue; }
      const found = fence ? this.code(lines, i, fence[1]) : (math = DISPLAY.test(l) ? this.math(lines, i) : null) ? math : QUOTE.test(l) ? this.quote(lines, i) : HTML.test(l) ? this.html(lines, i) : itemAt(l) && indentOf(l) < 4 ? this.list(lines, i) : null;
      if (found) { i = found.end; yield* found.block; continue; }
      if (indentOf(l) >= 4) {
        while (i < lines.length && (isBlank(lines[i]) || indentOf(lines[i]) >= 4)) i++;
        const code = lines.slice(from, i).map((x) => x.slice(4)).join("\n").trimEnd();
        yield whole(`<pre>${escText(code)}</pre>`, code);
      } else if (l.includes("|") && DIVIDER.test(lines[i + 1] ?? "") && cellsOf(l).length === cellsOf(lines[i + 1]).length) {
        for (i += 2; i < lines.length && !isBlank(lines[i]) && lines[i].includes("|"); i++);
        yield this.table(lines.slice(from, i));
      } else {
        for (i++; i < lines.length && !isBlank(lines[i]) && !UNDER.test(lines[i]) && !interrupts(lines[i]); i++);
        const own = lines.slice(from, i), under = i < lines.length && UNDER.exec(lines[i]), short = own.join(" ").length < 200;
        yield this.paragraph(own, under && short ? (under[1][0] === "=" ? 1 : 2) : 0);
        if (under && short) i++;
      }
    }
  }
  blocks(lines: string[]): Block[] { return [...this.each(lines)]; }

  notesHtml(): string {
    // Those no number leads to are still worth keeping.
    const used = [...this.order], out: { html: string; back?: boolean }[] = [];
    for (let i = 0; i < used.length; i++) { out.push(inner(this.blocks(this.notes.get(used[i])!.lines), SAME_IDS)); for (const n of this.order.slice(used.length)) used.push(n); }
    for (const note of this.notes.values()) if (!note.n) out.push({ html: inner(this.blocks(note.lines), SAME_IDS).html, back: false });
    return notesHtml(out.filter((n) => n.html));
  }
}

/** Markdown that isn't a file, such as what a model wrote, as the HTML of an item. */
export async function markdownHtml(raw: string): Promise<string> {
  const md = new Markdown(), out = collector(startWork());
  for (const b of md.each(md.gather(raw.replace(/\r\n?/g, "\n").split("\n").map(untab)))) await out.add(blockHtml(b, SAME_IDS));
  await out.add(md.notesHtml());
  return (await out.finish()).html;
}

export async function markdownToResult(raw: string, file: File, work: Work): Promise<Converted> {
  work.say("Reading the text");
  const { about, rest } = frontMatter(raw.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n")), md = new Markdown(), said = (...names: string[]) => names.flatMap((n) => about.get(n) ?? []);
  const lines = md.gather(rest.split("\n").map(untab));
  let blocks: Block[] = [];
  for (const b of md.each(lines)) { blocks.push(b); await work.step(); }
  const own = firstTitle(blocks), title = said("title")[0] || own?.text || titleFromName(file.name);
  const author = said("author", "authors").join(", ") || authorUnder(blocks, own);
  if (said("title")[0] || own) blocks = dropRepeats(blocks, title, author);
  const out = collector(work);
  for (const b of loose(scenes(blocks), 0, true).blocks) await out.add(blockHtml(b, SAME_IDS));
  await out.add(md.notesHtml());
  const { html, text, words } = await out.finish(), lost = md.lostPictures;
  return {
    result: {
      title, author, siteName: file.name, published: normalizeDate(said("date", "published", "created")[0]).slice(0, 10), url: "", html, text, words, leadImage: "", previewOnly: false, extractor: "markdown",
      lang: languageOf(said("lang", "language")[0], text) || undefined,
      notes: lost ? [lost === 1 ? "One picture is in a file of its own, so it couldn’t come along." : `${lost} pictures are in files of their own, so they couldn’t come along.`] : [],
    },
    summary: flat(said("description", "summary", "abstract")[0]).slice(0, 400), genre: "", left: 0,
    tags: [...new Set(said("tags", "keywords", "categories").flatMap((t) => t.split(/\s*,\s*/)).map((t) => flat(t.replace(/^#/, "")).toLowerCase()).filter((t) => t && t.length < 40))].slice(0, 8),
  };
}
