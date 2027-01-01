// OpenDocument: text (.odt) and slides (.odp). Both are zip archives with the words in content.xml.
import { flat, normalizeDate } from "../extract/text";
import { escAttr, escText, noteMark, notesHtml } from "./blocks";
import type { Converted } from "./collect";
import { HTML_MAX, madeItem, tooLong } from "./made";
import { slideHtml, SLIDES_MAX, SLIDES_NOTE } from "./slides";
import type { Work } from "./steps";
import { all, attr, parseXml, plainName, textIn } from "./xml";
import { damaged, openZip, type Zip } from "./zip";

const DEPTH = 40;
interface Look { bold: boolean; italic: boolean; up: string; parent: string }

function stylesOf(docs: Document[]): (name: string) => { tags: string[]; names: string[] } {
  const styles = new Map<string, Look>();
  for (const d of docs) for (const s of all(d, "style")) {
    const p = all(s, "text-properties")[0], pos = attr(p, "text-position");
    styles.set(attr(s, "name"), { bold: /bold|[6-9]00/.test(attr(p, "font-weight")), italic: /italic|oblique/.test(attr(p, "font-style")), up: pos.startsWith("super") ? "sup" : pos.startsWith("sub") ? "sub" : "", parent: attr(s, "parent-style-name") });
  }
  return (name) => {
    const names: string[] = [], tags = new Set<string>();
    for (let s = name; s && names.length < 10; s = styles.get(s)?.parent ?? "") {
      names.push(s);
      const l = styles.get(s);
      if (l?.italic) tags.add("em");
      if (l?.bold) tags.add("strong");
      if (l?.up) tags.add(l.up);
    }
    return { tags: [...tags], names };
  };
}

class Odf {
  notes: { html: string }[] = [];
  constructor(private zip: Zip, private style: ReturnType<typeof stylesOf>) {}

  picture(frame: Element): string {
    const image = all(frame, "image")[0], path = attr(image, "href").replace(/^\.\//, "");
    const alt = flat(all(frame, "desc")[0]?.textContent || all(frame, "title")[0]?.textContent);
    return path && this.zip.find(path) ? `<img data-pic="${escAttr(path)}" alt="${escAttr(alt)}">` : "";
  }

  inline(el: Element, depth = 0): string {
    return [...el.childNodes].map((n): string => {
      if (n.nodeType === 3) return escText(n.nodeValue ?? "");
      if (n.nodeType !== 1 || depth > DEPTH) return "";
      const c = n as Element, name = plainName(c), inside = () => this.inline(c, depth + 1);
      if (name === "s") return " ".repeat(Math.min(20, Number(attr(c, "c")) || 1));
      if (name === "tab") return " ";
      if (name === "line-break") return "<br>";
      if (name === "a") return `<a href="${escAttr(attr(c, "href"))}">${inside()}</a>`;
      if (name === "bookmark" || name === "bookmark-start") return `<a id="${escAttr(attr(c, "name"))}"></a>`;
      if (name === "annotation" || name === "change") return "";
      if (name === "frame") return this.picture(c) || inside();
      if (name === "note") {
        const body = all(c, "note-body")[0];
        this.notes.push({ html: body ? [...body.children].map((p) => `<p>${this.inline(p, depth + 1)}</p>`).join("") : "" });
        return noteMark(this.notes.length);
      }
      if (name === "span") return this.style(attr(c, "style-name")).tags.reduce((html, tag) => `<${tag}>${html}</${tag}>`, inside());
      return inside();
    }).join("");
  }

  block(el: Element, depth = 0): string {
    if (depth > DEPTH) return "";
    const name = plainName(el), inside = () => [...el.children].map((c) => this.block(c, depth + 1)).join("");
    if (name === "h") { const level = Math.min(6, Math.max(1, Number(attr(el, "outline-level")) || 1)); return `<h${level}>${this.inline(el)}</h${level}>`; }
    if (name === "p") {
      const { names } = this.style(attr(el, "style-name")), html = this.inline(el);
      if (names.some((n) => n === "Title")) return `<h1>${html}</h1>`;
      if (names.some((n) => /quotation/i.test(n))) return `<blockquote>${html}</blockquote>`;
      return `<p>${html}</p>`;
    }
    if (name === "list") return `<ul>${[...el.children].map((li) => `<li>${[...li.children].map((c) => this.block(c, depth + 1)).join("")}</li>`).join("")}</ul>`;
    if (name === "table") return `<table>${all(el, "table-row").map((row) => `<tr>${[...row.children].filter((c) => plainName(c) === "table-cell").map((c) => `<td>${[...c.children].map((p) => this.block(p, depth + 1)).join("")}</td>`).join("")}</tr>`).join("")}</table>`;
    if (name === "frame") return this.picture(el) ? `<figure>${this.picture(el)}</figure>` : inside();
    if (/^(tracked-changes|sequence-decls|forms|annotation)$/.test(name)) return "";
    return inside();
  }

  /** One page of a presentation. */
  slide(page: Element, number: number): string {
    const notes = [...page.children].find((c) => plainName(c) === "notes");
    const shapes = [...page.children].filter((c) => c !== notes);
    const titled = shapes.find((s) => /title/.test(attr(s, "class")) && !/subtitle/.test(attr(s, "class")));
    return slideHtml(number, flat(titled?.textContent), shapes.filter((s) => s !== titled).map((s) => this.block(s)).join(""),
      notes ? all(notes, "p").map((p) => `<p>${this.inline(p)}</p>`).filter((p) => p !== "<p></p>").join("") : "");
  }
}

export async function readOdf(file: File, work: Work): Promise<Converted> {
  const zip = await openZip(file), content = await textIn(zip, "content.xml");
  if (!content) throw damaged();
  if (content.length > HTML_MAX) throw tooLong();
  work.say("Reading the document");
  const doc = parseXml(content);
  await work.step();
  const styles = await textIn(zip, "styles.xml"), meta = parseXml((await textIn(zip, "meta.xml")) || "<m/>");
  const odf = new Odf(zip, stylesOf([...(styles ? [parseXml(styles)] : []), doc]));
  const said = (name: string) => flat(all(meta, name)[0]?.textContent);
  const body = all(doc, "body")[0]?.children[0];
  if (!body) throw damaged();
  const slides = plainName(body) === "presentation", parts: string[] = [];
  const pieces = [...body.children].filter((c) => !slides || plainName(c) === "page");
  if (slides && pieces.length > SLIDES_MAX) throw tooLong();
  // Short blocks are gathered, so that a long document is parsed in a few hundred goes and not one per paragraph.
  let waiting = "";
  for (const [i, c] of pieces.entries()) {
    waiting += slides ? odf.slide(c, i + 1) : odf.block(c);
    if (waiting.length > 100_000) { parts.push(waiting); waiting = ""; }
    if (i % 50 === 0) await work.step();
  }
  parts.push(waiting + notesHtml(odf.notes));
  return madeItem({
    parts, zipped: true, extractor: slides ? "odp" : "odt", pictures: { bytes: (name, most) => zip.bytes(name, most) },
    title: said("title"), author: said("initial-creator") || said("creator"), lang: said("language"), published: normalizeDate(said("creation-date")),
    notes: slides ? [SLIDES_NOTE] : [],
  }, file, work);
}
