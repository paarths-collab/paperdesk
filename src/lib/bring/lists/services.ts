// The comma-separated exports of Pocket, Instapaper, Raindrop and Readwise Reader. Columns are found by their names,
// never by their places: older and newer files differ.
import { addLink, tagList, when } from "./fields";
import { emptyList, type ListRead, type ListSource } from "./types";

type Row = Record<string, string>;
const has = (head: string[], ...names: string[]) => names.every((n) => head.includes(n));

/** Which service's list this header row is from, if any. */
export function serviceOf(head: string[]): Exclude<ListSource, "browser" | "omnivore" | "goodreads" | "papers"> | "" {
  if (has(head, "url", "time_added")) return "pocket";
  if (has(head, "url", "title", "selection", "folder")) return "instapaper";
  if (has(head, "url", "saved date", "reading progress")) return "reader";
  if (has(head, "url", "folder", "created") && (head.includes("excerpt") || head.includes("note"))) return "raindrop";
  return "";
}

const READERS = {
  pocket: (out: ListRead, r: Row) => addLink(out, r.url, { title: r.title, added: when(r.time_added), tags: tagList(r.tags, "|"), read: r.status === "archive" }),
  instapaper: (out: ListRead, r: Row) => {
    const folder = r.folder?.trim() ?? "", own = !/^(unread|archive|starred|)$/i.test(folder);
    const made = addLink(out, r.url, { title: r.title, added: when(r.timestamp), tags: tagList(r.tags), folder: own ? [folder] : [], read: /^archive$/i.test(folder), favourite: /^starred$/i.test(folder) });
    if (made && r.selection?.trim()) made.marks.push({ text: r.selection.trim(), note: "", created: made.added });
  },
  raindrop: (out: ListRead, r: Row) => {
    const folder = r.folder?.trim() ?? "";
    addLink(out, r.url, { title: r.title, note: r.note?.trim() ?? "", tags: tagList(r.tags), added: when(r.created), favourite: r.favorite === "true", folder: /^unsorted$/i.test(folder) ? [] : folder.split("/").map((f) => f.trim()).filter(Boolean) });
  },
  reader: (out: ListRead, r: Row) => addLink(out, r.url, { title: r.title, added: when(r["saved date"]), tags: tagList(r["document tags"]), read: Number(r["reading progress"]) >= 0.95 }),
};

export function readService(source: keyof typeof READERS, rows: Row[]): ListRead {
  const out = emptyList(source);
  for (const r of rows) READERS[source](out, r);
  return out;
}
