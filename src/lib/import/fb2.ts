// FictionBook (.fb2, also zipped): one XML file with the text, its footnotes and its pictures.
import { flat, normalizeDate } from "../extract/text";
import { escAttr, escText, noteMark, notesHtml } from "./blocks";
import type { Converted } from "./collect";
import { namedEncoding, decodeText } from "./decode";
import { madeItem, tooLong } from "./made";
import type { Work } from "./steps";
import { all, attr, parseXml, plainName } from "./xml";
import { damaged, openZip, type Bytes } from "./zip";

const TEXT_MAX = 60 * 1024 * 1024, DEPTH = 40;

async function bytesOf(file: File): Promise<Bytes> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    if (file.size > TEXT_MAX) throw tooLong();
    return new Uint8Array(await file.arrayBuffer());
  }
  const zip = await openZip(file), inside = zip.names.find((n) => /\.fb2$/i.test(n));
  if (!inside) throw damaged();
  return zip.bytes(inside);
}

const kids = (el: Element | undefined, name: string) => (el ? [...el.children].filter((c) => plainName(c) === name) : []);
const kid = (el: Element | undefined, name: string) => kids(el, name)[0];
const said = (el: Element | undefined) => flat(el?.textContent);
const person = (a: Element) => ["first-name", "middle-name", "last-name"].map((n) => said(kid(a, n))).filter(Boolean).join(" ") || said(kid(a, "nickname"));

const INLINE: Record<string, string> = { emphasis: "em", strong: "strong", strikethrough: "s", sup: "sup", sub: "sub", code: "code" };

export async function readFb2(file: File, work: Work): Promise<Converted> {
  const bytes = await bytesOf(file);
  if (bytes.length > TEXT_MAX) throw tooLong();
  work.say("Reading the book");
  const xml = parseXml(decodeText(bytes, namedEncoding(bytes))), root = xml.documentElement;
  await work.step();
  const about = all(all(xml, "description")[0], "title-info")[0];
  const binaries = new Map(all(root, "binary").map((b) => [attr(b, "id"), b]));
  const pictures = {
    bytes: async (name: string) => {
      const data = binaries.get(name)?.textContent?.replace(/\s+/g, "") ?? "";
      try { return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); } catch { throw damaged(); }
    },
  };
  const bodies = kids(root, "body");
  if (!bodies.length) throw damaged();
  const isNotes = (b: Element) => /notes|comments/i.test(attr(b, "name"));
  const noteOf = new Map(bodies.filter(isNotes).flatMap((b) => all(b, "section")).filter((s) => attr(s, "id")).map((s) => [attr(s, "id"), s]));
  const used: string[] = [], seen = new Set<string>();

  const image = (el: Element) => { const name = attr(el, "href").replace(/^#/, ""); return binaries.has(name) ? `<img data-pic="${escAttr(name)}" alt="${escAttr(attr(el, "alt") || attr(el, "title"))}">` : ""; };
  const inline = (el: Element, depth: number): string => [...el.childNodes].map((n) => {
    if (n.nodeType === 3 || n.nodeType === 4) return escText(n.nodeValue ?? "");
    if (n.nodeType !== 1 || depth > DEPTH) return "";
    const c = n as Element, name = plainName(c);
    if (name === "image") return image(c);
    if (name === "a") {
      const href = attr(c, "href"), id = href.replace(/^#/, "");
      if (href.startsWith("#") && noteOf.has(id)) {
        const first = !seen.has(id);
        if (first) { seen.add(id); used.push(id); }
        return noteMark(used.indexOf(id) + 1, first);
      }
      return `<a href="${escAttr(href)}">${inline(c, depth + 1)}</a>`;
    }
    const tag = INLINE[name];
    return tag ? `<${tag}>${inline(c, depth + 1)}</${tag}>` : inline(c, depth + 1);
  }).join("");

  const block = (el: Element, level: number, depth: number): string => {
    if (depth > DEPTH) return "";
    const name = plainName(el), id = attr(el, "id"), at = id ? ` id="${escAttr(id)}"` : "";
    const inside = (lv = level) => [...el.children].map((c) => block(c, lv, depth + 1)).join("");
    const h = Math.min(6, level + 1);
    switch (name) {
      case "p": return `<p${at}>${inline(el, 0)}</p>`;
      case "v": return `${inline(el, 0)}<br>`;
      case "title": return level ? `<h${h}>${kids(el, "p").map((p) => inline(p, 0)).join(": ") || escText(said(el))}</h${h}>` : "";
      case "subtitle": return `<h${Math.min(6, h + 1)}${at}>${inline(el, 0)}</h${Math.min(6, h + 1)}>`;
      case "section": return `<div${at}>${inside(level + 1)}</div>`;
      case "epigraph": case "cite": return `<blockquote${at}>${inside()}</blockquote>`;
      case "annotation": return inside();
      case "poem": return `<div${at}>${inside()}</div>`;
      case "stanza": return `<p${at}>${inside()}</p>`;
      case "text-author": return `<p><em>— ${inline(el, 0)}</em></p>`;
      case "date": return `<p>${inline(el, 0)}</p>`;
      case "empty-line": return "<hr>";
      case "image": return image(el) ? `<figure${at}>${image(el)}</figure>` : "";
      case "table": return `<table${at}>${kids(el, "tr").map((tr) => `<tr>${[...tr.children].map((c) => { const tag = plainName(c) === "th" ? "th" : "td"; return `<${tag}>${inline(c, 0)}</${tag}>`; }).join("")}</tr>`).join("")}</table>`;
      default: return inline(el, 0) && `<p${at}>${inline(el, 0)}</p>`;
    }
  };

  const parts: string[] = [];
  for (const body of bodies.filter((b) => !isNotes(b))) {
    for (const c of body.children) { parts.push(block(c, plainName(c) === "section" ? 0 : 1, 0)); await work.step(); }
  }
  const notes = used.map((id) => ({ html: kids(noteOf.get(id), "p").map((p) => `<p>${inline(p, 0)}</p>`).join("") || escText(said(noteOf.get(id))) }));
  parts.push(notesHtml(notes));

  const cover = attr(kid(kid(about, "coverpage"), "image"), "href").replace(/^#/, "");
  return madeItem({
    parts: parts.filter(Boolean), extractor: "fb2", pictures, cover: binaries.has(cover) ? cover : "",
    title: said(kid(about, "book-title")), author: kids(about, "author").map(person).filter(Boolean).join(", "), lang: said(kid(about, "lang")),
    published: normalizeDate(attr(kid(about, "date"), "value")), subjects: kids(about, "genre").map((g) => said(g).replace(/_/g, " ")),
    summary: said(kid(about, "annotation")).slice(0, 600),
  }, file, work);
}
