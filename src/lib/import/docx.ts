// Word (.docx) → a reading item. What matters is what the document means (headings, lists, quotes, notes), not how it
// looks: fonts, colours, headers and footers stay behind.
import { formulaText } from "../extract/formula";
import { flat } from "../extract/text";
import { beforeBlanks, blockHtml, escAttr, escText, GAP, inner, noteMark, notesHtml, SAME_IDS, whole, type Block } from "./blocks";
import { boldHeadings, loose, scenes } from "./chapters";
import { collector, type Converted } from "./collect";
import { languageOf } from "./language";
import { picturesIn, type Pictures } from "./pictures";
import type { Work } from "./steps";
import { SIGN_FONTS, signs } from "./symbols";
import { authorUnder, dropRepeats, firstHeading, firstTitle, saidName, saidTitle } from "./title";
import { isOn, kid, listHtml, listType, Lists, readStyles, val, type Item, type Style } from "./wordstyles";
import { all, attr, parseXml, plainName, resolve, textIn, titleFromName } from "./xml";
import { damaged, type Zip } from "./zip";

interface Piece { html: string; text: string; tags: string }
/** `raw` is the text with all its spaces, for code. */
interface Paragraph { html: string; text: string; raw: string; ids: string[]; boxes: Element[]; pictures: boolean }
const anchor = (ids: string[]) => ids.map((id) => `<a id="${escAttr(id)}"></a>`).join("");

/** Every box of text in a drawing (a group has several). A box inside another one is read with it. */
function boxesIn(el: Element): Element[] {
  return [...el.children].flatMap((c) => {
    const name = plainName(c);
    // The older version of the same shape stands beside the newer one.
    if (name === "fallback" && kid(el, "choice")) return [];
    return name === "txbxcontent" ? [c] : boxesIn(c);
  });
}

/** The rows of a table or the cells of a row, also those inside a content control, such as Word's repeating section. */
function inTable(el: Element, name: "tr" | "tc"): Element[] {
  return [...el.children].flatMap((c) => (plainName(c) === name ? [c] : /^(sdt|sdtcontent|ins|moveto|customxml|smarttag)$/.test(plainName(c)) ? inTable(c, name) : []));
}

class Reader {
  /** Fields that are open: "HYPERLINK …" gives a link, "TOC" is the document's own contents. They can go on for paragraphs. */
  private fields: { code: string; shown: boolean }[] = [];
  notes: { kind: string; id: string }[] = [];
  lost = 0;
  /** Signs from fonts like Wingdings that nobody knows. */
  unknown = 0;

  constructor(private zip: Zip, private main: string, private links: Map<string, { to: string; outside: boolean }>, private style: (id: string) => Style, private lists: Lists, private pics: Pictures, private work: Work) {}

  private linkOf(code: string): string {
    const m = /^\s*HYPERLINK\s+(?:"([^"]*)"|([^\s\\]+))?(?:.*?\\l\s+"([^"]*)")?/i.exec(code);
    return !m ? "" : m[1] || m[2] ? (/^(https?|mailto):/i.test(m[1] || m[2]) ? m[1] || m[2] : "") : m[3] ? `#b-${m[3]}` : "";
  }

  /** The words of a paragraph with their emphasis. `heading` leaves out bold, which headings have anyway. */
  async paragraph(p: Element, heading = false): Promise<Paragraph> {
    const pieces: Piece[] = [], ids: string[] = [], boxes: Element[] = [];
    let pictures = false;
    const put = (text: string, tags = "", html = escText(text)) => {
      const last = pieces.at(-1);
      if (last?.tags === tags) { last.html += html; last.text += text; } else pieces.push({ html, text, tags });
    };
    const run = async (r: Element, link: string) => {
      const props = kid(r, "rpr");
      if (isOn(props, "vanish")) return;
      const s = this.style(val(props, "rstyle")), up = val(props, "vertalign"), toc = this.fields.some((f) => /^\s*TOC\b/i.test(f.code));
      const tags = [!heading && (isOn(props, "b") || (s.bold && !kid(props, "b"))) && "strong", (isOn(props, "i") || (s.slanted && !kid(props, "i"))) && "em", !link && !heading && isOn(props, "u") && "u",
        isOn(props, "strike") && "s", up === "superscript" && "sup", up === "subscript" && "sub", /code|verbatim/.test(s.name) && "code"].filter(Boolean);
      const field = this.fields.findLast((f) => f.shown && this.linkOf(f.code)), to = link || (field ? this.linkOf(field.code) : ""), as = [to && `a href="${escAttr(to)}"`, ...tags].filter(Boolean).join("|");
      const font = attr(kid(props, "rfonts"), "ascii") || attr(kid(props, "rfonts"), "hAnsi"), written = (text: string, font: string) => { const s = signs(text, font); this.unknown += s.unknown; put(s.text, as); };
      for (const c of r.children) {
        const name = plainName(c);
        if (name === "fldchar") {
          const type = attr(c, "fldCharType");
          if (type === "begin") this.fields.push({ code: "", shown: false }); else if (type === "end") this.fields.pop(); else if (this.fields.length) this.fields.at(-1)!.shown = true;
        } else if (name === "instrtext") { if (this.fields.length) this.fields.at(-1)!.code += c.textContent ?? ""; }
        else if (toc || this.fields.some((f) => !f.shown)) continue;
        else if (name === "t") written((c.textContent ?? "").replace(/[\u00ad\u200b\u2060\ufeff]/g, "").replace(/\s/g, " "), font);
        // Insert, Symbol: a font and a code in it.
        else if (name === "sym") written(String.fromCharCode(parseInt(attr(c, "char"), 16) || 0xf0ff), attr(c, "font"));
        else if (name === "tab") put(" ", as);
        else if (name === "nobreakhyphen") put("-", as);
        else if ((name === "br" && !/page|column/.test(attr(c, "type"))) || name === "cr") put("\n", "", "<br>");
        else if (name === "footnotereference" || name === "endnotereference") {
          this.notes.push({ kind: name.replace("reference", ""), id: attr(c, "id") });
          // The mark is no word of the paragraph: a title must not end in its number.
          put("", "note", noteMark(this.notes.length));
        } else if (name === "drawing" || name === "pict" || name === "object" || name === "alternatecontent") await drawing(c);
      }
    };
    const drawing = async (el: Element) => {
      // Newer and older versions of the same thing stand side by side: one is enough.
      const one = plainName(el) === "alternatecontent" ? kid(el, "choice") ?? kid(el, "fallback") : el;
      const boxed = boxesIn(one!), blips = [...all(one, "blip"), ...all(one, "imagedata")];
      boxes.push(...boxed);
      for (const b of blips) {
        const target = this.links.get(attr(b, "embed") || attr(b, "id")), about = all(one, "docpr")[0], wide = Number(attr(all(one, "extent")[0], "cx")), high = Number(attr(all(one, "extent")[0], "cy"));
        const alt = flat(attr(about, "descr")).replace(/^(A |An )?.*?automatically generated.*$/is, ""), html = target && !target.outside ? await this.pics.tag(target.to, alt, Math.round(Math.max(wide, high) / 9525)) : "";
        if (html) { pictures = true; put("", "", html); }
      }
      if (!boxed.length && !blips.length && all(one, "graphicdata").length) this.lost++; // a chart or a diagram, which has no picture in the file
    };
    const walk = async (el: Element, link: string): Promise<void> => {
      for (const c of el.children) {
        const name = plainName(c);
        if (name === "r") await run(c, link);
        else if (name === "hyperlink") {
          const to = this.links.get(attr(c, "id"));
          await walk(c, to?.outside && /^(https?|mailto):/i.test(to.to) ? to.to : attr(c, "anchor") ? `#b-${attr(c, "anchor")}` : "");
        } else if (name === "fldsimple") await walk(c, this.linkOf(attr(c, "instr")));
        else if (name === "bookmarkstart") { const id = `b-${attr(c, "name")}`; if (pieces.length) put("", "", anchor([id])); else ids.push(id); }
        else if (name === "omath" || name === "omathpara") put(formulaText(c), "code");
        else if (/^(ins|moveto|smarttag|sdt|sdtcontent|dir|bdo|customxml)$/.test(name)) await walk(c, link);
      }
    };
    await walk(p, "");
    const html = pieces.map(({ html, tags }) => {
      if (!tags || tags === "note") return html;
      const list = tags.split("|"), [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(html)!;
      return words ? `${before}${list.map((t) => `<${t}>`).join("")}${words}${[...list].reverse().map((t) => `</${t.split(" ")[0]}>`).join("")}${after}` : html;
    }).join("").replace(/ {2,}/g, " ").replace(/^(?: |<br>)+/, "");
    const raw = pieces.map((x) => x.text).join("");
    return { html: html.slice(0, beforeBlanks(html, html.length, [" ", "<br>"])), text: raw.replace(/ {2,}/g, " ").trim(), raw, ids, boxes, pictures };
  }

  async blocks(el: Element, top = false): Promise<Block[]> {
    const out: Block[] = [];
    let items: Item[] = [], quote: Paragraph[] = [], code: string[] = [], places: string[] = [];
    const close = () => {
      if (items.length) out.push(whole(listHtml(items), items.map((x) => x.text).join("\n")));
      if (quote.length) out.push(whole(`<blockquote>${quote.map((q) => `<p>${q.html}</p>`).join("")}</blockquote>`, quote.map((q) => q.text).join("\n"), quote.flatMap((q) => q.ids)));
      if (code.length) out.push(whole(`<pre>${escText(code.join("\n"))}</pre>`, code.join("\n")));
      items = []; quote = []; code = [];
    };
    for (const c of el.children) {
      if (top) await this.work.step();
      const name = plainName(c);
      if (name === "bookmarkstart") places.push(`b-${attr(c, "name")}`);
      else if (name === "sdt") {
        if (!/^table of contents$/i.test(attr(all(c, "docpartgallery")[0], "val"))) { close(); out.push(...await this.blocks(kid(c, "sdtcontent") ?? c, top)); }
      } else if (name === "tbl") { close(); out.push(...await this.table(c)); }
      else if (/^(ins|moveto|customxml|smarttag)$/.test(name)) { close(); out.push(...await this.blocks(c)); }
      if (name !== "p") continue;
      const props = kid(c, "ppr"), s = this.style(val(props, "pstyle")), outline = val(props, "outlinelvl"), level = outline && Number(outline) < 9 ? Math.min(6, Number(outline) + 1) : s.level;
      const numbered = kid(props, "numpr") ?? s.num, num = val(numbered, "numid"), rank = Number(val(numbered, "ilvl") || 0), at = this.lists.at(num, rank);
      const p = await this.paragraph(c, level > 0);
      p.ids.unshift(...places.splice(0));
      if (/^toc\b/.test(s.name)) continue;
      if (!p.html) { if (!items.length && !quote.length) out.push(GAP); }
      else if (at && at.kind !== "none" && (at.kind === "bullet" ? !level : true)) {
        const count = at.kind === "bullet" ? [] : this.lists.count(num, rank, at);
        // "2.1" and the numbers of headings are part of the text: other places refer to them.
        if (level || /%\d.*%\d/.test(at.text)) {
          close();
          const label = this.lists.label(num, at, count);
          out.push({ kind: level ? "h" : "p", level, html: `${escText(label)} ${p.html}`, text: `${label} ${p.text}`, ids: p.ids });
        } else {
          if (quote.length || code.length) close();
          // "List Bullet 2" is a style of its own for the second level.
          const depth = rank || Number(/^list (?:bullet|number) (\d)/.exec(s.name)?.[1] ?? 1) - 1;
          items.push({ depth, ordered: at.kind !== "bullet", type: listType(at.kind), n: count[rank] ?? 1, html: anchor(p.ids) + p.html, text: p.text });
        }
      } else if (/quote|block text|zitat|citation/.test(s.name) && !level) { if (items.length || code.length) close(); quote.push(p); }
      else if (/source code|preformatted|^code$/.test(s.name)) { if (items.length || quote.length) close(); code.push(p.raw); }
      else {
        close();
        const last = out.at(-1);
        if (/caption/.test(s.name) && last?.html.startsWith("<figure>") && !last.text) { last.html = last.html.replace("</figure>", () => `<figcaption>${p.html}</figcaption></figure>`); last.text = p.text; }
        else if (p.pictures && !p.text) out.push(whole(`<figure>${p.html}</figure>`, "", p.ids));
        else out.push({ kind: level ? "h" : "p", level, html: p.html, text: level ? flat(p.text) : p.text, ids: p.ids, title: s.name === "title" });
      }
      for (const box of p.boxes) { close(); out.push(...await this.blocks(box)); }
    }
    close();
    return out;
  }

  private async table(el: Element): Promise<Block[]> {
    const rows = inTable(el, "tr").filter((r) => !isOn(kid(r, "trpr"), "hidden")), cells = rows.map((r) => inTable(r, "tc"));
    // A table of one cell is a box around some text.
    if (cells.every((r) => r.length < 2)) { const out: Block[] = []; for (const c of cells.flat()) out.push(...await this.blocks(c)); return out; }
    interface Cell { html: string; text: string; wide: number; high: number; bold: boolean }
    const above = new Map<number, Cell>(), done: Cell[][] = [];
    for (const [i, row] of cells.entries()) {
      let column = Number(attr(kid(kid(rows[i], "trpr"), "gridbefore"), "val") || 0);
      const line: Cell[] = [];
      for (const c of row) {
        const props = kid(c, "tcpr"), wide = Number(val(props, "gridspan") || 1), merge = kid(props, "vmerge");
        if (merge && attr(merge, "val") !== "restart" && above.has(column)) above.get(column)!.high++;
        else {
          const inside = await this.blocks(c), { html, text } = inner(inside, SAME_IDS);
          const cell = { html, text, wide, high: 1, bold: inside.every((b) => !b.text || /^<strong>[\s\S]*<\/strong>$/.test(b.html)) };
          line.push(cell);
          above.set(column, cell);
        }
        column += wide;
      }
      done.push(line);
    }
    const isHead = (i: number) => isOn(kid(rows[i], "trpr"), "tblheader") || (!i && done.length > 1 && done[0].some((c) => c.text) && done[0].every((c) => c.bold));
    const row = (line: Cell[], tag: string) => `<tr>${line.map((c) => `<${tag}${c.wide > 1 ? ` colspan="${c.wide}"` : ""}${c.high > 1 ? ` rowspan="${c.high}"` : ""}>${tag === "th" ? c.html.replace(/<\/?strong>/g, "") : c.html}</${tag}>`).join("")}</tr>`;
    const heads = done.findIndex((_, i) => !isHead(i)), head = done.slice(0, Math.max(0, heads)), body = done.slice(Math.max(0, heads));
    const html = `<table>${head.length ? `<thead>${head.map((l) => row(l, "th")).join("")}</thead>` : ""}<tbody>${body.map((l) => row(l, "td")).join("")}</tbody></table>`;
    return [whole(html, done.map((l) => l.map((c) => c.text).join("\t")).join("\n"))];
  }
}

/** Marks in a Word file that say nothing about its words. */
const LOOKS = new RegExp(`<w:(?:proofErr|lastRenderedPageBreak|noProof|lang|rFonts(?![^>]*["']${SIGN_FONTS})|sz|szCs|color|kern|spacing|w)\\b[^>]*/>`, "gi");

async function readLinks(zip: Zip, main: string): Promise<Map<string, { to: string; outside: boolean }>> {
  const rels = parseXml(await textIn(zip, main.replace(/([^/]+)$/, "_rels/$1.rels")));
  return new Map(all(rels, "relationship").map((r) => {
    const outside = attr(r, "TargetMode") === "External", to = attr(r, "Target");
    return [attr(r, "Id"), { to: outside ? to : (to.startsWith("/") ? to.slice(1) : resolve(main, to)?.path) ?? "", outside }];
  }));
}

export async function docxToResult(zip: Zip, file: File, work: Work): Promise<Converted> {
  const roots = all(parseXml(await textIn(zip, "_rels/.rels")), "relationship"), main = zip.find(attr(roots.find((r) => /\/officeDocument$/.test(attr(r, "Type"))), "Target").replace(/^\//, "")) || zip.find("word/document.xml");
  if (!main) throw damaged();
  work.say("Opening the document");
  // Word marks up spelling and editing sessions word by word. Without that there is much less to read through. Of the
  // fonts only those count that show signs instead of letters.
  const xml = (await textIn(zip, main)).replace(/ w:rsid\w*="[^"]*"/g, "").replace(LOOKS, "");
  await work.step();
  const body = all(parseXml(xml), "body")[0], links = await readLinks(zip, main), beside = (kind: string, fallback: string) => [...links.values()].find((l) => l.to.endsWith(kind))?.to || resolve(main, fallback)!.path;
  if (!body) throw damaged();
  const styles = parseXml(await textIn(zip, beside("styles.xml", "styles.xml"))), core = parseXml(await textIn(zip, "docProps/core.xml")), about = (name: string) => flat(all(core, name)[0]?.textContent);
  const pics = picturesIn(zip), reader = new Reader(zip, main, links, readStyles(styles), new Lists(parseXml(await textIn(zip, beside("numbering.xml", "numbering.xml")))), pics, work);
  await work.step();
  work.say("Reading the document");
  let blocks = await reader.blocks(body, true);

  const notes: { html: string }[] = [], noteFiles = new Map<string, { list: Element[]; reader: Reader }>();
  for (const kind of ["footnote", "endnote"]) {
    const path = beside(`${kind}s.xml`, `${kind}s.xml`);
    noteFiles.set(kind, { list: all(parseXml(await textIn(zip, path)), kind), reader: new Reader(zip, path, await readLinks(zip, path), readStyles(styles), new Lists(parseXml("<none/>")), pics, work) });
  }
  for (const note of reader.notes) {
    const from = noteFiles.get(note.kind)!, el = from.list.find((e) => attr(e, "id") === note.id);
    notes.push(inner(el ? await from.reader.blocks(el) : [], SAME_IDS));
    await work.step();
  }

  const own = blocks.find((b) => b.title) ?? firstTitle(blocks), named = saidTitle(about("title")), author = saidName(about("creator")) || authorUnder(blocks, own);
  boldHeadings(blocks);
  const title = named || own?.text || firstHeading(blocks) || titleFromName(file.name);
  if (named || own) blocks = dropRepeats(blocks, title, author);
  const out = collector(work);
  for (const b of loose(scenes(blocks), 0, true).blocks) await out.add(blockHtml(b, SAME_IDS));
  await out.add(notesHtml(notes));
  const { html, text, words } = await out.finish(), { html: filled, left } = await pics.fill(html, text, work), readers = [reader, ...[...noteFiles.values()].map((f) => f.reader)], lost = pics.lost() + readers.reduce((n, r) => n + r.lost, 0), unknown = readers.reduce((n, r) => n + r.unknown, 0);
  return {
    result: {
      title, author, siteName: file.name, published: "", url: "", html: filled, text, words, leadImage: "", previewOnly: false, extractor: "docx",
      lang: languageOf(about("language") || attr(all(all(styles, "docdefaults")[0], "lang")[0], "val"), text) || undefined,
      notes: [
        ...(lost ? [lost === 1 ? "One picture or chart couldn’t be shown, so it was left out." : `${lost} pictures or charts couldn’t be shown, so they were left out.`] : []),
        ...(unknown ? [unknown === 1 ? "One sign couldn’t be read. It is shown as □." : `${unknown} signs couldn’t be read. They are shown as □.`] : []),
      ],
    },
    summary: "", tags: [], genre: "", left,
  };
}
