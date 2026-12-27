// An item as an EPUB for an e-reader: its text in chapters with a list of contents, the pictures that are on this
// device (nothing is fetched), its language, and the highlights at the end if wanted.
import { wholeDoc } from "../content";
import { db } from "../db";
import { MATH_ATTR } from "../extract/mathml";
import { openZip } from "../import/zip";
import { PICTURES } from "../pictures";
import { dropPersonalLinks, sharedUrl } from "../shareable";
import type { Doc } from "../types";
import { escapeHtml, type Mark } from "./base";
import { zipWriter } from "./zip";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/svg+xml": "svg", "image/webp": "webp" };
const byName: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" };

interface Picture { name: string; type: string; blob: Blob }

/** A picture's bytes, if this device has them: in the text itself, kept for reading offline, or in the original file. */
function pictureSource(docId: string): (img: Element) => Promise<Blob | undefined> {
  let original: Promise<Awaited<ReturnType<typeof openZip>> | undefined> | undefined;
  return async (img) => {
    const src = img.getAttribute("src") ?? "", path = img.getAttribute("data-asset");
    if (path) {
      original ??= db().files.get(docId).then((f) => (f ? openZip(f.blob) : undefined)).catch(() => undefined);
      const zip = await original, entry = zip?.find(path);
      if (entry) return new Blob([await zip!.bytes(entry)], { type: byName[entry.split(".").pop()!.toLowerCase()] ?? "" });
    }
    const data = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src);
    if (data) {
      const raw = data[2] ? atob(data[3]) : decodeURIComponent(data[3]);
      return new Blob([data[2] ? Uint8Array.from(raw, (c) => c.charCodeAt(0)) : raw], { type: data[1] });
    }
    if (/^https?:/i.test(src) && typeof caches !== "undefined") {
      const url = new URL(src);
      url.protocol = "https:";
      url.hash = "";
      return (await (await caches.open(PICTURES)).match(url.href))?.blob();
    }
    return undefined;
  };
}

/** The blocks of the article, without wrappers around all of it. */
function blocksOf(body: Element): ChildNode[] {
  let box = body;
  while (box.children.length === 1 && /^(div|article|section|main)$/i.test(box.firstElementChild!.tagName) && ![...box.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) box = box.firstElementChild!;
  return [...box.childNodes];
}

const LONGEST = 60_000;
/** Chapters: a new one at each first or second level heading, and when one grows too long for an e-reader. */
function chapters(nodes: ChildNode[]): ChildNode[][] {
  const out: ChildNode[][] = [[]];
  let size = 0;
  for (const n of nodes) {
    const heading = n.nodeType === 1 && /^H[12]$/.test((n as Element).tagName);
    if (out.at(-1)!.length && (heading || size > LONGEST)) { out.push([]); size = 0; }
    out.at(-1)!.push(n);
    size += n.textContent?.length ?? 0;
  }
  return out;
}

/** Signs that XML doesn't allow. */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
const xml = (s: string) => escapeHtml(clean(s));
const serial = new XMLSerializer();

const page = (title: string, lang: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${xml(title)}</title><link rel="stylesheet" href="style.css"/></head>
<body dir="auto">${body}</body>
</html>`;
const STYLE = "body{line-height:1.5}img{max-width:100%;height:auto}blockquote{margin:1em 0;padding-inline-start:1em;border-inline-start:2px solid}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid;padding:.2em .4em}";

export async function epubOf(row: Doc, marks: Mark[] = [], now = new Date()): Promise<Blob> {
  const doc = await wholeDoc(db(), row);
  const title = clean((doc.title.trim() || "Untitled")), lang = xml(doc.lang || "en");
  const parsed = new DOMParser().parseFromString(doc.html || doc.text.split(/\n\s*\n/).map((p) => `<p>${escapeHtml(p)}</p>`).join(""), "text/html");
  const body = parsed.body;
  body.querySelectorAll("script,style,iframe,object,embed,form,input,button,video,audio,source,noscript,template").forEach((e) => e.remove());

  const pictures: Picture[] = [], known = new Map<string, string>(), bytes = pictureSource(doc.id);
  for (const img of [...body.querySelectorAll("img")]) {
    const key = img.getAttribute("data-asset") || img.getAttribute("src") || "";
    let name = known.get(key);
    if (name === undefined) {
      const blob = await bytes(img).catch(() => undefined), ext = blob && TYPES[blob.type];
      name = ext ? `pictures/${pictures.length + 1}.${ext}` : "";
      if (ext) pictures.push({ name, type: blob!.type, blob: blob! });
      known.set(key, name);
    }
    const alt = img.getAttribute("alt") ?? "";
    if (name) { img.setAttribute("src", name); img.setAttribute("alt", alt); }
    else img.replaceWith(parsed.createTextNode(alt ? `[Picture: ${alt}]` : ""));
  }
  body.querySelectorAll("picture").forEach((p) => p.replaceWith(...p.querySelectorAll("img")));
  for (const el of body.querySelectorAll("*")) for (const a of [...el.attributes]) {
    // What sets out a formula stays on a formula: without it a binomial would turn into a fraction.
    if (!/^(href|src|alt|id|lang|dir|colspan|rowspan|width|height|title|cite|start)$/.test(a.name) && !(el.closest("math") && MATH_ATTR.includes(a.name))) el.removeAttribute(a.name);
    else if (a.name === "href" && !/^(https?:|mailto:|#)/i.test(a.value)) el.removeAttribute(a.name);
  }

  dropPersonalLinks(doc, body);

  const parts = chapters(blocksOf(body));
  // A link within the text must say which chapter its target landed in; a second use of an id is dropped.
  const places = new Map<string, string>();
  parts.forEach((nodes, i) => nodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    for (const el of [n as Element, ...(n as Element).querySelectorAll("[id]")]) {
      if (!el.id) continue;
      if (places.has(el.id) || !/^[A-Za-z_][\w.-]*$/.test(el.id)) el.removeAttribute("id");
      else places.set(el.id, `c${i + 1}.xhtml`);
    }
  }));
  body.querySelectorAll('a[href^="#"]').forEach((a) => {
    const id = a.getAttribute("href")!.slice(1), file = places.get(id);
    if (file) a.setAttribute("href", `${file}#${id}`); else a.removeAttribute("href");
  });

  const names = parts.map((nodes, i) => {
    const head = nodes.find((n) => n.nodeType === 1 && /^H[1-6]$/.test((n as Element).tagName));
    return head?.textContent?.trim() || (i ? `Part ${i + 1}` : title);
  });
  const files = parts.map((nodes, i) => ({ id: `c${i + 1}`, name: names[i], body: `${i ? "" : `<h1>${xml(title)}</h1>${doc.author ? `<p>${xml(doc.author)}</p>` : ""}`}${clean(nodes.map((n) => serial.serializeToString(n)).join("")).replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, "")}` }));
  if (marks.length) files.push({
    id: "highlights", name: "Your highlights",
    body: `<h1>Your highlights</h1>${marks.map((m) => `<blockquote><p dir="auto">${xml(m.text)}</p></blockquote><p>${xml([m.label, m.section].filter(Boolean).join(" · "))}</p>${m.note ? `<p dir="auto">${xml(m.note)}</p>` : ""}`).join("")}`,
  });

  const id = `urn:paperdesk:${xml(doc.id)}`, modified = now.toISOString().replace(/\.\d{3}/, "");
  const item = (i: string, href: string, type: string, extra = "") => `<item id="${i}" href="${href}" media-type="${type}"${extra}/>`;
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>${lang}</dc:language>${doc.author ? `<dc:creator>${xml(doc.author)}</dc:creator>` : ""}${/^https?:/i.test(sharedUrl(doc)) ? `<dc:source>${xml(doc.url)}</dc:source>` : ""}<meta property="dcterms:modified">${modified}</meta></metadata>
<manifest>${item("nav", "nav.xhtml", "application/xhtml+xml", ' properties="nav"')}${item("ncx", "toc.ncx", "application/x-dtbncx+xml")}${item("css", "style.css", "text/css")}${files.map((f) => item(f.id, `${f.id}.xhtml`, "application/xhtml+xml", f.body.includes("<math") ? ' properties="mathml"' : "")).join("")}${pictures.map((p, i) => item(`p${i + 1}`, p.name, p.type)).join("")}</manifest>
<spine toc="ncx">${files.map((f) => `<itemref idref="${f.id}"/>`).join("")}</spine>
</package>`;
  const nav = page(title, lang, `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${files.map((f) => `<li><a href="${f.id}.xhtml">${xml(f.name)}</a></li>`).join("")}</ol></nav>`);
  // Older e-readers look for this list instead.
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${xml(title)}</text></docTitle>
<navMap>${files.map((f, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xml(f.name)}</text></navLabel><content src="${f.id}.xhtml"/></navPoint>`).join("")}</navMap></ncx>`;

  const zip = zipWriter(now);
  await zip.add("mimetype", "application/epub+zip", true);
  await zip.add("META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  await zip.add("OEBPS/content.opf", opf);
  await zip.add("OEBPS/nav.xhtml", nav);
  await zip.add("OEBPS/toc.ncx", ncx);
  await zip.add("OEBPS/style.css", STYLE);
  for (const f of files) await zip.add(`OEBPS/${f.id}.xhtml`, page(f.name, lang, f.body));
  for (const p of pictures) await zip.add(`OEBPS/${p.name}`, p.blob, true);
  return zip.finish("application/epub+zip");
}
