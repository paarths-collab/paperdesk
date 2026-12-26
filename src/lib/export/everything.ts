// A second, readable form of the whole library, to leave with: a zip with a Markdown file for each item (its text,
// highlights and notes), the notes, the cards and actions as tables, and the original files kept on this device.
// The backup stays the one copy that can be put back.
import { wholeDoc } from "../content";
import { db } from "../db";
import { buildTree, pathLabel } from "../folders";
import { sharedUrl } from "../shareable";
import type { Meanings } from "../meanings";
import { gather, KINDS, safeName, titleOf, type Link } from "./base";
import { plainPage } from "./markdown";
import { tableFiles } from "./tables";
import { zipWriter } from "./zip";

const live = async () => (await db().docs.toArray()).filter((d) => !d.deleted);

/** About how large it will be, said before it is made. */
export async function everythingSize(): Promise<{ items: number; bytes: number }> {
  const docs = await live(), ids = new Set(docs.map((d) => d.id));
  // Letters of a text take one to three bytes, and packing about halves them again.
  let bytes = docs.reduce((n, d) => n + (d.apart ? d.words * 6 : d.text.length), 0);
  await db().files.each((f) => { if (ids.has(/^ocr:(.+):img:\d+$/.exec(f.docId)?.[1] ?? f.docId)) bytes += f.size; });
  return { items: docs.length, bytes };
}

export async function everythingZip(meanings: Meanings, link: Link, told: (done: number, of: number) => void = () => {}): Promise<Blob> {
  const d = db(), zip = zipWriter();
  const [docs, bundle, folders] = await Promise.all([live(), gather({}, KINDS, meanings), d.folders.toArray()]);
  const tree = buildTree(folders), groups = new Map(bundle.groups.map((g) => [g.source?.id ?? "", g]));
  const top = "paperdesk", used = new Set<string>(), originals = new Set<string>();
  await zip.add(`${top}/READ ME.txt`, [
    "Everything from your Paperdesk library, in files that other programs open.",
    "", "items      one Markdown file for each item: its details, highlights, notes and text",
    "notes      notes that don’t belong to an item", "tables     highlights, notes, cards, actions and reading sessions (CSV)",
    "originals  the PDF, EPUB and other files that were on this device, and photos of pages",
    "", "Recordings you added to items aren’t here. What is in the Trash isn’t here. To put a library back into Paperdesk, use the backup file instead.",
  ].join("\r\n"));

  for (const [i, row] of docs.entries()) {
    told(i, docs.length);
    const doc = await wholeDoc(d, row);
    const g = groups.get(doc.id) ?? { source: { id: doc.id, title: doc.title, author: doc.author, site: doc.siteName, url: sharedUrl(doc), published: doc.published, added: doc.addedAt, lang: doc.lang ?? "", tags: doc.tags, kind: doc.kind, previewOnly: doc.previewOnly }, marks: [], notes: [], cards: [], actions: [] };
    const name = safeName(titleOf(g.source), used);
    const folder = doc.folderId ? pathLabel(tree, doc.folderId) : "";
    const file = await d.files.get(doc.id);
    let original = "";
    if (file) {
      const dot = file.name.lastIndexOf("."), ext = dot > 0 ? file.name.slice(dot).replace(/[^\w.]/g, "") : "";
      original = safeName(dot > 0 ? file.name.slice(0, dot) : file.name, originals) + ext;
      await zip.add(`${top}/originals/${original}`, file.blob, true);
    }
    // A paper book brought in as photos: those are its originals.
    const photos = await d.files.where("docId").startsWith(`ocr:${doc.id}:img:`).toArray();
    const pages = photos.length ? safeName(`${titleOf(g.source)} photos`, originals) : "";
    for (const p of photos) await zip.add(`${top}/originals/${pages}/page-${p.docId.slice(p.docId.lastIndexOf(":") + 1).padStart(4, "0")}.${p.type === "image/png" ? "png" : p.type === "image/webp" ? "webp" : "jpg"}`, p.blob, true);
    if (pages) original ||= pages;
    const more = [folder && `Folder: ${folder}`, original && `Original file: originals/${original}`].filter(Boolean).join("  \n");
    const page = plainPage({ ...g, cards: [], actions: [] }, link);
    await zip.add(`${top}/items/${name}.md`, `${page}${more ? `\n${more}\n` : ""}${doc.text.trim() ? `\n## Text\n\n${doc.text.trim()}\n` : ""}`);
    await new Promise((r) => setTimeout(r));
  }
  const loose = new Set<string>();
  for (const n of groups.get("")?.notes ?? []) await zip.add(`${top}/notes/${safeName(n.title, loose)}.md`, `# ${n.title}\n\n${n.md}\n`);
  for (const t of tableFiles(bundle, link)) await zip.add(`${top}/tables/${t.name}`, t.data);
  told(docs.length, docs.length);
  return zip.finish();
}
