// Kindle and Mobipocket books without copy protection (.mobi, .prc, .azw, .azw3, .azw4), written from the public
// description of the format (MobileRead wiki). A copy-protected one is recognised and never opened.
import { ReaderError } from "../types";
import { escText } from "./blocks";
import type { Converted } from "./collect";
import { HTML_MAX, madeItem, tooLong } from "./made";
import { kf8Parts, mobi6Parts, type Entry } from "./mobi-text";
import { PROTECTED } from "./protected";
import { readIndex } from "./mobi-index";
import { unpacker } from "./mobi-unpack";
import type { Work } from "./steps";
import { damaged, type Bytes } from "./zip";

export const protectedBook = () => new ReaderError("not-html", PROTECTED);

const NONE = 0xffffffff, MAX_RECORDS = 40_000, FILE_MAX = 120 * 1024 * 1024;

/** The records of a Palm database, which is what every one of these files is. */
export function records(b: Bytes): Bytes[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = b.length >= 80 ? v.getUint16(76) : 0;
  if (!n || n > MAX_RECORDS || 78 + n * 8 > b.length) throw damaged();
  const at = Array.from({ length: n }, (_, i) => v.getUint32(78 + i * 8));
  return at.map((from, i) => {
    const to = i + 1 < n ? at[i + 1] : b.length;
    if (from > to || to > b.length) throw damaged();
    return b.subarray(from, to);
  });
}

export interface Head {
  compression: number;
  textLength: number;
  textRecords: number;
  /** 0 for a plain Palm text, which has no more than the above. */
  version: number;
  encoding: string;
  title: string;
  exth: Map<number, Bytes[]>;
  u32(at: number): number;
  extra: number;
}

export function header(r: Bytes): Head {
  if (r.length < 16) throw damaged();
  const v = new DataView(r.buffer, r.byteOffset, r.byteLength);
  if (v.getUint16(12)) throw protectedBook();
  const mobi = r.length > 132 && String.fromCharCode(...r.subarray(16, 20)) === "MOBI";
  const length = mobi ? v.getUint32(20) : 0;
  const u32 = (at: number) => (mobi && at + 4 <= Math.min(r.length, 16 + length) ? v.getUint32(at) : NONE);
  const encoding = mobi && v.getUint32(28) === 65001 ? "utf-8" : "windows-1252";
  const text = (b: Bytes) => new TextDecoder(encoding).decode(b);
  const exth = new Map<number, Bytes[]>(), from = 16 + length;
  if (mobi && u32(128) !== NONE && u32(128) & 0x40 && String.fromCharCode(...r.subarray(from, from + 4)) === "EXTH") {
    let at = from + 12;
    for (let i = Math.min(2000, v.getUint32(from + 8)); i > 0 && at + 8 <= r.length; i--) {
      const type = v.getUint32(at), size = v.getUint32(at + 4);
      if (size < 8 || at + size > r.length) break;
      exth.set(type, [...(exth.get(type) ?? []), r.subarray(at + 8, at + size)]);
      at += size;
    }
  }
  const nameAt = u32(84), nameLength = u32(88);
  return {
    compression: v.getUint16(0), textLength: v.getUint32(4), textRecords: v.getUint16(8), version: mobi ? v.getUint32(36) : 0, encoding,
    title: mobi && nameAt !== NONE && nameAt + nameLength <= r.length ? text(r.subarray(nameAt, nameAt + nameLength)) : "",
    exth, u32, extra: mobi && length >= 0xe4 && r.length >= 0xf4 ? v.getUint16(0xf2) : 0,
  };
}

/** The whole text as bytes, unpacked record by record. `first` is the record of the header it belongs to. */
async function rawText(all: Bytes[], head: Head, first: number, work: Work): Promise<Bytes> {
  if (head.textLength > HTML_MAX) throw tooLong();
  if (!head.textRecords || first + head.textRecords >= all.length) throw damaged();
  const unpack = unpacker(head, all, first), out: Bytes[] = [];
  let size = 0;
  for (let i = 1; i <= head.textRecords; i++) {
    const part = unpack(all[first + i]);
    size += part.length;
    if (size > HTML_MAX) throw tooLong();
    out.push(part);
    if (i % 8 === 0) { work.say("Unpacking the book", i, head.textRecords); await work.step(); }
  }
  const raw = new Uint8Array(size);
  let at = 0;
  for (const p of out) { raw.set(p, at); at += p.length; }
  return raw;
}

const PIC = /^(\xff\xd8\xff|\x89PNG|GIF8|BM)/;
const isPicture = (r: Bytes | undefined) => !!r && PIC.test(String.fromCharCode(...r.subarray(0, 4)));

/** A print replica (AZW4) is a PDF in a wrapper. */
function pdfInside(raw: Bytes, name: string): File {
  const s = new TextDecoder("latin1").decode(raw), from = s.indexOf("%PDF-"), to = s.lastIndexOf("%%EOF");
  if (from < 0 || to < from) throw damaged();
  return new File([raw.slice(from, to + 6)], name.replace(/\.[a-z\d]+$/i, "") + ".pdf", { type: "application/pdf" });
}

/** A plain Palm text: paragraphs between line ends. */
const plainParts = (text: string): string[] => text.split(/(?:\r?\n){2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${escText(p).replace(/\r?\n/g, " ")}</p>`);

/** A book, or for a print replica the PDF inside it. */
export async function readMobi(file: File, work: Work): Promise<Converted | File> {
  if (file.size > FILE_MAX) throw tooLong();
  const all = records(new Uint8Array(await file.arrayBuffer()));
  let head = header(all[0]), first = 0;
  const text = (b: Bytes | undefined) => (b ? new TextDecoder(head.encoding).decode(b).trim() : "");
  const meta = head, say = (type: number) => text(meta.exth.get(type)?.[0]);
  // Where the pictures and other attachments start.
  const resources = meta.u32(108);
  // A file made for old and new Kindles holds the book twice: the newer copy is the better one.
  const boundary = meta.exth.get(121)?.[0];
  if (boundary?.length === 4) {
    const at = new DataView(boundary.buffer, boundary.byteOffset).getUint32(0);
    if (at !== NONE && at > 0 && at < all.length) { try { head = header(all[at]); first = at; } catch (e) { if ((e as ReaderError).message === PROTECTED) throw e; } }
  }
  const raw = await rawText(all, head, first, work);
  if (String.fromCharCode(...raw.subarray(0, 4)) === "%MOP") return pdfInside(raw, file.name);

  const picture = (n: number) => (resources !== NONE && isPicture(all[resources + n]) ? String(resources + n) : "");
  const pictures = { bytes: async (name: string) => all[Number(name)] ?? new Uint8Array() };
  const cover = meta.exth.get(201)?.[0], coverName = cover?.length === 4 ? picture(new DataView(cover.buffer, cover.byteOffset).getUint32(0)) : "";
  const kf8 = head.version >= 8;
  let parts: string[];
  if (!head.version) parts = plainParts(new TextDecoder("windows-1252").decode(raw));
  else {
    const at = (field: number) => { const i = head.u32(field); return i === NONE || first + i >= all.length ? -1 : first + i; };
    const index = (i: number) => (i < 0 ? null : readIndex(all, i));
    let contents: Entry[] = [];
    try { contents = index(at(0xf4))?.entries ?? []; } catch { /* a broken list of contents is done without */ }
    const names = index(at(0xf4));
    const label = (e: Entry) => text(names?.string(e.tags.get(3)?.[0] ?? -1));
    const doc = { raw, encoding: head.encoding, contents, label, picture };
    if (kf8) {
      const flows = at(0xc0), skeletons = index(at(0xfc)), fragments = index(at(0xf8));
      if (!skeletons || !fragments) throw damaged();
      parts = await kf8Parts(doc, flows < 0 ? null : all[flows], skeletons.entries, fragments.entries, work);
    } else parts = await mobi6Parts(doc, work);
  }
  const palm = new TextDecoder("latin1").decode(all[0].buffer.slice(0, 31)).split("\0")[0];
  const language = say(524);
  return madeItem({
    parts, extractor: "kindle", pictures, cover: coverName,
    title: say(503) || meta.title || (palm && !head.version ? palm.replace(/_/g, " ") : ""),
    author: (meta.exth.get(100) ?? []).map(text).map((a) => a.replace(/^([^,]+), ([^,]+)$/, "$2 $1")).join(", "),
    lang: /^[a-z]{2,3}(-[a-z\d]+)*$/i.test(language) ? language : "",
    published: /^\d{4}-\d\d-\d\d/.exec(say(106))?.[0] ?? "",
    subjects: (meta.exth.get(105) ?? []).map(text),
    summary: say(103).slice(0, 20_000).replace(/<[^<>]*>/g, " ").replace(/\s+/g, " ").slice(0, 600),
  }, file, work);
}
