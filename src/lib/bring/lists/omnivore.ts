// Omnivore's export: the list of articles, the saved pages (nothing to fetch for those) and the highlights.
import { decodeText } from "../../import/decode";
import type { Work } from "../../import/steps";
import type { Zip } from "../../import/zip";
import { addLink, when } from "./fields";
import { emptyList, skip, type ListRead, type Mark } from "./types";

export const isOmnivore = (names: string[]) => names.some((n) => /(^|\/)metadata_\d+_to_\d+\.json$/.test(n));

interface Meta { slug?: string; title?: string; author?: string; url?: string; state?: string; readingProgress?: number; labels?: unknown[]; savedAt?: string }

/** Quotes start with ">", a note follows its quote, and a block of #words holds the labels. */
export function omnivoreMarks(md: string, created: number): Mark[] {
  const marks: Mark[] = [];
  let quoting = false;
  for (const block of md.split(/\n{2,}/)) {
    if (block.startsWith(">")) {
      marks.push({ text: block.split("\n").map((l) => l.replace(/^> ?/, "")).join("\n").trim(), note: "", created });
      quoting = true;
    } else if (quoting && block.trim() && !/^(#[^\n#]+(\n\s*)?)+$/.test(block.trim())) {
      const last = marks[marks.length - 1];
      last.note = [last.note, block.trim()].filter(Boolean).join("\n\n");
    }
  }
  return marks.filter((m) => m.text);
}

export async function readOmnivore(zip: Zip, work: Work): Promise<ListRead> {
  const out = emptyList("omnivore"), seen = new Set<string>();
  const text = async (n: string) => decodeText(await zip.bytes(n));
  const beside = (dir: string, slug: string, ext: string) => zip.find(`${dir}/${slug}.${ext}`);
  for (const name of zip.names.filter((n) => /(^|\/)metadata_\d+_to_\d+\.json$/.test(n))) {
    let list: Meta[];
    try { list = JSON.parse(await text(name)) as Meta[]; } catch { skip(out, "in a damaged part of the file"); continue; }
    for (const m of Array.isArray(list) ? list : []) {
      await work.step();
      const added = when(m.savedAt);
      const made = addLink(out, m.url ?? "", {
        title: m.title ?? "", author: m.author ?? "", added, read: m.state === "Archived" || (m.readingProgress ?? 0) >= 95,
        tags: (m.labels ?? []).map((l) => (typeof l === "string" ? l : (l as { name?: string })?.name ?? "")).filter(Boolean),
      });
      if (!made || !m.slug || seen.has(m.slug)) continue;
      seen.add(m.slug);
      const page = beside("content", m.slug, "html"), marks = beside("highlights", m.slug, "md");
      if (page) made.html = await text(page);
      if (marks) made.marks = omnivoreMarks((await text(marks)).replace(/\r\n/g, "\n"), added);
    }
  }
  return out;
}
