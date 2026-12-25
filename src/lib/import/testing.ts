// Test helpers (not part of the app): writes small zip archives, and builds EPUB and Word files from a few lines.
import { crc32, deflateRawSync } from "node:zlib";

type Content = string | Uint8Array;
export interface ZipOptions {
  /** Put the entries in as they are, instead of deflating them. */
  stored?: boolean;
  /** Bytes in front of the archive, and a comment after it. */
  before?: Uint8Array;
  comment?: string;
  /** What to write in the headers instead of the truth, by entry name. */
  claim?: Record<string, { size?: number; packed?: number; flags?: number; method?: number }>;
  /** Write the archive's end as a zip64 one does. */
  zip64?: boolean;
}

const bytesOf = (c: Content): Uint8Array => (typeof c === "string" ? new TextEncoder().encode(c) : c);

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Little-endian numbers, each [value, how many bytes]. */
function numbers(...list: [value: number, size: 2 | 4][]): Uint8Array {
  const out = new DataView(new ArrayBuffer(list.reduce((n, [, s]) => n + s, 0)));
  let at = 0;
  for (const [v, s] of list) { if (s === 2) out.setUint16(at, v, true); else out.setUint32(at, v >>> 0, true); at += s; }
  return new Uint8Array(out.buffer);
}

export function makeZip(files: Record<string, Content>, o: ZipOptions = {}): Uint8Array {
  const body: Uint8Array[] = o.before ? [o.before] : [], list: Uint8Array[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = bytesOf(content), label = bytesOf(name), claim = o.claim?.[name] ?? {};
    // As in real EPUB files, the first entry ("mimetype") isn't packed.
    const plain = o.stored || name === "mimetype", packed = plain ? data : new Uint8Array(deflateRawSync(data));
    const facts = numbers([claim.flags ?? 0x800, 2], [claim.method ?? (plain ? 0 : 8), 2], [0, 4], [crc32(data), 4], [claim.packed ?? packed.length, 4], [claim.size ?? data.length, 4], [label.length, 2], [0, 2]);
    const local = [numbers([0x04034b50, 4], [20, 2]), facts, label, packed];
    list.push(numbers([0x02014b50, 4], [20, 2], [20, 2]), facts, numbers([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), label);
    body.push(...local);
    at += local.reduce((n, p) => n + p.length, 0);
  }
  const index = join(list), n = Object.keys(files).length, note = bytesOf(o.comment ?? "");
  const end = o.zip64 ? numbers([0x06054b50, 4], [0, 4], [0xffff, 2], [0xffff, 2], [0xffffffff, 4], [0xffffffff, 4]) : numbers([0x06054b50, 4], [0, 4], [n, 2], [n, 2], [index.length, 4], [at, 4]);
  return join([...body, index, end, numbers([note.length, 2]), note]);
}

export const fileOf = (content: Content, name: string, type = ""): File => new File([bytesOf(content) as Uint8Array<ArrayBuffer>], name, { type });
export const zipFile = (files: Record<string, Content>, name: string, o?: ZipOptions): File => fileOf(makeZip(files, o), name);

/** A line of the contents: its title, where it leads, and what is nested under it. */
export type Line = [title: string, href: string, under?: Line[]];
export interface EpubOptions {
  /** 3 (the default) has its contents as a page, 2 as a separate list (NCX). */
  version?: 2 | 3;
  title?: string;
  /** More metadata, as XML. */
  meta?: string;
  /** The files in reading order: name → what is in the body. A whole page is taken as it is. */
  pages: Record<string, string>;
  contents?: Line[];
  css?: string;
  /** Other files: name → content, with their type and properties. */
  files?: Record<string, { content: Content; type: string; is?: string; id?: string }>;
  /** Files beside the package, such as META-INF/encryption.xml. */
  top?: Record<string, Content>;
  /** Attributes for some of the pages in the reading order. */
  order?: Record<string, string>;
}

const page = (body: string, css = "") => (body.includes("<html") ? body : `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n<head><title/>${css && '<link rel="stylesheet" href="book.css"/>'}</head>\n<body>\n${body}\n</body>\n</html>`);

/** The files of an EPUB (a Record for makeZip). */
export function epubFiles(o: EpubOptions): Record<string, Content> {
  const nav = (lines: Line[]): string => `<ol>${lines.map(([t, href, under]) => `<li>${href ? `<a href="${href}">${t}</a>` : `<span>${t}</span>`}${under ? nav(under) : ""}</li>`).join("\n")}</ol>`;
  const ncx = (lines: Line[]): string => lines.map(([t, href, under]) => `<navPoint><navLabel><text>${t}</text></navLabel><content src="${href}"/>${under ? ncx(under) : ""}</navPoint>`).join("\n");
  const names = Object.keys(o.pages), three = o.version !== 2, extra = Object.entries(o.files ?? {});
  const item = (id: string, href: string, type: string, is = "") => `<item id="${id}" href="${encodeURI(href)}" media-type="${type}"${is && ` properties="${is}"`}/>`;
  const manifest = [
    ...names.map((n, i) => item(`p${i}`, n, "application/xhtml+xml")), ...extra.map(([n, f], i) => item(f.id ?? `x${i}`, n, f.type, f.is)), o.css ? item("css", "book.css", "text/css") : "",
    three ? item("nav", "nav.xhtml", "application/xhtml+xml", "nav") : item("ncx", "toc.ncx", "application/x-dtbncx+xml"),
  ].join("\n");
  return {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ...o.top,
    "OEBPS/content.opf": `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${three ? "3.0" : "2.0"}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:title>${o.title ?? "A Small Book"}</dc:title>${o.meta ?? ""}</metadata><manifest>${manifest}</manifest><spine${three ? "" : ' toc="ncx"'}>${names.map((n, i) => `<itemref idref="p${i}"${o.order?.[n] ? ` ${o.order[n]}` : ""}/>`).join("")}</spine></package>`,
    ...(three ? { "OEBPS/nav.xhtml": page(`<nav epub:type="landmarks" hidden=""><ol><li><a href="nav.xhtml">Contents</a></li></ol></nav><nav epub:type="toc"><h1>Contents</h1>${nav(o.contents ?? [])}</nav>`) } : { "OEBPS/toc.ncx": `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><docTitle><text>x</text></docTitle><navMap>${ncx(o.contents ?? [])}</navMap></ncx>` }),
    ...(o.css ? { "OEBPS/book.css": o.css } : {}),
    ...Object.fromEntries(names.map((n) => [`OEBPS/${n}`, page(o.pages[n], o.css)])), ...Object.fromEntries(extra.map(([n, f]) => [`OEBPS/${n}`, f.content])),
  };
}
export const epubFile = (o: EpubOptions, name = "book.epub", zip?: ZipOptions): File => zipFile(epubFiles(o), name, zip);

/** The first bytes of a PNG of this size, filled up to `bytes` so that it can be small or big. */
export function pngOf(width: number, height: number, bytes = 200): Uint8Array {
  const out = new Uint8Array(Math.max(bytes, 33)).map((_, i) => (i * 7919) & 255), v = new DataView(out.buffer);
  out.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  v.setUint32(16, width); v.setUint32(20, height);
  return out;
}

/** A paragraph of ordinary English prose with about this many words. */
export const prose = (words: number, seed = 1): string => {
  const list = "the of and to in that it was he for with as his on be at by had not are but from have they which one you were her all she there would their we him been has when who will more no if out so said what up its about into than them can only other new some could time these two may then do first any my now such like our over man me even most made after also did many before must through back years where much your way well down should because each just those people mr how too little state good very make world still own see men work long get here between both life being under never day same another know while last might us great old year off come since against go came right used take three".split(" ");
  let n = seed * 9301;
  const pick = () => { n = (n * 9301 + 49297) % 233280; return list[Math.floor((n / 233280) * list.length)]; };
  const out: string[] = [];
  while (out.length < words) { const s = Array.from({ length: 8 + (n % 9) }, pick); s[0] = s[0][0].toUpperCase() + s[0].slice(1); s[s.length - 1] += "."; out.push(...s); }
  return out.slice(0, words).join(" ").replace(/[.]?$/, ".");
};

/** Words in a Word file, with the marks that say how they look: run("not", "<w:i/>"). */
export const run = (text: string, looks = ""): string => `<w:r>${looks && `<w:rPr>${looks}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
/** A paragraph of a Word file. `list` is [which list, level]. */
export const para = (content: string, style = "", list?: [number, number]): string =>
  `<w:p><w:pPr>${style && `<w:pStyle w:val="${style}"/>`}${list ? `<w:numPr><w:ilvl w:val="${list[1]}"/><w:numId w:val="${list[0]}"/></w:numPr>` : ""}</w:pPr>${content.startsWith("<") ? content : run(content)}</w:p>`;
export const table = (rows: string[][], props = ""): string => `<w:tbl>${rows.map((r) => `<w:tr>${props}${r.map((c) => (c.startsWith("<w:tc>") ? c : `<w:tc>${para(c)}</w:tc>`)).join("")}</w:tr>`).join("")}</w:tbl>`;
export const wordPicture = (rel: string, about = "", side = 300): string => `<w:r><w:drawing><wp:inline><wp:extent cx="${side * 9525}" cy="${side * 9525}"/><wp:docPr id="1" name="Picture 1" descr="${about}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rel}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

const OPENING = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const xml = (name: string, inner: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${name} ${OPENING}>${inner}</w:${name}>`;
const styleOf = (id: string, name: string, more = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${more}</w:style>`;
const listOf = (id: number, levels: [kind: string, label: string][]) => `<w:abstractNum w:abstractNumId="${id}">${levels.map(([kind, label], i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${kind}"/><w:lvlText w:val="${label}"/></w:lvl>`).join("")}</w:abstractNum>`;

export interface WordOptions {
  title?: string; author?: string;
  /** Relations: id → where it leads. Web addresses count as outside the file. */
  links?: Record<string, string>;
  footnotes?: Record<string, string>;
  files?: Record<string, Content>;
}
/** A Word file. Lists: 1 is numbered (1. a. i.), 2 has bullets, 3 numbers its headings (1, 1.1), 4 is another one like 1 that starts again. */
export function wordFile(body: string, o: WordOptions = {}, name = "notes.docx"): File {
  const rels = Object.entries(o.links ?? {}).map(([id, to]) => `<Relationship Id="${id}" Type="x" Target="${to}"${/^\w+:/.test(to) ? ' TargetMode="External"' : ""}/>`).join("");
  return zipFile({
    "[Content_Types].xml": "<Types/>",
    "_rels/.rels": '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "docProps/core.xml": `<cp:coreProperties xmlns:cp="c" xmlns:dc="d"><dc:title>${o.title ?? ""}</dc:title><dc:creator>${o.author ?? ""}</dc:creator></cp:coreProperties>`,
    "word/document.xml": xml("document", `<w:body>${body}<w:sectPr/></w:body>`),
    "word/_rels/document.xml.rels": `<Relationships>${rels}</Relationships>`,
    "word/styles.xml": xml("styles", styleOf("Title", "Title") + [1, 2, 3].map((n) => styleOf(`Heading${n}`, `heading ${n}`)).join("") + styleOf("Quote", "Quote") + styleOf("Caption", "caption") + styleOf("TOC1", "toc 1") + styleOf("Mine", "My heading", '<w:basedOn w:val="Heading2"/>') + styleOf("Numbered", "Numbered", '<w:basedOn w:val="Heading1"/><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr>') + styleOf("Code", "Source Code")),
    "word/numbering.xml": xml("numbering", listOf(1, [["decimal", "%1."], ["lowerLetter", "%2."], ["lowerRoman", "%3."]]) + listOf(2, [["bullet", "•"], ["bullet", "o"]]) + listOf(3, [["decimal", "%1"], ["decimal", "%1.%2"]]) +
      '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="3"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'),
    ...(o.footnotes ? { "word/footnotes.xml": xml("footnotes", Object.entries(o.footnotes).map(([id, t]) => `<w:footnote w:id="${id}">${t.startsWith("<") ? t : para(t)}</w:footnote>`).join("")) } : {}),
    ...o.files,
  }, name);
}
