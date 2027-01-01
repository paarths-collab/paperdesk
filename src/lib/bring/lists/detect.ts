// What a file of saved links is, told from what is inside it. Only links, their details and saved pages are read; in a
// Safari export only the bookmarks are ever opened.
import { decodeText, isText } from "../../import/decode";
import { startWork, type Progress, type Work } from "../../import/steps";
import { openZip } from "../../import/zip";
import { parseCsv, records } from "../csv";
import { isBookmarks, isPocketHtml, readBookmarks, readPocketHtml } from "./bookmarks";
import { webLink, when } from "./fields";
import { isGoodreads, readGoodreads } from "./goodreads";
import { isOmnivore, readOmnivore } from "./omnivore";
import { isBibtex, isCsl, isRis, isZoteroCsv, readBibtex, readCsl, readRis, readZoteroCsv } from "./papers";
import { readService, serviceOf } from "./services";
import { skip, type ListRead, type Mark } from "./types";

const TEXT_MAX = 60 * 1024 * 1024, ZIP_MAX = 500 * 1024 * 1024, ENTRIES = 60_000;
export const UNKNOWN = "isn’t a list of saved links Paperdesk knows.";

/** A list from the words of a file, or null. */
export function readListText(name: string, text: string): ListRead | null {
  const start = text.slice(0, 3000).replace(/^\uFEFF/, "").trimStart();
  if (isBookmarks(start)) return readBookmarks(text);
  if (isPocketHtml(start)) return readPocketHtml(text);
  if (isRis(start)) return readRis(text);
  if (start.startsWith("[")) {
    try { const data: unknown = JSON.parse(text); return isCsl(data) ? readCsl(data) : null; } catch { return null; }
  }
  if (/\.bib$/i.test(name) ? isBibtex(text) : /^@[a-z]+\s*\{/i.test(start)) return readBibtex(text);
  const header = start.split(/\r?\n/, 1)[0];
  const head = (parseCsv(header)[0] ?? []).map((h) => h.trim().toLowerCase());
  const service = serviceOf(head);
  if (!service && !isGoodreads(head) && !isZoteroCsv(head)) return null;
  const rows = records(parseCsv(text));
  return service ? readService(service, rows) : isGoodreads(head) ? readGoodreads(rows) : readZoteroCsv(rows);
}

/** Pocket keeps its highlights in files of their own. */
export function pocketMarks(json: string): Map<string, Mark[]> {
  const out = new Map<string, Mark[]>();
  let list: unknown;
  try { list = JSON.parse(json); } catch { return out; }
  for (const a of Array.isArray(list) ? list as { url?: string; highlights?: { quote?: string; created_at?: number }[] }[] : []) {
    const url = webLink(a?.url);
    const marks = (a?.highlights ?? []).filter((h) => h.quote?.trim()).map((h) => ({ text: h.quote!.trim(), note: "", created: when(h.created_at) }));
    if (url && marks.length) out.set(url, [...(out.get(url) ?? []), ...marks]);
  }
  return out;
}

async function readZipList(file: File, work: Work): Promise<ListRead[] | string> {
  if (file.size > ZIP_MAX) return "is too large to open here.";
  const zip = await openZip(file);
  if (zip.names.length > ENTRIES) return "holds more files than Paperdesk can go through.";
  if (isOmnivore(zip.names)) return [await readOmnivore(zip, work)];
  const found: ListRead[] = [], marks = new Map<string, Mark[]>();
  const text = async (n: string) => decodeText(await zip.bytes(n));
  for (const name of zip.names) {
    await work.step();
    if (/(^|\/)annotations\/[^/]+\.json$/i.test(name)) for (const [url, m] of pocketMarks(await text(name))) marks.set(url, [...(marks.get(url) ?? []), ...m]);
    else if (/\.csv$/i.test(name)) {
      // Only the first line is looked at until a file is known to be a list: a Safari export also holds passwords.
      const header = new TextDecoder().decode((await zip.bytes(name, 400)).subarray(0, 400)).split(/\r?\n/, 1)[0];
      const service = serviceOf((parseCsv(header)[0] ?? []).map((h) => h.trim().toLowerCase()));
      if (service) found.push(readService(service, records(parseCsv(await text(name)))));
    } else if (/\.html?$/i.test(name) && isBookmarks(new TextDecoder().decode((await zip.bytes(name, 500)).subarray(0, 500)))) {
      const read = readBookmarks(await text(name));
      if (zip.names.some((n) => /passwords|paymentcards|history/i.test(n))) read.notes.push("Only the bookmarks were opened. The passwords, cards and history in that file weren’t read.");
      found.push(read);
    }
  }
  for (const read of found) for (const item of read.items) item.marks.push(...(marks.get(item.url) ?? []));
  return found.length ? found : UNKNOWN;
}

/** Several files of one service are one list; of different services, one list each. */
export function joinLists(reads: ListRead[]): ListRead[] {
  const by = new Map<string, ListRead>();
  for (const r of reads) {
    const has = by.get(r.source);
    if (!has) { by.set(r.source, r); continue; }
    has.items.push(...r.items);
    has.books.push(...r.books);
    for (const [why, n] of r.skipped) skip(has, why, n);
    has.notes.push(...r.notes);
  }
  return [...by.values()];
}

export async function readLists(files: File[], options: { onProgress?: (p: Progress) => void; signal?: AbortSignal } = {}): Promise<{ lists: ListRead[]; troubles: string[] }> {
  const work = startWork(options.onProgress, options.signal), found: ListRead[] = [], troubles: string[] = [];
  for (const [i, file] of files.slice(0, 200).entries()) {
    work.say(`Reading ${file.name}`, i, files.length);
    await work.step();
    try {
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      let read: ListRead[] | string;
      if (head[0] === 0x50 && head[1] === 0x4b) read = await readZipList(file, work);
      else if (file.size > TEXT_MAX) read = "is too large to be a list.";
      else {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const one = isText(bytes) ? readListText(file.name, decodeText(bytes)) : null;
        read = one ? [one] : UNKNOWN;
      }
      if (typeof read === "string") troubles.push(`“${file.name}” ${read}`);
      else found.push(...read);
    } catch (e) {
      if (options.signal?.aborted) throw e;
      troubles.push(`“${file.name}” couldn’t be read. ${(e as Error).message || ""}`.trim());
    }
  }
  return { lists: joinLists(found), troubles };
}
