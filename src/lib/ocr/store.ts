// What was read off each page, and the photos of a paper book. They lie beside the original files on this device only:
// never synced or put in backups. The text made from them is an ordinary item.
import { getFile, putFile, removeFile } from "../study";
import type { PdfTextItem } from "../extract/pdf";
import type { OcrBlock } from "./reflow";
import type { OcrLang } from "./engine";

export type StoredPage =
  | { kind: "ocr"; width: number; height: number; blocks: OcrBlock[] }
  | { kind: "text"; items: PdfTextItem[]; styles: Record<string, { fontFamily?: string }>; box: number[] };
export interface ReadMeta {
  /** Pages of the PDF, or photos. */
  pages: number;
  lang: OcrLang;
  /** Pages that are pictures and need reading (1-based). */
  scans: number[];
  /** Those the person asked for. */
  wanted: number[];
  /** Pages that have been read. */
  read: number[];
}

const key = (docId: string, what: string) => `ocr:${docId}:${what}`;
const json = async <T>(id: string): Promise<T | undefined> => { const f = await getFile(id); return f ? (JSON.parse(await f.blob.text()) as T) : undefined; };
const put = (id: string, data: unknown) => putFile({ docId: id, name: id, type: "application/json", blob: new Blob([JSON.stringify(data)], { type: "application/json" }) });

export const getMeta = (docId: string) => json<ReadMeta>(key(docId, "meta"));
export const putMeta = (docId: string, meta: ReadMeta) => put(key(docId, "meta"), meta);
export const getPage = (docId: string, n: number) => json<StoredPage>(key(docId, `p:${n}`));
export const putPage = (docId: string, n: number, page: StoredPage) => put(key(docId, `p:${n}`), page);

export const putPhoto = (docId: string, n: number, photo: Blob) => putFile({ docId: key(docId, `img:${n}`), name: `Page ${n}`, type: photo.type, blob: photo });
export const getPhoto = async (docId: string, n: number) => (await getFile(key(docId, `img:${n}`)))?.blob;
export const removePhoto = (docId: string, n: number) => removeFile(key(docId, `img:${n}`));
