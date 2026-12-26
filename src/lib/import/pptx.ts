// PowerPoint (.pptx): one section per slide, its words in the order they would be read, and the speaker's notes.
import { flat, normalizeDate } from "../extract/text";
import { escAttr, escText } from "./blocks";
import type { Converted } from "./collect";
import { madeItem, tooLong } from "./made";
import { slideHtml, SLIDES_MAX, SLIDES_NOTE } from "./slides";
import type { Work } from "./steps";
import { all, attr, parseXml, plainName, resolve, textIn } from "./xml";
import { damaged, openZip, type Zip } from "./zip";

const DEPTH = 20;

/** The files a part of the document points to, by their ids. */
async function links(zip: Zip, part: string): Promise<Map<string, { to: string; type: string }>> {
  const cut = part.lastIndexOf("/") + 1, xml = await textIn(zip, `${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`);
  return new Map((xml ? all(parseXml(xml), "relationship") : []).flatMap((r) => {
    const to = attr(r, "targetmode") === "External" || attr(r, "TargetMode") === "External" ? "" : resolve(part, attr(r, "Target"))?.path ?? "";
    return to ? [[attr(r, "Id"), { to, type: attr(r, "Type") }] as const] : [];
  }));
}

const kind = (shape: Element) => attr(all(shape, "ph")[0], "type");
/** Where a shape stands on the slide: from the top down, then from the left. Shapes that say nothing keep their turn. */
const spot = (shape: Element): [number, number] => { const off = all(shape, "off")[0]; return off ? [Number(attr(off, "y")), Number(attr(off, "x"))] : [0, 0]; };

const run = (p: Element): string => [...p.children].map((c) => {
  const name = plainName(c);
  if (name === "br") return "<br>";
  if (name !== "r" && name !== "fld") return "";
  const pr = [...c.children].find((x) => plainName(x) === "rpr"), t = escText(all(c, "t")[0]?.textContent ?? "");
  const bold = attr(pr, "b") === "1" ? `<strong>${t}</strong>` : t;
  return attr(pr, "i") === "1" ? `<em>${bold}</em>` : bold;
}).join("");

/** The paragraphs of a text box; lines of a list become a list. */
function paragraphs(shape: Element, bulleted: boolean): string {
  let out = "", inList = false;
  for (const p of all(shape, "p")) {
    const html = run(p), pr = [...p.children].find((x) => plainName(x) === "ppr");
    if (!flat(html.replace(/<[^>]*>/g, ""))) continue;
    const item = !all(pr, "bunone").length && (bulleted || !!all(pr, "buchar").length || !!all(pr, "buautonum").length);
    if (item !== inList) out += item ? "<ul>" : "</ul>";
    inList = item;
    out += item ? `<li>${html}</li>` : `<p>${html}</p>`;
  }
  return out + (inList ? "</ul>" : "");
}

function shapeHtml(shape: Element, files: Map<string, { to: string }>, depth: number): string {
  const name = plainName(shape);
  if (depth > DEPTH) return "";
  if (name === "grpsp") return ordered(shape).map((s) => shapeHtml(s, files, depth + 1)).join("");
  if (name === "pic") {
    const to = files.get(attr(all(shape, "blip")[0], "embed"))?.to ?? "", alt = attr(all(shape, "cnvpr")[0], "descr");
    return to ? `<figure><img data-pic="${escAttr(to)}" alt="${escAttr(alt)}"></figure>` : "";
  }
  if (name === "graphicframe") return all(shape, "tbl").map((t) => `<table>${all(t, "tr").map((tr) => `<tr>${all(tr, "tc").map((tc) => `<td>${all(tc, "p").map(run).join("<br>")}</td>`).join("")}</tr>`).join("")}</table>`).join("");
  if (name !== "sp" || /^(sldNum|dt|ftr|hdr)$/.test(kind(shape))) return "";
  // The body of a slide is a list unless it says otherwise.
  return paragraphs(shape, !!all(shape, "ph").length && /^(body|obj|)$/.test(kind(shape)));
}

const ordered = (tree: Element) => [...tree.children].filter((c) => /^(sp|pic|graphicframe|grpsp)$/.test(plainName(c)))
  .map((c, i) => ({ c, i, at: spot(c) })).sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.i - b.i).map((x) => x.c);

export async function readPptx(file: File, work: Work): Promise<Converted> {
  const zip = await openZip(file), main = "ppt/presentation.xml", xml = await textIn(zip, main);
  if (!xml) throw damaged();
  const files = await links(zip, main);
  const slides = all(parseXml(xml), "sldid").flatMap((s) => {
    const id = [...s.attributes].find((a) => /:id$/.test(a.name))?.value ?? "", to = files.get(id)?.to;
    return to ? [to] : [];
  });
  if (!slides.length) throw damaged();
  if (slides.length > SLIDES_MAX) throw tooLong();
  const parts: string[] = [];
  for (const [i, path] of slides.entries()) {
    work.say(`Slide ${i + 1} of ${slides.length}`, i + 1, slides.length);
    const slide = parseXml(await textIn(zip, path)), rels = await links(zip, path), tree = all(slide, "sptree")[0];
    const shapes = tree ? ordered(tree) : [];
    const titled = shapes.find((s) => /^(title|ctrTitle)$/.test(kind(s)));
    const notesAt = [...rels.values()].find((r) => r.type.endsWith("/notesSlide"))?.to;
    const notes = notesAt ? all(parseXml(await textIn(zip, notesAt)), "sp").filter((s) => kind(s) === "body").map((s) => paragraphs(s, false)).join("") : "";
    parts.push(slideHtml(i + 1, flat(titled ? all(titled, "p").map((p) => all(p, "t").map((t) => t.textContent).join("")).join(" ") : ""),
      shapes.filter((s) => s !== titled).map((s) => shapeHtml(s, rels, 0)).join(""), notes));
    await work.step();
  }
  const core = parseXml((await textIn(zip, "docProps/core.xml")) || "<m/>"), said = (name: string) => flat(all(core, name)[0]?.textContent);
  return madeItem({
    parts, zipped: true, extractor: "pptx", pictures: { bytes: (name, most) => zip.bytes(name, most) },
    title: said("title"), author: said("creator"), lang: said("language"), published: normalizeDate(said("created")), notes: [SLIDES_NOTE],
  }, file, work);
}
