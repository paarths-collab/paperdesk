// PDFs chosen for papers that wait without their text: each joins the paper it belongs to, told by the DOI or the
// title on its first page, instead of becoming a second item.
import { importFile, type Imported } from "../../import";
import { db } from "../../db";
import { fillIn } from "../../later";
import { getDoc } from "../../repo";
import { fold } from "../../search";
import { getKept, putFile } from "../../study";
import type { Doc } from "../../types";
import { isLater } from "./mark";
import { PAPER } from "./store";
import type { Paper } from "./types";

const squash = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, "");

/** Gives the chosen file's text to this item and keeps the file with it on this device. */
export async function addPdf(id: string, file: File, made?: Imported): Promise<Doc> {
  made ??= await importFile(file);
  const saved = await fillIn(id, made.result);
  try { await putFile({ docId: id, name: file.name, type: file.type || "application/pdf", blob: file }); } catch { /* no room: the text is there */ }
  return saved;
}

/** The waiting paper a PDF's first pages belong to. */
export function paperFor<T extends { title: string; doi: string }>(text: string, papers: T[]): T | undefined {
  const start = text.slice(0, 6000), lower = start.toLowerCase(), squashed = squash(start);
  const byDoi = papers.find((p) => p.doi && lower.includes(p.doi));
  // A short title could be found by chance.
  return byDoi ?? papers.filter((p) => squash(p.title).length >= 20 && squashed.includes(squash(p.title))).sort((a, b) => b.title.length - a.title.length)[0];
}

export async function waitingPapers(): Promise<{ id: string; title: string; doi: string }[]> {
  const out: { id: string; title: string; doi: string }[] = [];
  for (const doc of await db().docs.toArray()) {
    if (doc.deleted || !isLater(doc)) continue;
    const paper = await getKept<Paper>(doc.id, PAPER);
    if (paper) out.push({ id: doc.id, title: doc.title, doi: paper.data.doi });
  }
  return out;
}

export async function addPdfs(files: File[], onProgress?: (text: string) => void): Promise<{ joined: string[]; unmatched: string[] }> {
  let papers = await waitingPapers();
  const joined: string[] = [], unmatched: string[] = [];
  for (const file of files) {
    onProgress?.(`Reading ${file.name}`);
    try {
      const made = await importFile(file), paper = paperFor(made.result.text, papers);
      if (!paper) { unmatched.push(file.name); continue; }
      await addPdf(paper.id, file, made);
      joined.push((await getDoc(paper.id))!.title);
      papers = papers.filter((p) => p !== paper);
    } catch { unmatched.push(file.name); }
  }
  return { joined, unmatched };
}
