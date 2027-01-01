// One way in for every file: EPUB, PDF, Word, Markdown, text and web pages. What is inside decides, not the name. The
// reader for a kind of file is loaded when the first such file comes in, so none of them slows down the rest of the app.
import { pdfSourceKey, pdfToResult } from "../extract/pdf";
import { ReaderError, type DocKind, type ExtractResult } from "../types";
import type { Converted } from "./collect";
import type { Other } from "./sniff";
import { startWork, type Progress, type Work } from "./steps";

export { wasStopped, type Progress } from "./steps";

export interface Imported {
  result: ExtractResult;
  kind: DocKind;
  /** The same file always has the same key: "file:" and the SHA-256 of its bytes. */
  sourceKey: string;
  /** What it is, for the line above the title: "Book · emma.epub". */
  kick: string;
  summary: string;
  tags: string[];
  genre: string;
  /** Pages of a PDF, else 0. */
  pages: number;
  /** Pictures that are only in the original file. */
  left: number;
  /** Is the original worth keeping on this device? For PDFs and EPUBs always, else only for pictures that are left in it. */
  keepOriginal: boolean;
  /** Set when the letters of a text file had to be guessed: which of ENCODINGS was taken. */
  encoding?: string;
}

/** Files that can't be read at all: moved away, a folder, or kept in a cloud that isn't reachable. */
const unreadable = () => new ReaderError("network", "Paperdesk couldn’t read this file. If it is kept in a cloud folder, download it to this device first. If it is a folder, open it and choose the files inside.");
/** Blocks nested thousands deep use up the stack, which browsers report in words of their own. */
const tooDeep = () => new ReaderError("no-article", "This file is built in a way Paperdesk can’t read. Copy the text and use Paste instead.");
async function reading<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) {
    const name = (e as Error)?.name;
    throw /^Not(Readable|Found)Error$/.test(name) ? unreadable() : name === "RangeError" || name === "InternalError" ? tooDeep() : e;
  }
}

/** Files are read whole to make their key, and a phone doesn't have room for more than this. Larger PDFs are known by name and size. */
const FILE_MAX = 300 * 1024 * 1024;

/** The key a file is known by in the library. */
export const fileKey = (file: File): Promise<string> => reading(async () => {
  if (file.size > FILE_MAX) {
    if (new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer()).includes("%PDF-")) return pdfSourceKey(file);
    await (await import("./sniff")).sniff(file); // a film or a disk image is told what it is
    throw new ReaderError("too-big", "This file is larger than Paperdesk can open. It can take files of up to 300 MB.");
  }
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return `file:${[...sum].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
});

/** From this length on, a text is a book rather than an article (about two hours of reading). */
const BOOK_WORDS = 25_000;
const LABEL = { epub: "Book", docx: "Word", markdown: "Markdown", text: "Text", html: "Web page", mobi: "Kindle", fb2: "FictionBook", rtf: "Rich text", odf: "OpenDocument", pptx: "Slides", mhtml: "Web page" };

/** The reader of each of the other kinds, loaded when the first such file comes in. */
const OTHER: Record<Other, (file: File, work: Work) => Promise<Converted | File>> = {
  mobi: async (f, w) => (await import("./mobi")).readMobi(f, w),
  fb2: async (f, w) => (await import("./fb2")).readFb2(f, w),
  rtf: async (f, w) => (await import("./rtf")).readRtf(f, w),
  odf: async (f, w) => (await import("./odt")).readOdf(f, w),
  pptx: async (f, w) => (await import("./pptx")).readPptx(f, w),
  mhtml: async (f, w) => (await import("./mhtml")).readMhtml(f, w),
};

async function convert(file: File, onProgress: ((p: Progress) => void) | undefined, signal: AbortSignal | undefined, encoding: string | undefined): Promise<Omit<Imported, "sourceKey">> {
  const work = startWork(onProgress, signal);
  work.say("Opening the file");
  const found = await (await import("./sniff")).sniff(file, encoding);
  await work.step();
  if (found.kind === "pdf") {
    const { sourceKey: _, pages = 0, ...result } = await pdfToResult(file, (done, total) => { signal?.throwIfAborted(); work.say(`Page ${done} of ${total}`, done, total); });
    const { guessLanguage } = await import("./language"), book = pages >= 80 || (!pages && result.words > BOOK_WORDS);
    return { result: { ...result, lang: guessLanguage(result.text) || undefined }, kind: book ? "book" : "pdf", kick: `${book ? "Book" : "PDF"} · ${file.name}`, summary: "", tags: [], genre: "", pages, left: 0, keepOriginal: true };
  }
  if (found.kind === "eml") {
    const { readLetter } = await import("../mail/letter"), { result } = await readLetter(new Uint8Array(await file.arrayBuffer()));
    return { result, kind: "article", kick: `Letter · ${file.name}`, summary: "", tags: [], genre: "", pages: 0, left: 0, keepOriginal: false };
  }
  let made: Converted;
  if ("zip" in found) made = found.kind === "epub" ? await (await import("./epub")).epubToResult(found.zip, file, work) : await (await import("./docx")).docxToResult(found.zip, file, work);
  else if (found.kind === "markdown") made = await (await import("./markdown")).markdownToResult(found.text, file, work);
  else if (found.kind === "html") made = await (await import("./html")).htmlToResult(found.text, file, work);
  else if (found.kind === "text") made = await (await import("./text")).textToItem(found.text, file, work);
  else {
    const read = await OTHER[found.kind](file, work);
    // A Kindle print replica is a PDF in a wrapper.
    if (read instanceof File) return convert(read, onProgress, signal, encoding);
    made = read;
  }
  if (!made.result.words) throw new ReaderError("no-article", "There are no words in this file that Paperdesk can read.");
  const book = found.kind === "epub" || found.kind === "fb2" || found.kind === "mobi" || made.result.words > BOOK_WORDS;
  return { ...made, encoding: "text" in found ? found.encoding : undefined, kind: book ? "book" : "article", kick: `${book ? "Book" : LABEL[found.kind]} · ${file.name}`, pages: 0, keepOriginal: found.kind === "epub" || made.left > 0 };
}

/**
 * Turns a file into something to read. `key` is fileKey's answer, if it was asked before. Nothing is saved here.
 * Throws a ReaderError with a sentence for the person, or an AbortError once `signal` says stop (see wasStopped).
 */
export const importFile = (file: File, onProgress?: (p: Progress) => void, { signal, key, encoding }: { signal?: AbortSignal; key?: string; encoding?: string } = {}): Promise<Imported> => reading(async () => {
  signal?.throwIfAborted();
  const sourceKey = key ?? await fileKey(file), made = await convert(file, onProgress, signal, encoding);
  signal?.throwIfAborted();
  return { ...made, sourceKey };
});
