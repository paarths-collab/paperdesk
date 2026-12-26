// What kind of file is this? The content decides. The name only helps where content can't tell (Markdown is plain
// text), and for a kind word about files Paperdesk can't open: what it is, and what to do instead.
import { ReaderError } from "../types";
import { decodeText, isText, namedEncoding, readText } from "./decode";
import { protectedBook } from "./mobi";
import { damaged, openZip, type Bytes, type Zip } from "./zip";

/** Kinds that each have a reader of their own, which takes the file as it is. */
export type Other = "mobi" | "fb2" | "rtf" | "odf" | "pptx" | "mhtml";

export type Sniffed =
  | { kind: "pdf" }
  | { kind: "eml" }
  | { kind: Other }
  | { kind: "epub" | "docx"; zip: Zip }
  | { kind: "markdown" | "text" | "html"; text: string; encoding?: string };

/** The most text one file may hold (the whole Bible is about 5 MB). */
const TEXT_MAX = 25 * 1024 * 1024;

const refuse = (message: string) => new ReaderError("not-html", message);
const OPENS = "Paperdesk opens EPUB, PDF, Word, Kindle books without copy protection, FictionBook, rich text, OpenDocument, PowerPoint, Markdown, text, saved web pages and saved letters.";
const WHY = {
  unknown: `Paperdesk can’t open this kind of file. ${OPENS}`,
  empty: "This file is empty. If it was still downloading, wait until that’s done and try again.",
  long: "This file has more text than Paperdesk can hold (over 25 MB). Split it, and add the parts.",
  sheet: "This is a spreadsheet, not something to read through. If you want to read it here, save it as a PDF and add that.",
  pages: "This is a Pages document. In Pages choose File, Export To, then EPUB or Word, and add that.",
  comic: "This is a set of pictures, such as a comic. Paperdesk needs words it can read, so it can’t open it.",
  archive: "This is a zip archive. Unpack it first, then add the files that are in it.",
  oldWord: "This is an older Word file (.doc). Save it as .docx or PDF first (Word, Google Docs and LibreOffice can), and add that.",
  locked: "This file is locked with a password. Save a copy without one, and add that.",
  pointer: "This is only a shortcut to an online document. Download it as EPUB or Word first, or paste its link.",
  ticket: "This is only a ticket for a copy-protected book, not the book itself. The book can be read in the shop’s own app or in Adobe Digital Editions.",
  backup: "This is a Paperdesk backup. You can bring it back in Settings, under Backup and storage.",
  picture: "This is a picture. Paperdesk can’t read the words in pictures, so it can’t open it.",
  media: `This is a sound or video file. ${OPENS}`,
  page: "This isn’t the book itself but a web page, perhaps one asking you to sign in. Sign in where you got it and download it again.",
};

const starts = (b: Bytes, ...codes: number[]) => codes.every((c, i) => b[i] === c);
const ascii = (b: Bytes, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** Zip archives: which of the many formats that are one? */
async function zipped(file: File): Promise<Sniffed> {
  const zip = await openZip(file), has = (r: RegExp) => zip.names.some((n) => r.test(n));
  const type = zip.find("mimetype") ? decodeText(await zip.bytes("mimetype", 200)).trim() : "";
  if (zip.find("META-INF/container.xml") || type === "application/epub+zip") return { kind: "epub", zip };
  if (zip.find("[Content_Types].xml")) {
    if (has(/^ppt\//i)) return { kind: "pptx" };
    if (has(/^xl\//i)) throw refuse(WHY.sheet);
    return { kind: "docx", zip };
  }
  if (/opendocument\.(text|presentation)/.test(type)) return { kind: "odf" };
  if (/opendocument\.spreadsheet/.test(type)) throw refuse(WHY.sheet);
  if (has(/^Index\/.*\.iwa$|^index\.xml(\.gz)?$/i)) throw refuse(WHY.pages);
  if (has(/\.fb2$/i)) return { kind: "fb2" };
  if (zip.names.filter((n) => !/^__MACOSX|\.(xml|txt|nfo)$/i.test(n)).every((n) => /\.(jpe?g|png|gif|webp|avif)$/i.test(n))) throw refuse(WHY.comic);
  throw refuse(WHY.archive);
}

/** Markdown is plain text with a few signs in it. One kind of sign can be chance; two kinds hardly are. */
export function looksLikeMarkdown(text: string): boolean {
  const s = text.slice(0, 30_000), n = (r: RegExp) => (s.match(r) ?? []).length;
  const signs = [
    n(/^#{1,6} +\S/gm) > 0, n(/\[[^\]\n]+\]\((?:https?:|#|mailto:|\.{0,2}\/)[^)\s]*\)/g) > 0, n(/^(?:```|~~~)/gm) > 1, n(/\*\*[^*\s][^*\n]*\*\*/g) > 1,
    n(/^\|.+\|\s*\n\|[ :|-]+\|/gm) > 0, n(/^\s*[-*] \[[ xX]\] /gm) > 1, n(/^> /gm) > 1,
  ];
  return /^---\r?\n(?:[\w-]+:.*\r?\n|[ \t-].*\r?\n)+(?:---|\.\.\.)\r?\n/.test(s) || signs.filter(Boolean).length > 1;
}

function textKind(text: string, file: File, ext: string): Sniffed {
  const head = text.slice(0, 3000).trimStart();
  if (/^\{\\rtf/.test(head)) return { kind: "rtf" };
  if (/^MIME-Version:|^From:.*[\s\S]*^Content-Type: multipart\/related/im.test(head.slice(0, 1500)) && /multipart\/related/i.test(head)) return { kind: "mhtml" };
  if (/<fulfillmentToken\b/i.test(head)) throw refuse(WHY.ticket);
  if (/<FictionBook\b/i.test(head)) return { kind: "fb2" };
  if (/^\{\s*"(?:app|version)"\s*:/.test(head) && /"app"\s*:\s*"(?:paperdesk|reader)"/.test(head)) throw refuse(WHY.backup);
  const html = /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html|head|body)\b/i.test(head);
  if (html && /^(epub|pdf|docx|mobi|azw3?)$/.test(ext)) throw refuse(WHY.page);
  if (html || /^x?html?$|^xht$/.test(ext) || (file.type === "text/html" && /<\w+[^>]*>/.test(head))) return { kind: "html", text };
  if (/^(md|markdown|mdown|mkdn?|mdwn)$/.test(ext) || file.type === "text/markdown" || looksLikeMarkdown(text)) return { kind: "markdown", text };
  return { kind: "text", text };
}

/** `encoding` is the one the person chose for a text whose letters looked wrong (encodings.ts). */
export async function sniff(file: File, encoding = ""): Promise<Sniffed> {
  const ext = /\.([a-z\d]+)$/i.exec(file.name)?.[1].toLowerCase() ?? "";
  if (/^g(doc|sheet|slides)$/.test(ext)) throw refuse(WHY.pointer);
  // Kindle's own newest kinds are always copy-protected.
  if (/^(kfx|kpf)$/.test(ext)) throw protectedBook();
  if (!file.size) throw refuse(WHY.empty);
  const head: Bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (ascii(head, 0, 1024).includes("%PDF-")) return { kind: "pdf" };
  if (starts(head, 0x50, 0x4b) && head[2] < 9) return zipped(file);
  if (/^(BOOKMOBI|TEXtREAd)$/.test(ascii(head, 60, 68))) return { kind: "mobi" };
  if (starts(head, 0xea, 0x44, 0x52, 0x4d) || /^(TPZ|CONT\x02)/.test(ascii(head, 0, 5))) throw protectedBook();
  if (ascii(head, 0, 8) === "bplist00" && ext === "webarchive") return { kind: "mhtml" };
  if (starts(head, 0xd0, 0xcf, 0x11, 0xe0)) {
    // Locked .docx files are wrapped in the old format. What is inside has its name in there, in two-byte letters.
    const all = ascii16(new Uint8Array(await file.slice(0, 2_000_000).arrayBuffer()));
    throw refuse(all.includes("EncryptedPackage") ? WHY.locked : /^(xls|ppt|msg)$/.test(ext) ? WHY.unknown : WHY.oldWord);
  }
  if (/^image\//.test(file.type) || starts(head, 0x89, 0x50, 0x4e, 0x47) || starts(head, 0xff, 0xd8, 0xff) || starts(head, 0x47, 0x49, 0x46, 0x38)) throw refuse(WHY.picture);
  if (/^(audio|video)\//.test(file.type)) throw refuse(WHY.media);
  if (!isText(head)) throw /^(epub|docx|pdf)$/.test(ext) ? damaged() : refuse(WHY.unknown);
  // A saved letter (.eml). Its own parts say how their letters are written, so it isn't decoded here. A saved web
  // page (.mht) is built the same way and some browsers give it a letter's type: its name says which it is.
  if (ext === "eml" || (file.type === "message/rfc822" && !/^mht(ml)?$/.test(ext))) return { kind: "eml" };
  if (file.size > TEXT_MAX) throw new ReaderError("too-big", WHY.long);
  const bytes: Bytes = new Uint8Array(await file.arrayBuffer()), read = readText(bytes, namedEncoding(bytes), encoding);
  if (!read.text.trim()) throw refuse(WHY.empty);
  return { ...(textKind(read.text, file, ext) as Extract<Sniffed, { text: string }>), encoding: read.encoding };
}

/** The letters of two-byte text, wherever it is in the bytes. */
function ascii16(b: Bytes): string {
  let out = "";
  for (let i = 0; i + 1 < b.length; i += 2) if (b[i] > 31 && b[i] < 127 && !b[i + 1]) out += String.fromCharCode(b[i]);
  return out;
}
